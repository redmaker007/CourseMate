import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { mapCourseMembers } from "./course-members";

const rows = [
  { user_id: "me", display_name: "我", avatar_url: null },
  { user_id: "friend", display_name: "小林", avatar_url: "https://example.edu/a.png" },
  { user_id: "missing", display_name: null, avatar_url: null },
];
const friend = { memberId: "friend", relationshipStatus: "friend" as const, restrictionStatus: "none" as const,
  sendStatus: "allowed" as const, conversationId: "conversation-1" };

describe("mapCourseMembers", () => {
  it("本人标为 self，关系摘要缺失的成员标为 unavailable，昵称缺失兜底为“成员”", () => {
    expect(mapCourseMembers(rows, [friend], "me")).toEqual([
      { userId: "me", displayName: "我", avatarUrl: null, relationshipStatus: "self", restrictionStatus: null, sendStatus: null, conversationId: null },
      { userId: "friend", displayName: "小林", avatarUrl: "https://example.edu/a.png", relationshipStatus: "friend",
        restrictionStatus: "none", sendStatus: "allowed", conversationId: "conversation-1" },
      { userId: "missing", displayName: "成员", avatarUrl: null, relationshipStatus: "unavailable", restrictionStatus: null, sendStatus: null, conversationId: null },
    ]);
  });

  it("关系整体读不到时除本人外全部降级，不泄露会话入口", () => {
    expect(mapCourseMembers(rows, null, "me").map(item => [item.relationshipStatus, item.conversationId]))
      .toEqual([["self", null], ["unavailable", null], ["unavailable", null]]);
  });
});
