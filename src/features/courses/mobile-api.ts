import type { SupabaseClient } from "@supabase/supabase-js";

import type { MemberContext } from "@/features/auth/member-session";
import type { Database } from "@/types/database";
import { readMobilePagination } from "@/lib/mobile-pagination";
import { createSupabaseCourseSearch, getCourseSuggestions, getSupabaseOpenTerms } from "./supabase-course-search";
import { isOpenTerm } from "./course-service";
import { getSupabaseCourseDetail } from "./supabase-course-detail";
import { createSupabaseCourseOperations } from "./supabase-course-operations";
import { isUuid } from "./course-identifiers";
import { mapCourseMembers, readCourseMemberRelationships, type CourseRoomMemberRow } from "./course-members";
import { readCourseSuggestionQuery } from "./course-suggestion-request";

export function mobileCourseMethods(path: string) {
  if (path === "courses" || path === "courses/search") return ["GET"];
  if (/^courses\/[^/]+$/.test(path) || /^courses\/[^/]+\/members$/.test(path)) return ["GET"];
  if (/^courses\/[^/]+\/(join|leave)$/.test(path)) return ["POST"];
  return undefined;
}

export async function handleMobileCourseRequest(
  request: Request,
  path: string,
  body: Record<string, unknown>,
  supabase: SupabaseClient<Database>,
  member: MemberContext,
) {
  if (!member.onboardingComplete) return { status: "onboarding_required" } as const;
  const params = new URL(request.url).searchParams;
  if (path === "courses/suggestions") {
    const suggestion = readCourseSuggestionQuery(params);
    if (!suggestion) return { status: "invalid_request" } as const;
    return getCourseSuggestions(supabase, member.currentSchoolId, suggestion.query, suggestion.term);
  }
  const operationMember = { userId: member.userId, schoolId: member.currentSchoolId, onboardingComplete: member.onboardingComplete };
  if (path !== "courses" && path !== "courses/search") {
    const [, courseId, action] = path.split("/");
    if (!isUuid(courseId) || Object.keys(body).length) return { status: "invalid_request" } as const;
    if (!action) {
      const currentOnly = params.get("scope") === "current";
      if (params.size !== (currentOnly ? 1 : 0)) return { status: "invalid_request" } as const;
      const detail = await getSupabaseCourseDetail(supabase, operationMember, courseId, {
        scope: currentOnly ? "current" : undefined,
        includeInfo: true,
      });
      return detail
        ? { status: "ok", schoolId: member.currentSchoolId, ...detail } as const
        : { status: "not_available" } as const;
    }
    if (params.size) return { status: "invalid_request" } as const;
    // 名单和加退课均先限定当前学校，不能借旧学校的选课记录取得入口。
    const { data: course, error } = await supabase.from("courses")
      .select("term").eq("id", courseId).eq("school_id", member.currentSchoolId).maybeSingle();
    if (error) throw error;
    if (!course) return { status: "not_available" } as const;
    if (action === "members") {
      // 课友名单与网页课程页同源：get_course_room 校验本人是成员且课程在当前学校，关系摘要自己再校验一次。
      // 只取名单，消息条数用下限 1。不是成员时返回 not_available，不暴露名单。
      const [room, relationships] = await Promise.all([
        supabase.rpc("get_course_room", { target_course: courseId, target_school: member.currentSchoolId, message_limit: 1 }),
        readCourseMemberRelationships(supabase, courseId),
      ]);
      if (room.error) throw room.error;
      const rows = (room.data as { members?: CourseRoomMemberRow[] } | null)?.members;
      if (!Array.isArray(rows)) return { status: "not_available" } as const;
      return { status: "ok", members: mapCourseMembers(rows, relationships, member.userId).map(item => ({
        memberId: item.userId, displayName: item.displayName, avatarUrl: item.avatarUrl,
        relationship: item.relationshipStatus, restriction: item.restrictionStatus, conversationId: item.conversationId,
      })) };
    }
    const openTerms = await getSupabaseOpenTerms(supabase, member.currentSchoolId);
    if (!isOpenTerm(openTerms, course.term)) return { status: "not_available" } as const;
    const operations = createSupabaseCourseOperations(supabase, async () => operationMember);
    return action === "join" ? operations.joinCourse(courseId) : operations.leaveCourse(courseId);
  }
  const search = path === "courses/search";
  const allowed = search ? ["q", "term", "limit", "offset"] : ["scope", "limit", "offset"];
  if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1)) return { status: "invalid_request" } as const;
  const page = readMobilePagination(params);
  const scope = params.get("scope") ?? "current";
  if (!page || !["current", "archived"].includes(scope)) return { status: "invalid_request" } as const;
  const query = params.get("q")?.trim() ?? "";
  if (search && (!query || Array.from(query).length > 120)) return { status: "invalid_request" } as const;
  const openTerms = await getSupabaseOpenTerms(supabase, member.currentSchoolId);
  const currentTerm = openTerms?.current ?? null;
  const nextTerm = openTerms?.next ?? null;
  if (search) {
    // term 只能是开放学期之一；不传按当前学期。传了别的学期按请求错误处理，不悄悄换成当前学期。
    const requestedTerm = params.get("term");
    if (requestedTerm !== null && !isOpenTerm(openTerms, requestedTerm)) return { status: "invalid_request" } as const;
    const matches = await createSupabaseCourseSearch(supabase, openTerms).searchCourses(member.currentSchoolId, query, { term: requestedTerm });
    const courses = matches.slice(page.offset, page.offset + page.limit);
    const { data: memberships, error } = courses.length ? await supabase.from("course_members")
      .select("course_id").eq("user_id", member.userId).in("course_id", courses.map(course => course.id)) : { data: [], error: null };
    if (error) throw error;
    const joined = new Set((memberships ?? []).map(row => row.course_id));
    return { status: "ok", schoolId: member.currentSchoolId, currentTerm, nextTerm,
      courses: courses.map(course => ({ ...course, joined: joined.has(course.id) })),
      page: { ...page, nextOffset: matches.length > page.offset + page.limit ? page.offset + page.limit : null },
    };
  }
  const { data, error } = await supabase.rpc("get_dashboard_courses", { target_school: member.currentSchoolId })
    .eq("archived", scope === "archived").order("code").order("course_id")
    .range(page.offset, page.offset + page.limit);
  if (error) throw error;
  const rows = data ?? [];
  return {
    status: "ok",
    schoolId: member.currentSchoolId,
    currentTerm,
    nextTerm,
    courses: rows.slice(0, page.limit).map(row => ({
      id: row.course_id, schoolId: row.school_id, code: row.code, title: row.title, term: row.term,
      conversationId: row.conversation_id, archived: row.archived, memberCount: row.member_count,
      upcoming: row.upcoming === true,
    })),
    page: { ...page, nextOffset: rows.length > page.limit ? page.offset + page.limit : null },
  };
}
