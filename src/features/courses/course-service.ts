import { expandSubjectAliases, normalizeCode } from "./course-aliases";

export type CourseCatalogEntry = {
  id: string;
  schoolId: string;
  code: string;
  title: string;
  term: string;
};

export type CourseMatchKind =
  | "exact_code"
  | "code_prefix"
  | "subject_alias"
  | "code_suggestion"
  | "title_keyword"
  | "title_similar";

export type CourseSearchResult = CourseCatalogEntry & {
  matchKind: CourseMatchKind;
};

/** 学校开放加入的学期：当前学期，以及管理员开放的下学期（可能没有）。见 ADR-0014。 */
export type OpenTerms = { current: string; next: string | null };

/** 学生要搜的学期：只能是开放学期之一，其他值（包括没传）一律按当前学期。 */
export function resolveSearchTerm(terms: OpenTerms, requested?: string | null) {
  return requested && terms.next && requested === terms.next ? terms.next : terms.current;
}

/** 课程属于开放学期（当前学期或管理员开放的下学期）才能加入、退出。 */
export function isOpenTerm(terms: OpenTerms | null, term: string) {
  return terms !== null && (term === terms.current || term === terms.next);
}

type SubjectSuggestion = {
  code: string;
  matchKind: "subject_exact" | "subject_alias" | "subject_prefix" | "subject_suggestion";
};

type CourseSuggestion = Pick<CourseCatalogEntry, "id" | "code" | "title"> & {
  matchKind: Exclude<CourseMatchKind, "title_keyword" | "title_similar">;
};

export type CourseSuggestions =
  | { stage: "subject"; suggestions: SubjectSuggestion[] }
  | { stage: "course"; suggestions: CourseSuggestion[] };

/** 一次搜索最多返回的课程数。大学课表上万门，「A」这种前缀不能整份列出来。 */
export const SEARCH_RESULT_LIMIT = 50;
/** 一个课号前缀、关键词或学科纠错条件最多读取的课程数。 */
export const COURSE_CANDIDATE_LIMIT = 100;
const SUGGESTION_LIMIT = 8;

export interface CourseDataAdapter {
  getOpenTerms(schoolId: string): Promise<OpenTerms | null>;
  /** 所搜学期的整份课表。只在直接匹配不到、需要做近似名称匹配时才读。 */
  listCatalogCourses(scope: {
    schoolId: string;
    term: string;
  }): Promise<CourseCatalogEntry[]>;
  /**
   * 可选：在数据库里先按课号前缀或课名关键词缩小范围，避免每次搜索都读整份课表。
   * 返回的是候选，最终是否匹配、怎么排序仍由本服务判断。
   */
  findCandidateCourses?(scope: {
    schoolId: string;
    term: string;
    codePrefixes: string[];
    titleTerms: string[];
    excludeSubjects?: string[];
  }): Promise<CourseCatalogEntry[]>;
  findCoursesByCode?(scope: {
    schoolId: string;
    term: string;
    codes: string[];
  }): Promise<CourseCatalogEntry[]>;
  findCoursesForNumber?(scope: {
    schoolId: string;
    term: string;
    ending: string;
  }): Promise<CourseCatalogEntry[]>;
  findSimilarSubjectCourses?(scope: {
    schoolId: string;
    term: string;
    subject: string;
  }): Promise<CourseCatalogEntry[]>;
}

const NUMBER_ROW = "1234567890";
// 学科本身可以含数字，例如 D2L。编号从学科最后一个字母之后开始。
export const NORMALIZED_SUBJECT_PATTERN = "[A-Z0-9]*[A-Z]";
const COURSE_CODE = new RegExp(`^(${NORMALIZED_SUBJECT_PATTERN})(\\d+)([A-Z]*)$`);

function neighboringNumbers(number: string) {
  const neighbors: string[] = [];
  for (let index = Math.max(0, number.length - 2); index < number.length; index += 1) {
    const key = NUMBER_ROW.indexOf(number[index]);
    for (const digit of [NUMBER_ROW[key + 1], NUMBER_ROW[key - 1]]) {
      if (digit) neighbors.push(number.slice(0, index) + digit + number.slice(index + 1));
    }
  }
  return neighbors;
}

