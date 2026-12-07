import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

import { createCourseService, type CourseCatalogEntry, type OpenTerms } from "./course-service";

/** 每类候选最多取多少行；排序和截断到 50 条由课程服务完成。 */
const CANDIDATE_LIMIT = 100;
const PAGE_SIZE = 1000;

type CourseRow = { id: string; school_id: string; code: string; title: string; term: string };

const toEntry = (row: CourseRow): CourseCatalogEntry => ({
  id: row.id, schoolId: row.school_id, code: row.code, title: row.title, term: row.term,
});

/** ILIKE 里的 % _ \ 按字面匹配，学生输入的符号不能变成通配符。 */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** 本校开放加入的学期；学校没设学期时为 null。 */
export async function getSupabaseOpenTerms(supabase: SupabaseClient<Database>, schoolId: string): Promise<OpenTerms | null> {
  const { data, error } = await supabase.from("school_term_settings")
    .select("current_term, next_term").eq("school_id", schoolId).maybeSingle();
  if (error) throw error;
  return data ? { current: data.current_term, next: data.next_term ?? null } : null;
}

/** 调用方已经读过开放学期时可以传进来，省一次查询。 */
export function createSupabaseCourseSearch(supabase: SupabaseClient<Database>, openTerms?: OpenTerms | null) {
  const scoped = (schoolId: string, term: string) => supabase.from("courses")
    .select("id, school_id, code, title, term").eq("school_id", schoolId).eq("term", term);

  return createCourseService({
    getOpenTerms: schoolId => openTerms === undefined ? getSupabaseOpenTerms(supabase, schoolId) : Promise.resolve(openTerms),

    async findCandidateCourses({ schoolId, term, codePrefixes, titleTerm }) {
      // 每个课号前缀单独查、各取 CANDIDATE_LIMIT 行：合在一个 or 里按课号排序截断时，
      // 字母序靠前的前缀会占满名额，把缩写换算出的学科挤掉。前缀已规范化为字母数字，
      // 可以直接用 like；课名关键词由客户端转义后走 ilike，不拼字符串。
      const results = await Promise.all([
        ...codePrefixes.map(prefix => scoped(schoolId, term)
          .like("code_normalized", `${prefix}%`)
          .order("code_normalized").order("id").limit(CANDIDATE_LIMIT)),
        titleTerm
          ? scoped(schoolId, term).ilike("title", `%${escapeLikePattern(titleTerm)}%`)
            .order("code_normalized").order("id").limit(CANDIDATE_LIMIT)
          : Promise.resolve({ data: [] as CourseRow[], error: null }),
      ]);

      const byId = new Map<string, CourseCatalogEntry>();
      for (const result of results) {
        if (result.error) throw result.error;
        for (const row of result.data ?? []) byId.set(row.id, toEntry(row));
      }
      return [...byId.values()];
    },

    async listCatalogCourses({ schoolId, term }) {
      // 只有近似匹配才会走到这里。先拿总数，其余分页并行取，免得上万门课串行几十轮。
      const page = (offset: number) => scoped(schoolId, term)
        .order("code_normalized").order("id").range(offset, offset + PAGE_SIZE - 1);
      const [first, { count, error: countError }] = await Promise.all([
        page(0),
        supabase.from("courses")
          .select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("term", term),
      ]);
      if (first.error) throw first.error;
      if (countError) throw countError;

      const offsets: number[] = [];
      for (let offset = PAGE_SIZE; offset < (count ?? 0); offset += PAGE_SIZE) offsets.push(offset);
      const rest = await Promise.all(offsets.map(page));
      const courses = (first.data ?? []).map(toEntry);
      for (const result of rest) {
        if (result.error) throw result.error;
        courses.push(...(result.data ?? []).map(toEntry));
      }
      return courses;
    },
  });
}
