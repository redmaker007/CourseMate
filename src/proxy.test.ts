import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const supabaseBoundary = vi.hoisted(() => ({
  authUser: {
    id: "user-1",
    email: "student@wisc.edu",
  } as { id: string; email: string } | null,
  incomingCookies: [] as Array<{ name: string; value: string }>,
  memberBinding: {
    user_id: "user-1",
    school_id: "uw-madison",
  } as { user_id: string; school_id: string } | null,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: {
      cookies: {
        getAll(): Array<{ name: string; value: string }>;
        setAll(
          cookies: Array<{
            name: string;
            value: string;
            options: Record<string, unknown>;
          }>,
          headers: Record<string, string>,
        ): void;
      };
    },
  ) => {
    return {
      auth: {
        // 校验路径本地验证令牌；getUser 会多一次网络往返，不应再被调用。
        getUser: async () => {
          throw new Error("proxy 不应调用 auth.getUser");
        },
        getClaims: async () => {
          supabaseBoundary.incomingCookies = options.cookies.getAll();
          options.cookies.setAll(
            [
              {
                name: "sb-session",
                value: "refreshed-session",
                options: { maxAge: 3600 },
              },
            ],
            {
              "Cache-Control":
                "private, no-cache, no-store, must-revalidate, max-age=0",
              Expires: "0",
              Pragma: "no-cache",
            },
          );
          const user = supabaseBoundary.authUser;
          return {
            data: user ? { claims: { sub: user.id, email: user.email } } : null,
            error: null,
          };
        },
      },
      // 成员会话只经 get_member_context 一次读取；故意没有 from，任何单独的表查询都会失败。
      rpc: async () => {
        const binding = supabaseBoundary.memberBinding;
        return {
          data: binding
            ? [
                {
                  user_id: binding.user_id,
                  home_school_id: binding.school_id,
                  enabled_school_id: "uw-madison",
                  current_school_id: binding.school_id,
                  onboarding_complete: true,
                  reverification_required: false,
                },
              ]
            : [],
          error: null,
        };
      },
    };
  },
}));

import { config, proxy } from "./proxy";

describe("proxy member session", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
    supabaseBoundary.authUser = {
      id: "user-1",
      email: "student@wisc.edu",
    };
    supabaseBoundary.incomingCookies = [];
    supabaseBoundary.memberBinding = {
      user_id: "user-1",
      school_id: "uw-madison",
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("移动 API 不使用网页 Cookie 刷新或跳转，由路由独立鉴权", async () => {
    supabaseBoundary.authUser = null;
    const response = await proxy(new NextRequest("https://coursemate.example/api/mobile/v1/session", {
      headers: { cookie: "sb-session=website-session" },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(supabaseBoundary.incomingCookies).toEqual([]);
  });

  it.each(["/api/messages/abc", "/api/courses/abc/messages"])(
    "网页消息接口 %s 会话失效时返回 JSON，并保留刷新后的 Cookie 和缓存头",
    async (path) => {
      supabaseBoundary.memberBinding = null;
      const response = await proxy(new NextRequest("https://coursemate.example" + path));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthorized" });
      expect(response.headers.get("location")).toBeNull();
      expect(response.cookies.get("sb-session")?.value).toBe("refreshed-session");
      expect(response.headers.get("cache-control")).toContain("no-store");
    },
  );

  it("未登录时搜课联想仍跳转登录", async () => {
    supabaseBoundary.authUser = null;
    const response = await proxy(new NextRequest("https://coursemate.example/api/courses/suggestions?q=cs"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://coursemate.example/login?next=%2Fapi%2Fcourses%2Fsuggestions",
    );
  });

  it("相似路径不能绕过网站保护", async () => {
    supabaseBoundary.authUser = null;
    const response = await proxy(new NextRequest("https://coursemate.example/api/mobile/v10/session"));
    expect(response.status).toBe(307);
  });

  it("浏览器重新访问时读取并安全写回刷新的成员会话 Cookie", async () => {
    const request = new NextRequest("https://coursemate.example/courses", {
      headers: { cookie: "sb-session=existing-session" },
    });

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(supabaseBoundary.incomingCookies).toContainEqual({
      name: "sb-session",
      value: "existing-session",
    });
    expect(response.cookies.get("sb-session")?.value).toBe(
      "refreshed-session",
    );
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/Secure/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=Lax/i);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("只有 Auth 会话但缺少成员绑定时拒绝受保护访问", async () => {
    supabaseBoundary.memberBinding = null;
    const request = new NextRequest("https://coursemate.example/courses", {
      headers: { cookie: "sb-session=auth-only-session" },
    });

    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://coursemate.example/login?next=%2Fcourses",
    );
    expect(response.cookies.get("sb-session")?.value).toBe(
      "refreshed-session",
    );
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("失效 Supabase 会话不能访问受保护路径", async () => {
    supabaseBoundary.authUser = null;
    supabaseBoundary.memberBinding = null;
    const request = new NextRequest("https://coursemate.example/courses");

    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://coursemate.example/login?next=%2Fcourses",
    );
  });

  it("matcher 放行公开静态资源与隐私政策页，但相似路径仍受保护", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/privacy", "/privacy/en", "/terms", "/support", "/manifest.webmanifest", "/offline.html"]) {
      expect(matcher.test(path), path).toBe(false);
    }
    for (const path of ["/privacyx", "/termsx", "/supporting", "/dashboard", "/settings", "/login", "/courses/privacy"]) {
      expect(matcher.test(path), path).toBe(true);
    }
  });
});
