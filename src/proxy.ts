import { NextResponse, type NextRequest } from "next/server";

import { resolveProtectedAccess } from "@/features/auth/protected-access";
import { updateSession } from "@/lib/supabase/proxy";

const SESSION_RESPONSE_HEADERS = ["cache-control", "expires", "pragma"];

function withSessionState(response: NextResponse, sessionResponse: NextResponse) {
  for (const cookie of sessionResponse.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  for (const name of SESSION_RESPONSE_HEADERS) {
    const value = sessionResponse.headers.get(name);
    if (value) response.headers.set(name, value);
  }

  return response;
}

/**
 * Next 16 把 middleware 改名为 proxy，导出的函数名也从 middleware 变成 proxy。
 *
 * 这里只做两件事：刷新 session，以及把没有完整成员会话的用户挡在受保护路由外。
 * 数据访问仍由各 Server Action / Route Handler 和 Supabase RLS 重新授权，不能只信 Proxy。
 */
export async function proxy(request: NextRequest) {
  // 移动入口逐请求验证 Bearer，不能先刷新网站 Cookie 或返回登录 HTML。
  if (request.nextUrl.pathname.startsWith("/api/mobile/v1/")) {
    return NextResponse.next();
  }
  const { response, memberSession } = await updateSession(request);
  const { pathname } = request.nextUrl;
  const access = resolveProtectedAccess(pathname, memberSession);

  if (access.status === "redirect_to_login") {
    // 消息客户端读取 JSON。页面和 /api/ping 仍依赖原来的登录跳转。
    if (pathname.startsWith("/api/messages/") || pathname.startsWith("/api/courses/")) {
      return withSessionState(
        NextResponse.json({ error: "unauthorized" }, {
          status: 401,
          headers: { "Cache-Control": "private, no-store" },
        }),
        response,
      );
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", access.nextPath);
    return withSessionState(NextResponse.redirect(loginUrl), response);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * 跳过静态资源和图片优化请求，避免每个 asset 都打一次 Supabase auth。
     * manifest.webmanifest、sw.js、offline.html 要让未登录的浏览器也能取到，否则会被重定向到登录页。
     * privacy／terms／support 是公开的隐私政策、用户协议和帮助页（App Store 要求可公开访问），
     * 只排除这三个路径本身及其子路径。
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|(?:privacy|terms|support)(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
