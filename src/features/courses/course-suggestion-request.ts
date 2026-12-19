import type { CourseSuggestions } from "./course-service";

export type CourseSuggestionResponse = {
  status: "ok";
  schoolId: string;
  currentTerm: string | null;
} & CourseSuggestions;

export function readCourseSuggestionQuery(params: URLSearchParams) {
  const query = params.get("q")?.trim();
  return params.size === 1 && query && Array.from(query).length <= 120 ? query : null;
}

export async function requestCourseSuggestions(query: string, signal: AbortSignal): Promise<CourseSuggestionResponse> {
  const params = new URLSearchParams({ q: query.trim() });
  const response = await fetch("/api/courses/suggestions?" + params, { signal, redirect: "error" });
  if (!response.ok) throw new Error("建议查询失败");
  const result: CourseSuggestionResponse = await response.json();
  if (result.status !== "ok") throw new Error("建议响应无效");
  return result;
}
