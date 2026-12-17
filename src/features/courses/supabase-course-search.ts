import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

import { COURSE_CANDIDATE_LIMIT, createCourseService, NORMALIZED_SUBJECT_PATTERN, type CourseCatalogEntry } from "./course-service";
import type { CourseSuggestionResponse } from "./course-suggestion-request";

const PAGE_SIZE = 1000;

type CourseRow = { id: string; school_id: string; code: string; title: string; term: string };

const toEntry = (row: CourseRow): CourseCatalogEntry => ({
  id: row.id, schoolId: row.school_id, code: row.code, title: row.title, term: row.term,
});

/** ILIKE 里的 % _ \ 按字面匹配，学生输入的符号不能变成通配符。 */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export async function getSupabaseCurrentTerm(supabase: SupabaseClient<Database>, schoolId: string) {
  const { data, error } = await supabase.from("school_term_settings")
    .select("current_term").eq("school_id", schoolId).maybeSingle();
  if (error) throw error;
  return data?.current_term ?? null;
}

export async function getCourseSuggestions(
  supabase: SupabaseClient<Database>,
  schoolId: string,
  query: string,
): Promise<CourseSuggestionResponse> {
  const currentTerm = await getSupabaseCurrentTerm(supabase, schoolId);
  const result = await createSupabaseCourseSearch(supabase, currentTerm).suggestCourses(schoolId, query);
  return { status: "ok", schoolId, currentTerm, ...result };
}

export function createSupabaseCourseSearch(supabase: SupabaseClient<Database>, currentTerm?: string | null) {
  const scoped = (schoolId: string, term: string) => supabase.from("courses")
    .select("id, school_id, code, title, term").eq("school_id", schoolId).eq("term", term);

  return createCourseService({
    getCurrentTerm: schoolId => currentTerm === undefined ? getSupabaseCurrentTerm(supabase, schoolId) : Promise.resolve(currentTerm),

    async findCandidateCourses({ schoolId, term, codePrefixes, titleTerms, excludeSubjects = [] }) {
      // 每个课号前缀单独查、各取 CANDIDATE_LIMIT 行：合在一个 or 里按课号排序截断时，
      // 字母序靠前的前缀会占满名额，把缩写换算出的学科挤掉。前缀已规范化为字母数字，
      // 可以直接用 like；课名关键词由客户端转义后走 ilike，不拼字符串。
      const results = await Promise.all([
        ...codePrefixes.map(prefix => {
          const query = scoped(schoolId, term).like("code_normalized", `${prefix}%`);
          if (excludeSubjects.length) {
            query.not("code_normalized", "match", "^(" + excludeSubjects.join("|") + ")[0-9]+[A-Z]*$");
          }
          return query.order("code_normalized").order("id").limit(COURSE_CANDIDATE_LIMIT);
        }),
        ...titleTerms.map(termFragment => scoped(schoolId, term).ilike("title", `%${escapeLikePattern(termFragment)}%`)
          .order("code_normalized").order("id").limit(COURSE_CANDIDATE_LIMIT)),
      ]);

      const byId = new Map<string, CourseCatalogEntry>();
      for (const result of results) {
        if (result.error) throw result.error;
        for (const row of result.data ?? []) byId.set(row.id, toEntry(row));
      }
      return [...byId.values()];
    },

    async findCoursesByCode({ schoolId, term, codes }) {
      const { data, error } = await scoped(schoolId, term).in("code_normalized", codes);
      if (error) throw error;
      return (data ?? []).map(toEntry);
    },

    async findCoursesForNumber({ schoolId, term, ending }) {
      if (!/^\d+[A-Z]*$/.test(ending)) return [];
      // 锁定数字及后缀，只用当期实际存在的课程判断学科纠错。
      const { data, error } = await scoped(schoolId, term)
        .filter("code_normalized", "match", `^${NORMALIZED_SUBJECT_PATTERN}${ending}$`)
        .order("code_normalized").order("id").limit(PAGE_SIZE);
      if (error) throw error;
      return (data ?? []).map(toEntry);
    },

    async findSimilarSubjectCourses({ schoolId, term, subject }) {
      if (!/^[A-Z0-9]{2,20}$/.test(subject)) return [];
      // 数据库先筛一次增删或替换。服务层再核对真正的学科部分。
      const edits = new Set([subject + "[A-Z0-9]"]);
      for (let index = 0; index < subject.length; index++) {
        const before = subject.slice(0, index);
        const after = subject.slice(index + 1);
        edits.add(before + after);
        edits.add(before + "[A-Z0-9]" + after);
        edits.add(before + "[A-Z0-9]" + subject.slice(index));
      }
      const { data, error } = await scoped(schoolId, term)
        .filter("code_normalized", "match", "^(" + [...edits].join("|") + ")[0-9]+[A-Z]*$")
        .order("code_normalized").order("id").limit(COURSE_CANDIDATE_LIMIT);
      if (error) throw error;
      return (data ?? []).map(toEntry);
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
