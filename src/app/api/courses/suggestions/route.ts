import { getCurrentMember } from "@/features/auth/session";
import { readCourseSuggestionQuery } from "@/features/courses/course-suggestion-request";
import { getCourseSuggestions } from "@/features/courses/supabase-course-search";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const member = await getCurrentMember();
    if (!member) return Response.json({ status: "unauthorized" }, { status: 401, headers });
    if (!member.onboardingComplete) {
      return Response.json({ status: "onboarding_required" }, { status: 403, headers });
    }
    const request_ = readCourseSuggestionQuery(new URL(request.url).searchParams);
    if (!request_) return Response.json({ status: "invalid_request" }, { status: 400, headers });

    const result = await getCourseSuggestions(await createClient(), member.schoolId, request_.query, request_.term);
    return Response.json(result, { status: result.status === "ok" ? 200 : 400, headers });
  } catch {
    return Response.json({ status: "temporarily_unavailable" }, { status: 503, headers });
  }
}
