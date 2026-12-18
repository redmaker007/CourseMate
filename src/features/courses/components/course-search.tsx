import { Check } from "lucide-react";
import Link from "next/link";

import { courseDetailPath } from "../course-identifiers";
import type { OpenTerms } from "../course-service";
import type { CourseSearchItem } from "../queries";
import { formatTerm } from "../term-label";
import { CourseSearchForm } from "./course-search-form";

const MATCH_LABELS = {
  exact_code: "课号精确匹配",
  code_prefix: "课号前缀",
  subject_alias: "常用缩写",
  code_suggestion: "课号建议",
  title_keyword: "名称关键词",
  title_similar: "相似名称",
} as const;

export function CourseSearch({
  query,
  results,
  schoolId,
  openTerms = null,
  selectedTerm = null,
}: {
  query: string;
  results: CourseSearchItem[];
  schoolId: string;
  /** 管理员开放了下学期时，搜索框下多一个学期选择（ADR-0014）。 */
  openTerms?: OpenTerms | null;
  selectedTerm?: string | null;
}) {
  const termChoices = openTerms?.next ? [openTerms.current, openTerms.next] : [];
  const term = termChoices.length && selectedTerm ? selectedTerm : null;
  return (
    <section className="flex flex-col gap-3 p-3">
      <h2 className="sr-only">搜索课程</h2>
      <CourseSearchForm key={schoolId + ":" + (term ?? "") + ":" + query} initialQuery={query} schoolId={schoolId} term={term} />

      {termChoices.length ? (
        // 选学期即带着已输入的关键词重新打开同一个 GET 页面。
        <nav aria-label="选择学期" className="flex gap-1.5">
          {termChoices.map((choice, index) => {
            const selected = choice === selectedTerm;
            const params = new URLSearchParams({ ...(query ? { q: query } : {}), term: choice });
            return (
              <Link
                aria-current={selected ? "true" : undefined}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  selected
                    ? "bg-brand text-white"
                    : "bg-card text-muted ring-1 ring-line hover:text-ink"
                }`}
                href={`?${params.toString()}`}
                key={choice}
                replace
                scroll={false}
              >
                {index === 0 ? "本学期" : "下学期"} · {formatTerm(choice)}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {query ? (
        <ul className="flex flex-col gap-2">
          {results.length ? (
            results.map((course) => (
              <li key={course.id}>
                <Link
                  className="block rounded-xl border border-line bg-card p-3.5 transition hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"
                  href={courseDetailPath(course.id)}
                  prefetch={false}
                >
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-base font-bold text-ink">{course.code}</span>
                    <span className="text-xs text-muted">{MATCH_LABELS[course.matchKind]}</span>
                  </div>
                  <p className="mt-0.5 break-words text-sm text-ink">{course.title}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">
                      {formatTerm(course.term)}
                      {course.memberCount === null ? "" : ` · ${course.memberCount} 位成员`}
                    </span>
                    {course.joined ? (
                      <span className="flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 text-xs font-medium text-success">
                        <Check size={12} strokeWidth={2} />
                        已加入
                      </span>
                    ) : null}
                  </div>
                </Link>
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
          输入课号、常用缩写（如 CS、stats）或课程名称，选择课程查看详情。
        </p>
      )}
    </section>
  );
}
