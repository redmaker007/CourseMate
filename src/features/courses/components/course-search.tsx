import { Check, Search } from "lucide-react";
import Link from "next/link";

import { joinCourseAction } from "../actions";
import type { OpenTerms } from "../course-service";
import type { CourseSearchItem } from "../queries";
import { formatTerm } from "../term-label";

const MATCH_LABELS = {
  exact_code: "课号精确匹配",
  code_prefix: "课号前缀",
  subject_alias: "常用缩写",
  title_keyword: "名称关键词",
  title_similar: "相似名称",
} as const;

export function CourseSearch({
  query,
  results,
  openTerms = null,
  selectedTerm = null,
}: {
  query: string;
  results: CourseSearchItem[];
  /** 管理员开放了下学期时，搜索框下多一个学期选择（ADR-0014）。 */
  openTerms?: OpenTerms | null;
  selectedTerm?: string | null;
}) {
  const termChoices = openTerms?.next ? [openTerms.current, openTerms.next] : [];
  return (
    <section className="flex flex-col gap-3 p-3">
      <h2 className="sr-only">搜索课程</h2>
      <form className="flex gap-2" method="get">
        {termChoices.length && selectedTerm ? (
          <input name="term" type="hidden" value={selectedTerm} />
        ) : null}
        <label className="sr-only" htmlFor="course-query">
          课程代码或名称
        </label>
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
            size={14}
            strokeWidth={1.75}
          />
          <input
            className="h-9 w-full rounded-lg border border-line bg-card pl-8 pr-3 text-sm text-ink outline-none placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/30"
            defaultValue={query}
            id="course-query"
            name="q"
            placeholder="课号、缩写或名称，例如 CS 540、stats"
            type="search"
          />
        </div>
        <button
          className="h-9 shrink-0 rounded-lg bg-brand px-3 text-sm font-medium text-white transition hover:bg-brand-hover"
          type="submit"
        >
          搜索
        </button>
      </form>

      {termChoices.length ? (
        // 不用 JS：选学期即重新提交同一个 GET 表单，保留已输入的关键词。
        <nav aria-label="选择学期" className="flex gap-1.5">
          {termChoices.map((term, index) => {
            const selected = term === selectedTerm;
            const params = new URLSearchParams({ ...(query ? { q: query } : {}), term });
            return (
              <Link
                aria-current={selected ? "true" : undefined}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  selected
                    ? "bg-brand text-white"
                    : "bg-card text-muted ring-1 ring-line hover:text-ink"
                }`}
                href={`?${params.toString()}`}
                key={term}
                replace
                scroll={false}
              >
                {index === 0 ? "本学期" : "下学期"} · {formatTerm(term)}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {query ? (
        <ul className="flex flex-col gap-2">
          {results.length ? (
            results.map((course) => (
              <li
                className="rounded-xl border border-line bg-card p-3.5"
                key={course.id}
              >
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-base font-bold text-ink">{course.code}</span>
                  <span className="text-xs text-muted">{MATCH_LABELS[course.matchKind]}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm text-ink">{course.title}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">
                    {formatTerm(course.term)}
                    {course.memberCount === null ? "" : ` · ${course.memberCount} 位成员`}
                  </span>
                  {course.joined ? (
                    <Link
                      className="flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 text-xs font-medium text-success"
                      href={`/courses/${course.id}`}
                    >
                      <Check size={12} strokeWidth={2} />
                      已加入
                    </Link>
                  ) : (
                    <form action={joinCourseAction.bind(null, course.id)}>
                      <button
                        className="rounded-full bg-accent-soft px-3.5 py-1 text-xs font-medium text-accent transition hover:opacity-80"
                        type="submit"
                      >
                        加入课程
                      </button>
                    </form>
                  )}
                </div>
              </li>
            ))
          ) : (
            <li className="py-8 text-center text-sm text-muted">
              当前学校和学期没有找到匹配课程。
            </li>
          )}
        </ul>
      ) : (
        <p className="px-1 py-6 text-center text-xs text-muted">
          输入课号、常用缩写（如 CS、stats）或课程名称，找到课程后点「加入课程」进入班级群聊。
        </p>
      )}
    </section>
  );
}
