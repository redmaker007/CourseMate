import { beforeEach, expect, it, vi } from "vitest";

const { getCurrentMember, createClient, getCourseSuggestions } = vi.hoisted(() => ({
  getCurrentMember: vi.fn(), createClient: vi.fn(), getCourseSuggestions: vi.fn(),
}));
vi.mock("@/features/auth/session", () => ({ getCurrentMember }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/features/courses/supabase-course-search", () => ({ getCourseSuggestions }));

import { GET } from "./route";

const request = (query = "q=CO") => new Request(`https://app.example/api/courses/suggestions?${query}`);
const member = { schoolId: "umich", homeSchoolId: "uw-madison", onboardingComplete: true };

beforeEach(() => {
  vi.resetAllMocks();
  getCurrentMember.mockResolvedValue(member);
  createClient.mockResolvedValue({ name: "test client" });
});

it("网页建议用已验证成员的当前学校并禁用缓存", async () => {
  const result = { status: "ok", schoolId: "umich", currentTerm: "2026-fall", stage: "subject", suggestions: [] };
  getCourseSuggestions.mockResolvedValue(result);
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual(result);
  expect(getCourseSuggestions).toHaveBeenCalledWith({ name: "test client" }, "umich", "CO", null);
});

it("可带下学期；不在开放学期时按请求错误返回 400", async () => {
  getCourseSuggestions.mockResolvedValueOnce({ status: "ok", schoolId: "umich", stage: "subject", suggestions: [] })
    .mockResolvedValueOnce({ status: "invalid_request" });
  expect((await GET(request("q=CO&term=2027-winter"))).status).toBe(200);
  expect(getCourseSuggestions).toHaveBeenLastCalledWith({ name: "test client" }, "umich", "CO", "2027-winter");
  expect((await GET(request("q=CO&term=2099-fall"))).status).toBe(400);
  for (const query of ["q=CO&term=", "q=CO&term=a&term=b"]) expect((await GET(request(query))).status).toBe(400);
});

it("未登录、资料不完整和自报学校都不会查建议", async () => {
  getCurrentMember.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...member, onboardingComplete: false });
  expect((await GET(request())).status).toBe(401);
  expect((await GET(request())).status).toBe(403);
  expect((await GET(request("q=CO&schoolId=uw-madison"))).status).toBe(400);
  expect(getCourseSuggestions).not.toHaveBeenCalled();
});

it("建议查询失败时返回短暂不可用", async () => {
  getCourseSuggestions.mockRejectedValue(new Error("synthetic DB failure"));
  const response = await GET(request());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: "temporarily_unavailable" });
});
