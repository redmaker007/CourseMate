import type { SupabaseClient } from "@supabase/supabase-js";

import type { CourseMemberRelationshipSummary } from "@/features/friends/friendship-service";
import { createSupabaseFriendBackend, type FriendshipRpcClient } from "@/features/friends/supabase-friend-backend";
import type { Database } from "@/types/database";

export type CourseMemberView = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  relationshipStatus:
    | "self"
    | "unavailable"
    | "none"
    | "outgoing_request"
    | "incoming_request"
    | "friend";
  restrictionStatus: "none" | "blocked" | null;
  sendStatus: "allowed" | "blocked" | "readonly" | null;
  conversationId: string | null;
};

export type CourseRoomMemberRow = { user_id: string; display_name: string | null; avatar_url: string | null };

/**
 * 把 get_course_room 的名单与 list_course_member_relationships 的关系摘要合成课友列表。
 * 网页课程页和手机接口共用；关系读不到（null）时整体降级为 unavailable，名单本身仍可看。
 */
export function mapCourseMembers(
  rows: CourseRoomMemberRow[],
  relationships: CourseMemberRelationshipSummary[] | null,
  selfId: string,
): CourseMemberView[] {
  const relationshipById = new Map((relationships ?? []).map((relationship) => [relationship.memberId, relationship]));
  return rows.map((row) => {
    const userId = row.user_id;
    const self = userId === selfId;
    const relationship = relationshipById.get(userId);
    const unavailable = relationships === null || (!relationship && !self);
    return {
      userId,
      displayName: row.display_name ?? "成员",
      avatarUrl: row.avatar_url ?? null,
      relationshipStatus: self ? "self" : unavailable ? "unavailable" : relationship!.relationshipStatus,
      restrictionStatus: unavailable || self ? null : relationship!.restrictionStatus,
      sendStatus: unavailable || self ? null : relationship!.sendStatus,
      conversationId: unavailable || self ? null : relationship!.conversationId,
    };
  });
}

/** 读好友关系摘要；它自己校验成员身份，失败时返回 null 让调用方降级。 */
export async function readCourseMemberRelationships(
  supabase: SupabaseClient<Database>,
  courseId: string,
): Promise<CourseMemberRelationshipSummary[] | null> {
  const invokeRpc = supabase.rpc.bind(supabase) as unknown as FriendshipRpcClient["rpc"];
  try {
    return await createSupabaseFriendBackend({ rpc: invokeRpc }).listCourseMemberRelationships(courseId);
  } catch {
    return null;
  }
}
