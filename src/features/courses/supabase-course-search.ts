import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

import {
  COURSE_CANDIDATE_LIMIT,
  createCourseService,
  NORMALIZED_SUBJECT_PATTERN,
  isOpenTerm,
  resolveSearchTerm,
  type CourseCatalogEntry,
  type OpenTerms,
} from "./course-service";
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

/** 本校开放加入的学期；学校没设学期时为 null。 */
export async function getSupabaseOpenTerms(supabase: SupabaseClient<Database>, schoolId: string): Promise<OpenTerms | null> {
  const { data, error } = await supabase.from("school_term_settings")
    .select("current_term, next_term").eq("school_id", schoolId).maybeSingle();
  if (error) throw error;
  return data ? { current: data.current_term, next: data.next_term ?? null } : null;
}

const CODE_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * 课号前缀的排序上界：以 prefix 开头的规范化课号都小于它。没有上界（全是 Z）时返回 null。
 *
 * 只有 like 时，带 order by code_normalized 的查询会改走 (school_id, code_normalized, term)
 * 唯一索引、从本校第一门课一路扫到前缀处：2026-12 生产 UMich 搜「S」要过滤掉 1.8 万行、约 80ms，
 * 学科联想一次输入最多连查 8 轮。补上范围条件后两个索引都能直接定位，同一查询约 5ms。
 * 规范化课号只含 0-9、A-Z，生产库 en_US 排序与字节序对全部 34,509 个课号一致（12-17 核对），
 * 范围条件只用来缩小扫描，结果仍由 like 判定。
 */
export function codePrefixUpperBound(prefix: string) {
  if (!/^[A-Z0-9]+$/.test(prefix)) return null;
  for (let index = prefix.length - 1; index >= 0; index -= 1) {
    const position = CODE_ALPHABET.indexOf(prefix[index]);
    if (position < CODE_ALPHABET.length - 1) return prefix.slice(0, index) + CODE_ALPHABET[position + 1];
  }
  return null;
}

export async function getCourseSuggestions(
  supabase: SupabaseClient<Database>,
  schoolId: string,
  query: string,
  requestedTerm?: string | null,
): Promise<CourseSuggestionResponse | { status: "invalid_request" }> {
  const openTerms = await getSupabaseOpenTerms(supabase, schoolId);
  // 传了不在开放学期内的 term 按请求错误处理，不悄悄换成当前学期（与 courses/search 一致）。
  if (requestedTerm != null && !isOpenTerm(openTerms, requestedTerm)) return { status: "invalid_request" };
  const result = await createSupabaseCourseSearch(supabase, openTerms).suggestCourses(schoolId, query, requestedTerm);
  return {
    status: "ok",
    schoolId,
    currentTerm: openTerms?.current ?? null,
    nextTerm: openTerms?.next ?? null,
    term: openTerms ? resolveSearchTerm(openTerms, requestedTerm) : null,
    ...result,
  };
}

/** 调用方已经读过开放学期时可以传进来，省一次查询。 */
export function createSupabaseCourseSearch(supabase: SupabaseClient<Database>, openTerms?: OpenTerms | null) {
  const scoped = (schoolId: string, term: string) => supabase.from("courses")
    .select("id, school_id, code, title, term").eq("school_id", schoolId).eq("term", term);

  return createCourseService({
    getOpenTerms: schoolId => openTerms === undefined ? getSupabaseOpenTerms(supabase, schoolId) : Promise.resolve(openTerms),

    async findCandidateCourses({ schoolId, term, codePrefixes, titleTerms, excludeSubjects = [] }) {
      // 每个课号前缀单独查、各取 CANDIDATE_LIMIT 行：合在一个 or 里按课号排序截断时，
      // 字母序靠前的前缀会占满名额，把缩写换算出的学科挤掉。前缀已规范化为字母数字，
      // 可以直接用 like；课名关键词由客户端转义后走 ilike，不拼字符串。
      const results = await Promise.all([
        ...codePrefixes.map(prefix => {
          const query = scoped(schoolId, term).like("code_normalized", `${prefix}%`);
          // 过滤方法在同一个查询对象上追加条件，不需要接住返回值。
          if (/^[A-Z0-9]+$/.test(prefix)) query.gte("code_normalized", prefix);
          const upper = codePrefixUpperBound(prefix);
          if (upper) query.lt("code_normalized", upper);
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
