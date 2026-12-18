import type { CourseSuggestions } from "./course-service";

export type CourseSuggestionResponse = {
  status: "ok";
  schoolId: string;
  currentTerm: string | null;
  /** 管理员开放的下学期，没开放时为 null（ADR-0014）。 */
  nextTerm: string | null;
  /** 这批建议实际搜的学期。 */
  term: string | null;
} & CourseSuggestions;

/** 只接受 q 与可选的 term，各一次；term 是否属于开放学期由调用方核对。 */
export function readCourseSuggestionQuery(params: URLSearchParams) {
  const keys = [...params.keys()];
  if (keys.some(key => !["q", "term"].includes(key) || params.getAll(key).length !== 1)) return null;
  const query = params.get("q")?.trim();
  if (!query || Array.from(query).length > 120) return null;
  const term = params.get("term");
  if (term !== null && !term) return null;
  return { query, term };
}

export async function requestCourseSuggestions(
  query: string,
  signal: AbortSignal,
  term?: string | null,
): Promise<CourseSuggestionResponse> {
  const params = new URLSearchParams({ q: query.trim() });
  if (term) params.set("term", term);
  const response = await fetch("/api/courses/suggestions?" + params, { signal, redirect: "error" });
  if (!response.ok) throw new Error("建议查询失败");
  const result: CourseSuggestionResponse = await response.json();
  if (result.status !== "ok") throw new Error("建议响应无效");
  return result;
}
