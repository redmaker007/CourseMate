import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { SchoolTestBanner } from "@/features/admin/components/school-test-banner";
import { getCurrentMember } from "@/features/auth/session";
import { joinCourseAction } from "@/features/courses/actions";
import { CourseInfoPanel } from "@/features/courses/components/course-info-panel";
import { getCourseDetail } from "@/features/courses/queries";
import { formatTerm } from "@/features/courses/term-label";

export const dynamic = "force-dynamic";
export const metadata = { title: "课程详情" };

export default async function CourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ courseAction?: string }>;
}) {
  const member = await getCurrentMember();
  if (!member) redirect("/login");
  if (!member.onboardingComplete) redirect("/onboarding/profile");

  const { courseId } = await params;
  const detail = await getCourseDetail(member, courseId);
  if (!detail) notFound();

  const { course } = detail;
  const { courseAction } = await searchParams;
  return (
    <div className="page-enter min-h-full bg-canvas">
      <SchoolTestBanner member={member} />
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-6">
        <Link href="/dashboard" className="text-sm text-accent hover:underline">返回课表</Link>
        <div className="space-y-4 rounded-xl border border-line bg-card p-5">
          <header className="space-y-1">
            <h1 className="text-xl font-semibold text-ink">{course.code}</h1>
            <p className="text-base text-ink">{course.title}</p>
            <p className="text-sm text-muted">
              {formatTerm(course.term)} · {course.joined ? "已加入" : "未加入"}
              {course.archived ? " · 已归档" : ""}
            </p>
          </header>
          {course.info ? (
            <div className="overflow-hidden rounded-lg border border-line [&>section]:border-b-0">
              <CourseInfoPanel info={course.info} />
            </div>
          ) : null}
          {courseAction === "failed" && !course.joined ? (
            <p role="alert" className="text-sm text-badge">暂时无法加入课程，请刷新后重试。</p>
          ) : null}
          {course.joined ? (
            <Link
              href={`/courses/${course.id}`}
              className="inline-flex rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"
            >
              打开群聊
            </Link>
          ) : null}
          {course.canJoin ? (
            <form action={joinCourseAction.bind(null, course.id)}>
              <button
                type="submit"
                className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"
              >
                加入课程
              </button>
            </form>
          ) : null}
        </div>
      </section>
    </div>
  );
}