function normalizeTitle(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function editDistance(left: string, right: string) {
  const leftCharacters = Array.from(left);
  const rightCharacters = Array.from(right);
  let previous = rightCharacters.map((_, index) => index + 1);
  previous.unshift(0);

  for (let leftIndex = 0; leftIndex < leftCharacters.length; leftIndex += 1) {
    const current = [leftIndex + 1];
    for (
      let rightIndex = 0;
      rightIndex < rightCharacters.length;
      rightIndex += 1
    ) {
      current.push(
        Math.min(
          current[rightIndex] + 1,
          previous[rightIndex + 1] + 1,
          previous[rightIndex] +
            (leftCharacters[leftIndex] === rightCharacters[rightIndex] ? 0 : 1),
        ),
      );
    }
    previous = current;
  }

  return previous[rightCharacters.length];
}

function titleSimilarity(left: string, right: string) {
  const longest = Math.max(Array.from(left).length, Array.from(right).length);
  return longest === 0 ? 1 : 1 - editDistance(left, right) / longest;
}

type SearchPlan = {
  queryCode: string;
  aliasCodes: string[];
  queryTitle: string;
};

function planSearch(schoolId: string, query: string): SearchPlan {
  return {
    queryCode: normalizeCode(query),
    aliasCodes: expandSubjectAliases(schoolId, query),
    queryTitle: normalizeTitle(query),
  };
}

function classifyMatch(
  course: CourseCatalogEntry,
  plan: SearchPlan,
  { allowSimilar }: { allowSimilar: boolean },
) {
  const courseCode = normalizeCode(course.code);
  const courseTitle = normalizeTitle(course.title);

  if (plan.queryCode && courseCode === plan.queryCode) {
    return { kind: "exact_code" as const, score: 1 };
  }
  // 缩写换算出的课号也算精确，但排在和原文一模一样的课号后面。
  if (plan.aliasCodes.includes(courseCode)) {
    return { kind: "exact_code" as const, score: 0.99 };
  }
  // 查询本身是已知的学科叫法时，按该叫法的学科排在字面课号前缀前面：在 UW–Madison
  // 搜「cs」，字面以 CS 开头的 CS&D、CSCS 有 60 门，排在前面会把 COMP SCI 挤出 50 条上限。
  if (plan.aliasCodes.some((prefix) => courseCode.startsWith(prefix))) {
    return { kind: "subject_alias" as const, score: 1 };
  }
  if (plan.queryCode && courseCode.startsWith(plan.queryCode)) {
    return { kind: "code_prefix" as const, score: 1 };
  }
  if (plan.queryTitle && courseTitle.includes(plan.queryTitle)) {
    return { kind: "title_keyword" as const, score: 1 };
  }
  if (!allowSimilar) return null;

  const similarity = titleSimilarity(courseTitle, plan.queryTitle);
  return similarity >= 0.65
    ? { kind: "title_similar" as const, score: similarity }
    : null;
}

const MATCH_PRIORITY = {
  exact_code: 0,
  subject_alias: 1,
  code_prefix: 2,
  title_keyword: 3,
  title_similar: 4,
} as const;

function rank(
  courses: CourseCatalogEntry[],
  plan: SearchPlan,
  options: { allowSimilar: boolean },
): CourseSearchResult[] {
  return courses
    .map((course) => {
      const match = classifyMatch(course, plan, options);
      return match ? { ...course, matchKind: match.kind, score: match.score } : null;
    })
    .filter((course) => course !== null)
    .sort(
      (left, right) =>
        MATCH_PRIORITY[left.matchKind] - MATCH_PRIORITY[right.matchKind] ||
        right.score - left.score ||
        left.code.localeCompare(right.code) ||
        left.id.localeCompare(right.id),
    )
    .slice(0, SEARCH_RESULT_LIMIT)
    .map(({ score, ...course }) => {
      void score;
      return course;
    });
}

function appendCodeSuggestions(
  direct: CourseSearchResult[],
  codes: string[],
  matches: CourseCatalogEntry[],
): CourseSearchResult[] {
  const byCode = new Map(matches.map((course) => [normalizeCode(course.code), course]));
  const seen = new Set(direct.map(({ id }) => id));
  const suggestions: CourseSearchResult[] = [];
  for (const code of codes) {
    const match = byCode.get(code);
    if (!match || seen.has(match.id)) continue;
    seen.add(match.id);
    suggestions.push({ ...match, matchKind: "code_suggestion" });
  }
  const visibleSuggestions = suggestions.slice(0, SEARCH_RESULT_LIMIT);
  // 给课号建议留位置，优先保留排在前面的直接结果。
  return [...direct.slice(0, SEARCH_RESULT_LIMIT - visibleSuggestions.length), ...visibleSuggestions];
}

function rankSubjectSuggestions(
  courses: CourseCatalogEntry[],
  subject: string,
  aliases: string[],
  allowSimilar = false,
): SubjectSuggestion[] {
  const bySubject = new Map<string, SubjectSuggestion>();
  for (const { code } of courses) {
    const key = COURSE_CODE.exec(normalizeCode(code))?.[1];
    if (!key || bySubject.has(key)) continue;
    const display = code.replace(/\d+[A-Z]*$/i, "").replace(/[\s-]+$/, "");
    const label = normalizeCode(display) === key ? display : key;
    let matchKind: SubjectSuggestion["matchKind"];
    if (key === subject) matchKind = "subject_exact";
    else if (aliases.includes(key)) matchKind = "subject_alias";
    else if (key.startsWith(subject)) matchKind = "subject_prefix";
    else if (allowSimilar && editDistance(subject, key) === 1) matchKind = "subject_suggestion";
    else continue;
    bySubject.set(key, { code: label, matchKind });
  }
  const priority = { subject_exact: 0, subject_alias: 1, subject_prefix: 2, subject_suggestion: 3 };
  return [...bySubject.values()].sort((a, b) =>
    priority[a.matchKind] - priority[b.matchKind] || a.code.localeCompare(b.code),
  ).slice(0, SUGGESTION_LIMIT);
}

function limitCourseSuggestions(matches: CourseSearchResult[]): CourseSuggestion[] {
  const direct: CourseSuggestion[] = [];
  const corrections: CourseSuggestion[] = [];
  for (const { id, code, title, matchKind } of matches) {
    if (matchKind === "title_keyword" || matchKind === "title_similar") continue;
    (matchKind === "code_suggestion" ? corrections : direct).push({ id, code, title, matchKind });
  }
  const visibleCorrections = corrections.slice(0, SUGGESTION_LIMIT / 2);
  return [...direct.slice(0, SUGGESTION_LIMIT - visibleCorrections.length), ...visibleCorrections];
}

export function createCourseService(data: CourseDataAdapter) {
  const service = {
    async searchCourses(
      schoolId: string,
      query: string,
      { courseOnly = false, term: requestedTerm }: { courseOnly?: boolean; term?: string | null } = {},
    ) {
      const normalizedQuery = query.trim();
      if (!normalizedQuery) return [];

      const openTerms = await data.getOpenTerms(schoolId);
      if (!openTerms) return [];
      const term = resolveSearchTerm(openTerms, requestedTerm);

      const plan = planSearch(schoolId, normalizedQuery);

      if (data.findCandidateCourses) {
        const codePrefixes = [...new Set([plan.queryCode, ...plan.aliasCodes].filter(Boolean))];
        const candidates = await data.findCandidateCourses({
          schoolId,
          term,
          codePrefixes,
          titleTerms: courseOnly ? [] : [plan.queryTitle],
        });
        const direct = rank(candidates, plan, { allowSimilar: false });
        const courseCode = COURSE_CODE.exec(plan.queryCode);
        if (courseCode && data.findCoursesByCode) {
          const [, subject, number, suffix] = courseCode;
          const ending = number + suffix;
          const subjects = codePrefixes.map((prefix) => prefix.slice(0, -ending.length));
          const codeMatches = direct.filter(({ code, matchKind }) =>
            matchKind !== "title_keyword" &&
            subjects.includes(COURSE_CODE.exec(normalizeCode(code))?.[1] ?? ""),
          );
          if (codeMatches[0]?.matchKind === "exact_code") return codeMatches;

          const codes = neighboringNumbers(number)
            .flatMap((neighbor) => subjects.map((subject) => subject + neighbor + suffix));
          const matches = await data.findCoursesByCode({ schoolId, term, codes });
          if (matches.length || plan.aliasCodes.length || codeMatches.length) {
            return appendCodeSuggestions(codeMatches, codes, matches);
          }

          // 原课号未命中时仍可能是正确学科。先确认学科，再尝试拼写纠正。
          const subjectCourses = await data.findCandidateCourses({
            schoolId, term, codePrefixes: [subject], titleTerms: [],
          });
          if (subjectCourses.some(({ code }) => COURSE_CODE.exec(normalizeCode(code))?.[1] === subject)) {
            return [];
          }

          if (data.findCoursesForNumber) {
            const sameNumber = await data.findCoursesForNumber({ schoolId, term, ending });
            const corrected = sameNumber.filter(({ code }) => {
              const candidate = COURSE_CODE.exec(normalizeCode(code));
              return candidate && candidate[2] + candidate[3] === ending && editDistance(subject, candidate[1]) === 1;
            });
            if (corrected.length) return appendCodeSuggestions([], corrected.map(({ code }) => normalizeCode(code)), corrected);
          }

          if (courseOnly) return [];
          // 未识别为本校学科的输入也可能是课名。文字和编号各自查候选，允许其中一部分拼错。
          if (direct.length) return direct;
          const titleWord = plan.queryTitle.match(/[a-z]+/)?.[0];
          const titleCandidates = await data.findCandidateCourses({
            schoolId, term, codePrefixes: [],
            titleTerms: titleWord ? [titleWord, ending.toLowerCase()] : [ending.toLowerCase()],
          });
          return rank(titleCandidates, plan, { allowSimilar: true });
        }
        if (direct.length > 0 && !courseOnly) return direct;
      }
      if (courseOnly) return [];

      // 直接匹配不到（多半是拼错了课名）时才读整份课表做近似匹配。
      const courses = await data.listCatalogCourses({ schoolId, term });
      return rank(courses, plan, { allowSimilar: true });
    },

    async suggestCourses(schoolId: string, query: string, requestedTerm?: string | null): Promise<CourseSuggestions> {
      const key = normalizeCode(query);
      const parsedCode = COURSE_CODE.exec(key);
      const openTerms = await data.getOpenTerms(schoolId);
      const courseSuggestions: CourseSuggestions = { stage: "course", suggestions: [] };
      const subjectSuggestions: CourseSuggestions = { stage: "subject", suggestions: [] };
      if (!key || !openTerms || !data.findCandidateCourses) return parsedCode ? courseSuggestions : subjectSuggestions;
      const term = resolveSearchTerm(openTerms, requestedTerm);

      if (parsedCode) {
        const matches = await service.searchCourses(schoolId, query, { courseOnly: true, term });
        courseSuggestions.suggestions = limitCourseSuggestions(matches);
        // D2L 也可能是正式学科。直接课号和明确分隔的课号意图优先。
        if (matches.some(({ matchKind }) => matchKind !== "code_suggestion") ||
          (matches.length && (!parsedCode[3] || /\s+\d/.test(query)))) return courseSuggestions;
      }

      const scope = { schoolId, term };
      const aliases = parsedCode ? [] : expandSubjectAliases(schoolId, query);
      const courses: CourseCatalogEntry[] = [];
      const seenSubjects = new Set<string>();
      for (let round = 0; round < SUGGESTION_LIMIT; round++) {
        const candidates = await data.findCandidateCourses({
          ...scope, codePrefixes: [key, ...aliases], titleTerms: [], excludeSubjects: [...seenSubjects],
        });
        courses.push(...candidates);
        subjectSuggestions.suggestions = rankSubjectSuggestions(courses, key, aliases);
        if (candidates.length < COURSE_CANDIDATE_LIMIT || subjectSuggestions.suggestions.length >= SUGGESTION_LIMIT) break;
        // 一个学科的课程可能占满候选。下一批跳过已见学科，不用分页遍历这些课。
        const previousSize = seenSubjects.size;
        for (const { code } of candidates) {
          const subject = COURSE_CODE.exec(normalizeCode(code))?.[1];
          if (subject) seenSubjects.add(subject);
        }
        if (seenSubjects.size === previousSize) break;
      }
      if (courseSuggestions.suggestions.length) {
        return subjectSuggestions.suggestions[0]?.matchKind === "subject_exact" ? subjectSuggestions : courseSuggestions;
      }
      if (subjectSuggestions.suggestions.length) return subjectSuggestions;
      const empty = parsedCode ? courseSuggestions : subjectSuggestions;
      if ((parsedCode && !parsedCode[3]) || key.length < 2 || key.length > 20 || !data.findSimilarSubjectCourses) return empty;

      const similar = await data.findSimilarSubjectCourses({ ...scope, subject: key });
      subjectSuggestions.suggestions = rankSubjectSuggestions(similar, key, [], true);
      return subjectSuggestions.suggestions.length ? subjectSuggestions : empty;
    },
  };
  return service;
}
