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
    const query = readCourseSuggestionQuery(new URL(request.url).searchParams);
    if (!query) return Response.json({ status: "invalid_request" }, { status: 400, headers });

    const result = await getCourseSuggestions(await createClient(), member.schoolId, query);
    return Response.json(result, { headers });
  } catch {
    return Response.json({ status: "temporarily_unavailable" }, { status: 503, headers });
  }
}
