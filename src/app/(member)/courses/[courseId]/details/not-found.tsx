import Link from "next/link";

export default function CourseDetailNotFound() {
  return (
    <section className="mx-auto max-w-2xl space-y-3 px-4 py-6">
      <h1 className="text-xl font-semibold text-ink">课程不可用</h1>
      <p className="text-sm text-muted">返回课表可查看当前学校和学期可用的课程。</p>
      <Link href="/dashboard" className="text-sm text-accent hover:underline">返回课表</Link>
    </section>
  );
}
