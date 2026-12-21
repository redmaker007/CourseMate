import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import { isUuid } from "./course-identifiers";
import { readCourseInfo } from "./course-info";
import type { CourseOperationMember } from "./course-operations";
import { getSupabaseJoinedCourse } from "./supabase-course-operations";
import { isOpenTerm } from "./course-service";
import { getSupabaseOpenTerms } from "./supabase-course-search";

export async function getSupabaseCourseDetail(
  supabase: SupabaseClient<Database>,
  member: CourseOperationMember,
  courseId: string,
  // scope "current"：只要开放学期（当前学期或已开放的下学期）里、未归档的课，供搜索后的详情页使用。
  { scope, includeInfo = false }: { scope?: "current"; includeInfo?: boolean } = {},
) {
  if (!member.onboardingComplete || !isUuid(courseId)) return null;

  const { data: course, error } = await supabase.from("courses")
    .select("id, school_id, code, code_normalized, title, term")
    .eq("id", courseId).eq("school_id", member.schoolId).maybeSingle();
  if (error) throw error;
  if (!course) return null;

  const [openTerms, access, info] = await Promise.all([
    getSupabaseOpenTerms(supabase, member.schoolId),
    getSupabaseJoinedCourse(supabase, member, courseId),
    includeInfo ? readCourseInfo(supabase, member.schoolId, course.code_normalized) : Promise.resolve(null),
  ]);
  // 开放学期以外的课只给已加入的人看（只读归档）。见 ADR-0014。
  const open = isOpenTerm(openTerms, course.term);
  if (!openTerms || (!open && !access)) return null;
  const archived = !open || access?.archived === true;
  if (scope === "current" && archived) return null;

  return {
    currentTerm: openTerms.current,
    nextTerm: openTerms.next,
    course: {
      id: course.id,
      schoolId: course.school_id,
      code: course.code,
      title: course.title,
      term: course.term,
      joined: access !== null,
      conversationId: access?.conversationId ?? null,
      archived,
      upcoming: !archived && course.term === openTerms.next,
      canJoin: !access && !archived,
      canLeave: access !== null && !archived,
      info,
    },
  };
}
