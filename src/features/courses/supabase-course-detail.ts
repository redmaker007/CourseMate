import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import { isUuid } from "./course-identifiers";
import { readCourseInfo } from "./course-info";
import type { CourseOperationMember } from "./course-operations";
import { getSupabaseJoinedCourse } from "./supabase-course-operations";
import { getSupabaseCurrentTerm } from "./supabase-course-search";

export async function getSupabaseCourseDetail(
  supabase: SupabaseClient<Database>,
  member: CourseOperationMember,
  courseId: string,
  { scope, includeInfo = false }: { scope?: "current"; includeInfo?: boolean } = {},
) {
  if (!member.onboardingComplete || !isUuid(courseId)) return null;

  const { data: course, error } = await supabase.from("courses")
    .select("id, school_id, code, code_normalized, title, term")
    .eq("id", courseId).eq("school_id", member.schoolId).maybeSingle();
  if (error) throw error;
  if (!course) return null;

  const [currentTerm, access, info] = await Promise.all([
    getSupabaseCurrentTerm(supabase, member.schoolId),
    getSupabaseJoinedCourse(supabase, member, courseId),
    includeInfo ? readCourseInfo(supabase, member.schoolId, course.code_normalized) : Promise.resolve(null),
  ]);
  if (!currentTerm || (course.term !== currentTerm && !access)) return null;
  const archived = course.term !== currentTerm || access?.archived === true;
  if (scope === "current" && archived) return null;

  return {
    currentTerm,
    course: {
      id: course.id,
      schoolId: course.school_id,
      code: course.code,
      title: course.title,
      term: course.term,
      joined: access !== null,
      conversationId: access?.conversationId ?? null,
      archived,
      canJoin: !access && !archived,
      canLeave: access !== null && !archived,
      info,
    },
  };
}
