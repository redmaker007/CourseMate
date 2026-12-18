import type { CourseInfo } from "@/features/courses/course-info";

/**
 * 课程目录里的学分、开课学期、先修要求和简介。只是参考信息：目录没有这门课时不显示。
 * 简介较长，默认收起，用原生 details 展开，不需要客户端脚本。
 */
export function CourseInfoPanel({ info }: { info: CourseInfo | null }) {
  if (!info) return null;
  const facts = [
    info.credits ? `${info.credits} 学分` : null,
    info.typicallyOffered ? `通常开课：${info.typicallyOffered}` : null,
  ].filter((fact): fact is string => fact !== null);
  return (
    <section aria-label="课程简介" className="border-b border-line px-3 py-2.5 text-xs">
      <h2 className="font-semibold text-ink">课程简介</h2>
      {facts.length ? <p className="mt-1 text-muted">{facts.join(" · ")}</p> : null}
      {info.requisites ? <p className="mt-1 text-muted">先修：{info.requisites}</p> : null}
      {info.description ? (
        <details className="mt-1.5 group">
          <summary className="cursor-pointer text-brand hover:underline">查看简介</summary>
          <p className="mt-1 whitespace-pre-line leading-relaxed text-ink">{info.description}</p>
        </details>
      ) : null}
    </section>
  );
}
