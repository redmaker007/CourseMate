import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createEmailOtpContextCodec } from "@/features/auth/email-otp-context";
import { createMobileAuthApi } from "@/features/auth/mobile-api";

const userId = "11111111-1111-4111-8111-111111111111";
const courseId = "22222222-2222-4222-8222-222222222222";
const conversationId = "33333333-3333-4333-8333-333333333333";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const email = "student@wisc.edu";
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, email, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.${encode("synthetic-signature")}`;
const course = { id: courseId, school_id: "uw-madison", code: "CS 400", code_normalized: "CS400", title: "Programming III", term: "2026-fall" };

describe("移动课程 HTTP 契约（真实 SDK，模拟网络）", () => {
  let onboarding: boolean;
  let joined: boolean;
  let archived: boolean;
  let failure: string | null;
  let courseSchool: string;
  let courseTerm: string;
  let catalog: typeof course[];
  let currentSchool: string;
  let currentTerm: string;
  let dashboardCount: number;
  let nextTerm: string | null;
  let calls: { path: string; method: string; body: Record<string, unknown>; authorization: string | null }[];

  beforeEach(() => {
    onboarding = true; joined = true; archived = false; failure = null;
    courseSchool = "uw-madison"; courseTerm = "2026-fall"; calls = [];
    catalog = [course];
    currentSchool = "uw-madison"; currentTerm = "2026-fall"; dashboardCount = 1; nextTerm = null;
  });

  function api() {
    return createMobileAuthApi({
      getCodec: () => createEmailOtpContextCodec("synthetic-context-secret-32-characters-minimum"),
      createClient(accessToken) {
        return createClient("https://synthetic.supabase.co", "synthetic-anon", {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: {
            headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
            fetch: async (input, init) => {
              const request = new Request(input, init);
              const url = new URL(request.url);
              const name = url.pathname.split("/").at(-1);
              const body = request.method === "GET" ? {} : await request.json().catch(() => ({}));
              calls.push({ path: url.pathname + url.search, method: request.method, body, authorization: request.headers.get("authorization") });
              const json = (data: unknown, status = 200) => Response.json(data, { status });
              if (name === "user") return json({ user: { id: userId, email, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } });
              if (name === "get_member_context") return json([{ user_id: userId, home_school_id: "uw-madison", enabled_school_id: "uw-madison", current_school_id: currentSchool, onboarding_complete: onboarding, reverification_required: false }]);
              if (failure === "network") return json({ message: "synthetic failure" }, 503);
              if (name === "school_term_settings") return json([{ current_term: currentTerm, next_term: nextTerm }]);
              if (name === "get_dashboard_courses") {
                if (!joined || url.searchParams.get("archived") !== `eq.${archived}`) return json([]);
                const offset = Number(url.searchParams.get("offset") ?? 0);
                const limit = Number(url.searchParams.get("limit") ?? 50);
                return json(Array.from({ length: dashboardCount }, (_, index) => ({ course_id: courseId, school_id: currentSchool, code: `CS ${400 + index}`, title: "Programming III", term: courseTerm, conversation_id: conversationId, archived, member_count: 2, upcoming: !archived && courseTerm === nextTerm })).slice(offset, offset + limit));
              }
              if (name === "courses") {
                const requestedSchool = url.searchParams.get("school_id");
                const requestedTerm = url.searchParams.get("term");
                if ((requestedSchool && requestedSchool !== `eq.${courseSchool}`) || (requestedTerm && requestedTerm !== `eq.${courseTerm}`)) return json([]);
                const offset = Number(url.searchParams.get("offset") ?? 0);
                const limit = Number(url.searchParams.get("limit") ?? 500);
                const code = url.searchParams.get("code_normalized");
                const excluded = url.searchParams.getAll("code_normalized").find((value) => value.startsWith("not.match."));
                const title = url.searchParams.get("title");
                const matches = catalog.filter((row) => {
                  if (excluded && new RegExp(excluded.slice(10)).test(row.code_normalized)) return false;
                  if (code?.startsWith("like.")) return row.code_normalized.startsWith(code.slice(5, -1));
                  if (code?.startsWith("in.(")) return code.slice(4, -1).split(",").includes(row.code_normalized);
                  if (code?.startsWith("match.")) return new RegExp(code.slice(6)).test(row.code_normalized);
                  if (title?.startsWith("ilike.%")) return row.title.toLowerCase().includes(title.slice(7, -1));
                  return true;
                });
                return json(matches.slice(offset, offset + limit).map(row => ({ ...row, school_id: courseSchool, term: courseTerm })));
              }
              if (name === "course_members") {
                if (request.method === "POST") {
                  if (failure === "duplicate" || joined) return json({ code: "23505", message: "synthetic duplicate" }, 409);
                  if (failure === "rls") return json({ code: "42501", message: "synthetic denial" }, 403);
                  joined = true; return new Response(null, { status: 201 });
                }
                if (request.method === "DELETE") { joined = false; return new Response(null, { status: 204 }); }
                return json(joined ? [{ course_id: courseId }] : []);
              }
              if (name === "course_catalog") {
                if (url.searchParams.get("code_normalized") !== "eq.CS400" || url.searchParams.get("school_id") !== `eq.${currentSchool}`) return json(null, 406);
                return json({ credits: "3", requisites: " ", typically_offered: "Fall, Spring", description: "Intermediate programming." });
              }
              if (name === "get_course_room") {
                // 与真实函数一致：不是成员时整体返回 null。
                if (!joined) return json(null);
                return json({ course: {}, conversation_id: conversationId, archived: false, messages: [], members: [
                  { user_id: userId, display_name: "我", avatar_url: null },
                  { user_id: "55555555-5555-4555-8555-555555555555", display_name: "小林", avatar_url: null },
                  { user_id: "66666666-6666-4666-8666-666666666666", display_name: null, avatar_url: null },
                ] });
              }
              if (name === "list_course_member_relationships") {
                if (failure === "relationships") return json({ message: "synthetic failure" }, 500);
                return json([{ member_id: "55555555-5555-4555-8555-555555555555", relationship_status: "friend", restriction_status: "none",
                  send_status: "allowed", conversation_id: conversationId }]);
              }
              if (name === "course_conversations") return json(joined ? [{ conversation_id: conversationId }] : []);
              if (name === "conversations") return json(joined ? [{ archived_at: archived ? "2026-10-01T00:00:00Z" : null }] : []);
              throw new Error(`Unexpected synthetic request: ${name}`);
            },
          },
        });
      },
    });
  }

  function request(path: string, body?: unknown, bearer: string | null = token, method = body === undefined ? "GET" : "POST") {
    return new Request(`https://app.example/api/mobile/v1/${path}`, { method,
      headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  it("课程接口必须使用 Bearer，完成资料后才返回本人的课程", async () => {
    const handler = api();
    expect((await handler(request("courses", undefined, null))).status).toBe(401);
    onboarding = false;
    expect(await (await handler(request("courses"))).json()).toEqual({ status: "onboarding_required" });
    onboarding = true;
    const response = await handler(request("courses"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", schoolId: "uw-madison", currentTerm: "2026-fall", courses: [{ id: courseId, conversationId, archived: false }], page: { offset: 0, limit: 50, nextOffset: null } });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(calls.filter(call => call.path.includes("/rest/")).every(call => call.authorization === `Bearer ${token}`)).toBe(true);
  });

  it("搜索复用精确课号、前缀优先级并分页，只读取当前学校当前学期", async () => {
    catalog = [
      { ...course, id: "44444444-4444-4444-8444-444444444444", code: "CS 400B", code_normalized: "CS400B" },
      course,
      { ...course, id: "55555555-5555-4555-8555-555555555555", code: "CS 400A", code_normalized: "CS400A" },
    ];
    const response = await api()(request("courses/search?q=CS400&limit=1&offset=1"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", currentTerm: "2026-fall", courses: [{ code: "CS 400A", matchKind: "code_prefix", joined: false }], page: { limit: 1, offset: 1, nextOffset: 2 } });
    const catalogRequest = calls.find(call => call.path.includes("/courses?"));
    const params = new URL(`https://synthetic.example${catalogRequest!.path}`).searchParams;
    expect(params.get("school_id")).toBe("eq.uw-madison");
    expect(params.get("term")).toBe("eq.2026-fall");
    expect(params.get("order")).toBe("code_normalized.asc,id.asc");
  });

  it("建议接口按输入阶段返回本校当期的学科和正式课程", async () => {
    catalog = [
      { ...course, code: "COMP SCI 537", code_normalized: "COMPSCI537", title: "Introduction to Operating Systems" },
      { ...course, id: conversationId, code: "COMP SCI 538", code_normalized: "COMPSCI538" },
    ];
    const handler = api();
    const response = await handler(request("courses/suggestions?q=CO"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ status: "ok", schoolId: "uw-madison", currentTerm: "2026-fall", nextTerm: null, term: "2026-fall", stage: "subject",
      suggestions: [{ code: "COMP SCI", matchKind: "subject_prefix" }],
    });
    expect(await (await handler(request("courses/suggestions?q=cs53"))).json()).toEqual({ status: "ok", schoolId: "uw-madison", currentTerm: "2026-fall", nextTerm: null, term: "2026-fall", stage: "course",
      suggestions: [
        { id: courseId, code: "COMP SCI 537", title: "Introduction to Operating Systems", matchKind: "subject_alias" },
        { id: conversationId, code: "COMP SCI 538", title: "Programming III", matchKind: "subject_alias" },
      ],
    });
  });

  it("建议接口保留前缀、相邻键组与精确优先，不请求全量课表", async () => {
    catalog = ["556", "558", "547", "567", "557A"].map((number) => ({
      ...course, id: `fixture-${number}`, code: `COMP SCI ${number}`, code_normalized: `COMPSCI${number}`,
    }));
    const handler = api();
    const suggest = async (phrase: string) => (await handler(request(`courses/suggestions?q=${encodeURIComponent(phrase)}`))).json();
    const mixed = await suggest("cs557");
    expect(mixed.suggestions.map(({ code, matchKind }: { code: string; matchKind: string }) => [code, matchKind])).toEqual([
      ["COMP SCI 557A", "subject_alias"], ["COMP SCI 567", "code_suggestion"], ["COMP SCI 547", "code_suggestion"],
      ["COMP SCI 558", "code_suggestion"], ["COMP SCI 556", "code_suggestion"],
    ]);
    expect(await suggest("cs0099")).toMatchObject({ stage: "course", suggestions: [] });
    catalog.push({ ...course, code: "COMP SCI 557", code_normalized: "COMPSCI557" });
    expect((await suggest("cs557")).suggestions).toMatchObject([
      { code: "COMP SCI 557", matchKind: "exact_code" }, { code: "COMP SCI 557A", matchKind: "subject_alias" },
    ]);
    expect(await suggest("COMP SQI")).toMatchObject({ stage: "subject", suggestions: [{ code: "COMP SCI", matchKind: "subject_suggestion" }] });
    expect(await suggest("COMP SC 557")).toMatchObject({
      stage: "course", suggestions: [{ code: "COMP SCI 557", matchKind: "code_suggestion" }],
    });
    for (const { method, path } of calls.filter(({ path }) => path.startsWith("/rest/v1/courses?"))) {
      const params = new URL(path, "https://synthetic.example").searchParams;
      expect(method).toBe("GET");
      expect(params.get("school_id")).toBe("eq.uw-madison");
      expect(params.get("term")).toBe("eq.2026-fall");
      expect(params.has("code_normalized")).toBe(true);
      expect(params.has("offset")).toBe(false);
    }
  });

  it("建议接口校验成员、学校与学期并返回一致的失败状态", async () => {
    const handler = api();
    const path = "courses/suggestions?q=CO";
    expect((await handler(request(path, undefined, null))).status).toBe(401);
    onboarding = false;
    expect(await (await handler(request(path))).json()).toEqual({ status: "onboarding_required" });
    onboarding = true;
    for (const query of ["q=", "q=CO&q=CS", "q=CO&schoolId=uw-madison", "q=" + "x".repeat(121)]) {
      expect((await handler(request(`courses/suggestions?${query}`))).status).toBe(400);
    }
    catalog = [{ ...course, code: "COMP SCI 537", code_normalized: "COMPSCI537" }];
    currentSchool = "umich";
    expect(await (await handler(request(path))).json()).toMatchObject({ schoolId: "umich", suggestions: [] });
    currentSchool = "uw-madison";
    currentTerm = "2027-spring";
    expect(await (await handler(request(path))).json()).toMatchObject({ currentTerm: "2027-spring", suggestions: [] });
    // 开放下学期后可以搜它；不在开放学期的 term 返回 400，不悄悄换成当前学期。
    currentTerm = "2026-fall"; nextTerm = "2027-spring"; courseTerm = "2027-spring";
    expect(await (await handler(request(path + "&term=2027-spring"))).json()).toMatchObject({
      nextTerm: "2027-spring", term: "2027-spring", suggestions: [{ code: "COMP SCI" }],
    });
    expect(await (await handler(request(path))).json()).toMatchObject({ term: "2026-fall", suggestions: [] });
    expect((await handler(request(path + "&term=2099-fall"))).status).toBe(400);
    failure = "network";
    const failed = await handler(request(path));
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ status: "temporarily_unavailable" });
  });

  it("学科前缀的首批候选被一个学科占满时还能发现其他学科", async () => {
    catalog = Array.from({ length: 120 }, (_, index) => ({
      ...course, id: "arts-" + index, code: "COM ARTS " + (100 + index), code_normalized: "COMARTS" + (100 + index),
    }));
    catalog.push({ ...course, code: "COMP SCI 537", code_normalized: "COMPSCI537" });
    const response = await api()(request("courses/suggestions?q=CO"));
    expect(await response.json()).toMatchObject({ stage: "subject", suggestions: [
      { code: "COM ARTS", matchKind: "subject_prefix" },
      { code: "COMP SCI", matchKind: "subject_prefix" },
    ] });
  });

  it("数字学科可由前缀或一处拼写误差补全，精确学科优先于歧义课号纠错", async () => {
    catalog = [
      { ...course, code: "D2L 538", code_normalized: "D2L538" },
      { ...course, id: conversationId, code: "D 3L", code_normalized: "D3L" },
    ];
    const handler = api();
    for (const [query, matchKind] of [["D2", "subject_prefix"], ["D2M", "subject_suggestion"], ["D2L", "subject_exact"]]) {
      expect(await (await handler(request("courses/suggestions?q=" + query))).json()).toMatchObject({
        stage: "subject", suggestions: [{ code: "D2L", matchKind }],
      });
    }
    expect(await (await handler(request("courses/suggestions?q=D%202L"))).json()).toMatchObject({
      stage: "course", suggestions: [{ code: "D 3L", matchKind: "code_suggestion" }],
    });
  });

  it("已识别学科的编号前缀在联想与提交中一致", async () => {
    catalog = [
      { ...course, code: "ABC 55", code_normalized: "ABC55" },
      { ...course, id: conversationId, code: "ABC5D 210", code_normalized: "ABC5D210" },
    ];
    const handler = api();
    expect((await (await handler(request("courses/suggestions?q=ABC%205"))).json()).suggestions.map(({ code }: { code: string }) => code))
      .toEqual(["ABC 55"]);
    expect((await (await handler(request("courses/search?q=ABC%205"))).json()).courses.map(({ code }: { code: string }) => code))
      .toEqual(["ABC 55"]);
  });

  it("提交课号时返回纠错标记，缺少候选也只查询有界课号", async () => {
    catalog = [
      { ...course, id: "44444444-4444-4444-8444-444444444444", code: "COMP SCI 558", code_normalized: "COMPSCI558" },
      { ...course, code: "COMP SCI 567", code_normalized: "COMPSCI567" },
    ];
    const handler = api();
    const data = await (await handler(request("courses/search?q=cs557"))).json();
    expect(data.courses.map(({ code, matchKind }: { code: string; matchKind: string }) => [code, matchKind])).toEqual([
      ["COMP SCI 567", "code_suggestion"], ["COMP SCI 558", "code_suggestion"],
    ]);
    expect(await (await handler(request("courses/search?q=cs0099"))).json()).toMatchObject({ courses: [] });

    const courseReads = calls.filter(({ path }) => path.startsWith("/rest/v1/courses?"));
    expect(courseReads.length).toBeGreaterThan(0);
    for (const { path, method } of courseReads) {
      const params = new URL(path, "https://synthetic.example").searchParams;
      expect(method).toBe("GET");
      expect(params.get("school_id")).toBe("eq.uw-madison");
      expect(params.get("term")).toBe("eq.2026-fall");
      expect(params.has("code_normalized") || params.has("title")).toBe(true);
      expect(params.has("offset")).toBe(false);
    }
  });

  it("未加入的本校当前课程可查看，加入后才取得会话，退出立即失去入口", async () => {
    joined = false;
    const handler = api();
    const before = await handler(request(`courses/${courseId}`));
    expect(await before.json()).toMatchObject({ status: "ok", course: { id: courseId, joined: false, conversationId: null, canJoin: true, canLeave: false } });
    expect(calls.filter(call => call.path.startsWith("/rest/v1/")).every(call =>
      call.method === "GET" || call.path.startsWith("/rest/v1/rpc/get_member_context"),
    )).toBe(true);
    expect(await (await handler(request(`courses/${courseId}/join`, {}))).json()).toEqual({ status: "joined" });
    const after = await handler(request(`courses/${courseId}`));
    expect(await after.json()).toMatchObject({ status: "ok", course: { joined: true, conversationId, canJoin: false, canLeave: true } });
    expect(await (await handler(request(`courses/${courseId}/leave`, {}))).json()).toEqual({ status: "left" });
    expect(await (await handler(request(`courses/${courseId}`))).json()).toMatchObject({ course: { joined: false, conversationId: null } });
    const insert = calls.find(call => call.method === "POST" && call.path.includes("/course_members"));
    expect(insert!.body).toEqual({ course_id: courseId });
    const deletion = calls.find(call => call.method === "DELETE");
    expect(new URL(`https://synthetic.example${deletion!.path}`).searchParams.get("user_id")).toBe(`eq.${userId}`);
  });

  it("切换学校后再次打开刚才的课程详情时重新校验当前学校", async () => {
    const handler = api();
    expect((await handler(request(`courses/${courseId}`))).status).toBe(200);
    currentSchool = "umich";
    const response = await handler(request(`courses/${courseId}`));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: "not_available" });
  });

  it.each(["", "/join", "/leave"])("跨校课程 %s 不可访问且不写数据", async (action) => {
    courseSchool = "umich";
    const response = await api()(request(`courses/${courseId}${action}`, action ? {} : undefined));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: "not_available" });
    expect(calls.some(call => call.method === "DELETE" || (call.method === "POST" && call.path.includes("/course_members")))).toBe(false);
  });

  it("归档课只允许已加入成员读取，旧学期不能加入或退出", async () => {
    courseTerm = "2025-fall"; archived = true;
    const handler = api();
    expect(await (await handler(request(`courses/${courseId}`))).json()).toMatchObject({ course: { joined: true, archived: true, canJoin: false, canLeave: false, conversationId } });
    expect((await handler(request(`courses/${courseId}/join`, {}))).status).toBe(404);
    expect((await handler(request(`courses/${courseId}/leave`, {}))).status).toBe(404);
    archived = false;
    expect((await handler(request(`courses/${courseId}/leave`, {}))).status).toBe(404);
    joined = false;
    expect((await handler(request(`courses/${courseId}`))).status).toBe(404);
  });

  it("从搜索打开课程时学期滚动会使旧候选失效，归档列表仍可读取", async () => {
    const handler = api();
    expect((await handler(request(`courses/${courseId}?scope=current`))).status).toBe(200);
    currentTerm = "2027-spring";
    const stale = await handler(request(`courses/${courseId}?scope=current`));
    expect(stale.status).toBe(404);
    expect(await stale.json()).toEqual({ status: "not_available" });
    expect((await handler(request(`courses/${courseId}`))).status).toBe(200);
    expect((await handler(request(`courses/${courseId}?scope=current&scope=current`))).status).toBe(400);
    expect((await handler(request(`courses/${courseId}?scope=archived`))).status).toBe(400);
  });

  it("重复加入和写入被拒绝沿用既有失败语义，重复退出不可误报有权限", async () => {
    const handler = api();
    for (const error of ["duplicate", "rls"]) {
      failure = error;
      const response = await handler(request(`courses/${courseId}/join`, {}));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "temporarily_unavailable" });
    }
    failure = null; joined = false;
    expect((await handler(request(`courses/${courseId}/leave`, {}))).status).toBe(404);
  });

  it("同时加入同一课程沿用唯一键冲突结果，客户端可重新读取最终状态", async () => {
    joined = false;
    const handler = api();
    const responses = await Promise.all([
      handler(request(`courses/${courseId}/join`, {})),
      handler(request(`courses/${courseId}/join`, {})),
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 503]);
    expect(await (await handler(request(`courses/${courseId}`))).json()).toMatchObject({ course: { joined: true, conversationId } });
  });

  it("列表按 scope 和稳定键分页，使用当前学校而非邮箱学校", async () => {
    currentSchool = "umich"; dashboardCount = 3;
    const handler = api();
    const first = await (await handler(request("courses?limit=2"))).json();
    expect(first).toMatchObject({ schoolId: "umich", page: { nextOffset: 2 }, courses: [{ code: "CS 400" }, { code: "CS 401" }] });
    expect((await (await handler(request("courses?limit=2&offset=2"))).json()).page.nextOffset).toBeNull();
    expect(calls.find(call => call.path.includes("/get_dashboard_courses"))!.body).toEqual({ target_school: "umich" });
    const rpcPath = calls.find(call => call.path.includes("/get_dashboard_courses"))!.path;
    expect(new URL(`https://synthetic.example${rpcPath}`).searchParams.get("order")).toBe("code.asc,course_id.asc");
    archived = true;
    expect((await (await handler(request("courses?scope=archived"))).json()).courses[0].archived).toBe(true);
    expect((await (await handler(request("courses"))).json()).courses).toEqual([]);
  });

  it("课程详情附带目录信息：空白字段归 null，目录读不到时整体为 null", async () => {
    const handler = api();
    const info = { credits: "3", requisites: null, typicallyOffered: "Fall, Spring", description: "Intermediate programming." };
    expect((await (await handler(request(`courses/${courseId}`))).json()).course.info).toEqual(info);
    expect((await (await handler(request(`courses/${courseId}?scope=current`))).json()).course.info).toEqual(info);
    catalog = [{ ...course, code_normalized: "MATH100" }];
    expect((await (await handler(request(`courses/${courseId}`))).json()).course.info).toBeNull();
  });

  it("课友名单只给成员：合并好友关系，读不到关系时降级为 unavailable", async () => {
    const handler = api();
    const response = await handler(request(`courses/${courseId}/members`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", members: [
      { memberId: userId, displayName: "我", avatarUrl: null, relationship: "self", restriction: null, conversationId: null },
      { memberId: "55555555-5555-4555-8555-555555555555", displayName: "小林", avatarUrl: null, relationship: "friend", restriction: "none", conversationId },
      { memberId: "66666666-6666-4666-8666-666666666666", displayName: "成员", avatarUrl: null, relationship: "unavailable", restriction: null, conversationId: null },
    ] });
    expect(calls.find(call => call.path.includes("/get_course_room"))!.body).toEqual({ target_course: courseId, target_school: "uw-madison", message_limit: 1 });
    failure = "relationships";
    expect((await (await handler(request(`courses/${courseId}/members`))).json()).members.map((item: { relationship: string }) => item.relationship))
      .toEqual(["self", "unavailable", "unavailable"]);
    failure = null; joined = false;
    expect((await handler(request(`courses/${courseId}/members`))).status).toBe(404);
    expect((await handler(request(`courses/${courseId}/members?offset=1`))).status).toBe(400);
    expect((await handler(request(`courses/${courseId}/members`, {}))).status).toBe(405);
  });

  it.each(["courses?schoolId=umich", "courses?term=2025-fall", "courses?limit=0", "courses?limit=101", "courses?offset=-1", "courses?offset=1.5", "courses?limit=1&limit=2", "courses?scope=all", "courses/search?q=", `courses/search?q=${"x".repeat(121)}`, "courses/not-a-uuid"])("拒绝不支持或畸形请求 %s", async path => {
    const response = await api()(request(path));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ status: "invalid_request" });
  });

  it("开放下学期后：可按 term 搜下学期、加入下学期的课，列表标出 upcoming", async () => {
    nextTerm = "2027-spring"; courseTerm = "2027-spring"; joined = false;
    const handler = api();
    const search = await (await handler(request("courses/search?q=CS400&term=2027-spring"))).json();
    expect(search).toMatchObject({ status: "ok", currentTerm: "2026-fall", nextTerm: "2027-spring", courses: [{ code: "CS 400", term: "2027-spring" }] });
    const catalogRequest = calls.find(call => call.path.includes("/courses?"));
    expect(new URL(`https://synthetic.example${catalogRequest!.path}`).searchParams.get("term")).toBe("eq.2027-spring");

    expect(await (await handler(request(`courses/${courseId}`))).json()).toMatchObject({ course: { term: "2027-spring", archived: false, upcoming: true, canJoin: true } });
    expect(await (await handler(request(`courses/${courseId}/join`, {}))).json()).toEqual({ status: "joined" });
    expect(await (await handler(request("courses"))).json()).toMatchObject({ nextTerm: "2027-spring", courses: [{ term: "2027-spring", archived: false, upcoming: true }] });
  });

  it("没开放下学期时：按下学期搜是请求错误，下学期的课不能加入", async () => {
    courseTerm = "2027-spring"; joined = false;
    const handler = api();
    const search = await handler(request("courses/search?q=CS400&term=2027-spring"));
    expect(search.status).toBe(400);
    expect(await search.json()).toEqual({ status: "invalid_request" });
    expect((await handler(request(`courses/${courseId}/join`, {}))).status).toBe(404);
    expect(await (await handler(request("courses/search?q=CS400"))).json()).toMatchObject({ nextTerm: null });
  });

  it("拒绝客户端指定用户和非空加课请求，错误方法返回 JSON 405", async () => {
    const handler = api();
    expect((await handler(request(`courses/${courseId}/join`, { userId }))).status).toBe(400);
    const wrongMethod = await handler(request("courses", {}, token, "PATCH"));
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("GET");
    failure = "network";
    expect(await (await handler(request("courses"))).json()).toEqual({ status: "temporarily_unavailable" });
  });
});
