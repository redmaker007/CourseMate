import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { Database } from "@/types/database";

import { codePrefixUpperBound, createSupabaseCourseSearch } from "./supabase-course-search";

type Row = {
  id: string;
  school_id: string;
  code: string;
  code_normalized: string;
  title: string;
  term: string;
};

/**
 * 只实现搜索用到的链式调用，按真实语义过滤、
 * 按 code_normalized 排序后截断，用来复现「候选名额被别的前缀占满」。
 */
function fakeSupabase(rows: Row[]) {
  const likeQueries: string[] = [];
  const ranges: [string, string, string][] = [];
  const exactQueries: string[][] = [];
  const from = (table: string) => {
    if (table !== "courses") throw new Error(`Unexpected table: ${table}`);
    const filters: ((row: Row) => boolean)[] = [];
    let limit = Infinity;
    const toPattern = (pattern: string, flags: string) =>
      new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, flags);
    const builder = {
      select: () => builder,
      eq: (column: keyof Row, value: string) => {
        filters.push((row) => row[column] === value);
        return builder;
      },
      in: (column: keyof Row, values: string[]) => {
        exactQueries.push(values);
        filters.push((row) => values.includes(row[column] ?? ""));
        return builder;
      },
      like: (column: keyof Row, pattern: string) => {
        likeQueries.push(pattern);
        const regex = toPattern(pattern, "");
        filters.push((row) => regex.test(row[column] ?? ""));
        return builder;
      },
      ilike: (column: keyof Row, pattern: string) => {
        const regex = toPattern(pattern.replace(/\\(.)/g, "$1"), "i");
        filters.push((row) => regex.test(row[column] ?? ""));
        return builder;
      },
      filter: (column: keyof Row, operator: string, pattern: string) => {
        if (operator !== "match") throw new Error(`Unexpected filter: ${operator}`);
        const regex = new RegExp(pattern);
        filters.push((row) => regex.test(row[column] ?? ""));
        return builder;
      },
      gte: (column: keyof Row, value: string) => {
        ranges.push(["gte", String(column), value]);
        filters.push((row) => (row[column] ?? "") >= value);
        return builder;
      },
      lt: (column: keyof Row, value: string) => {
        ranges.push(["lt", String(column), value]);
        filters.push((row) => (row[column] ?? "") < value);
        return builder;
      },
      not: (column: keyof Row, operator: string, pattern: string) => {
        if (operator !== "match") throw new Error(`Unexpected not filter: ${operator}`);
        const regex = new RegExp(pattern);
        filters.push((row) => !regex.test(row[column] ?? ""));
        return builder;
      },
      order: () => builder,
      limit: (value: number) => {
        limit = value;
        return builder;
      },
      then: (resolve: (value: { data: Row[]; error: null }) => unknown) =>
        resolve({
          data: rows
            .filter((row) => filters.every((filter) => filter(row)))
            .sort((a, b) => (a.code_normalized ?? "").localeCompare(b.code_normalized ?? ""))
            .slice(0, limit),
          error: null,
        }),
    };
    return builder;
  };
  return { client: { from } as unknown as SupabaseClient<Database>, likeQueries, exactQueries, ranges };
}

const rowsFor = (schoolId: string, subject: string, count: number): Row[] =>
  Array.from({ length: count }, (_, index) => {
    const code = `${subject} ${100 + index}`;
    return {
      id: `${subject}-${index}`,
      school_id: schoolId,
      code,
      code_normalized: code.toUpperCase().replace(/[^A-Z0-9]/g, ""),
      title: `Course ${index}`,
      term: "2026-fall",
    };
  });

function compSci(number: string, scope: Partial<Pick<Row, "school_id" | "term">> = {}): Row {
  return {
    id: number,
    school_id: "uw-madison",
    term: "2026-fall",
    code: `COMP SCI ${number}`,
    code_normalized: `COMPSCI${number.toUpperCase()}`,
    title: `课程 ${number}`,
    ...scope,
  };
}

describe("codePrefixUpperBound", () => {
  it("把最后一个能进位的字符换成字母表里的下一个，末尾的 Z 截掉", () => {
    expect(codePrefixUpperBound("S")).toBe("T");
    expect(codePrefixUpperBound("CS5")).toBe("CS6");
    expect(codePrefixUpperBound("EC9")).toBe("ECA");
    expect(codePrefixUpperBound("AZ")).toBe("B");
    expect(codePrefixUpperBound("ZZ")).toBeNull();
  });

  it("前缀含规范化之外的字符时不给上界", () => {
    expect(codePrefixUpperBound("cs")).toBeNull();
    expect(codePrefixUpperBound("C S")).toBeNull();
    expect(codePrefixUpperBound("")).toBeNull();
  });
});

describe("createSupabaseCourseSearch", () => {
  it("课号前缀查询带上索引范围，结果与只用 like 一致", async () => {
    const rows = [...rowsFor("uw-madison", "COMP SCI", 3), ...rowsFor("uw-madison", "COMM ARTS", 2), ...rowsFor("uw-madison", "CHEM", 2), ...rowsFor("uw-madison", "ZOOLOGY", 1)];
    const { client, ranges } = fakeSupabase(rows);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "COMP SCI");
    expect(result.map(({ code }) => code)).toEqual(["COMP SCI 100", "COMP SCI 101", "COMP SCI 102"]);
    expect(ranges).toContainEqual(["gte", "code_normalized", "COMPSCI"]);
    expect(ranges).toContainEqual(["lt", "code_normalized", "COMPSCJ"]);
  });

  it("保留课号前缀，再按键盘相邻键顺序列出同校同学期的建议", async () => {
    const codes = ["556", "558", "547", "567", "557A"];
    const rows = codes.map((number) => compSci(number));
    const { client } = fakeSupabase(rows);

    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null })
      .searchCourses("uw-madison", "cs557");

    expect(result.map(({ id, matchKind }) => [id, matchKind])).toEqual([
      ["557A", "subject_alias"],
      ["567", "code_suggestion"],
      ["547", "code_suggestion"],
      ["558", "code_suggestion"],
      ["556", "code_suggestion"],
    ]);
  });

  it.each(["cs537", "CS 537", "CS-537", "COMP SCI 537"])("%s 精确命中时不查相邻数字", async (query) => {
    const { client, exactQueries } = fakeSupabase([compSci("537"), compSci("538")]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", query);
    expect(result.map(({ id, matchKind }) => [id, matchKind])).toEqual([["537", "exact_code"]]);
    expect(exactQueries).toHaveLength(0);
  });

  it("数字纠错保留字母后缀和位数，排除别校和未开放学期", async () => {
    const { client, exactQueries } = fakeSupabase([
      compSci("549A", { school_id: "umich" }), compSci("569A", { term: "2026-spring" }),
      compSci("550A"), compSci("558A"), compSci("550"), compSci("5590A"), compSci("551A"),
    ]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "COMP SCI 559A");
    expect(result.map(({ id }) => id)).toEqual(["550A", "558A"]);
    expect(exactQueries).toEqual([["COMPSCI569A", "COMPSCI549A", "COMPSCI550A", "COMPSCI558A"]]);
  });

  it("两位数字只建议真实存在的两位课号；无结果时不读取全课表", async () => {
    const { client } = fakeSupabase([compSci("537"), compSci("547")]);
    const service = createSupabaseCourseSearch(client, { current: "2026-fall", next: null });
    expect((await service.searchCourses("uw-madison", "cs53")).map(({ id }) => id)).toEqual(["537"]);
    expect(await service.searchCourses("uw-madison", "cs0099")).toEqual([]);
  });

  it("两位相邻课号实际存在时排在更长的前缀结果之后", async () => {
    const { client } = fakeSupabase([compSci("537"), compSci("54"), compSci("547")]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "cs53");
    expect(result.map(({ id, matchKind }) => [id, matchKind])).toEqual([
      ["537", "subject_alias"], ["54", "code_suggestion"],
    ]);
  });

  it("学科少打一个字母时保留原编号，只建议本学期真实课程", async () => {
    const { client } = fakeSupabase([
      compSci("537"), compSci("538"), compSci("539"),
      { ...compSci("537", { term: "2026-spring" }), code: "COMP SCQ 537", code_normalized: "COMPSCQ537" },
      { ...compSci("537", { school_id: "umich" }), code: "COMP SCB 537", code_normalized: "COMPSCB537" },
    ]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "COMP SC 537");
    expect(result.map(({ id, matchKind }) => [id, matchKind])).toEqual([["537", "code_suggestion"]]);
  });

  it("学科自带数字时仍按末尾数字纠错", async () => {
    const { client, exactQueries } = fakeSupabase([
      { ...compSci("538"), code: "D2L 538", code_normalized: "D2L538" },
      { ...compSci("537"), code: "D3L 537", code_normalized: "D3L537" },
    ]);
    const service = createSupabaseCourseSearch(client, { current: "2026-fall", next: null });
    expect((await service.searchCourses("uw-madison", "D2L 537")).map(({ code }) => code)).toEqual(["D2L 538"]);
    expect(exactQueries).toEqual([["D2L547", "D2L527", "D2L538", "D2L536"]]);
    expect((await service.searchCourses("uw-madison", "D2LL 538")).map(({ code }) => code)).toEqual(["D2L 538"]);
  });

  it("数字行左端只有右邻键，其他位和课号后缀保持原样", async () => {
    const { client, exactQueries } = fakeSupabase([compSci("512A"), compSci("510A"), compSci("521A")]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "CS 511A");
    expect(result.map(({ id }) => id)).toEqual(["521A", "512A"]);
    expect(exactQueries).toEqual([["CS521A", "COMPSCI521A", "CS512A", "COMPSCI512A"]]);
  });

  it("已识别学科的课号查询只返回课号候选", async () => {
    const { client } = fakeSupabase([
      compSci("557A"), compSci("567"),
      { ...compSci("700"), code: "MATH 700", code_normalized: "MATH700", title: "COMP SCI 557 Seminar" },
    ]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "COMP SCI 557");
    expect(result.map(({ id }) => id)).toEqual(["557A", "567"]);
  });

  it("未知课号的两种空格写法都保持有界，数字课名仍可近似命中", async () => {
    const { client } = fakeSupabase([
      { ...compSci("250"), title: "Studio 54" },
      { ...compSci("222"), code: "MATH 222", code_normalized: "MATH222", title: "Calculus 2" },
    ]);
    const service = createSupabaseCourseSearch(client, { current: "2026-fall", next: null });
    expect(await service.searchCourses("uw-madison", "XYZZ 999")).toEqual([]);
    expect(await service.searchCourses("uw-madison", "XYZZ999")).toEqual([]);
    expect((await service.searchCourses("uw-madison", "Studio54")).map(({ title, matchKind }) => [title, matchKind]))
      .toEqual([["Studio 54", "title_similar"]]);
    expect((await service.searchCourses("uw-madison", "Calculus 3")).map(({ title, matchKind }) => [title, matchKind]))
      .toEqual([["Calculus 2", "title_similar"]]);
  });

  it("已识别出学科时避免跳到相似的其他学科", async () => {
    const { client } = fakeSupabase([compSci("502"), {
      ...compSci("537"), code: "COMP SC 537", code_normalized: "COMPSC537",
    }]);
    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("uw-madison", "COMP SCI 537");
    expect(result).toEqual([]);
  });

  it("每个课号前缀单独取候选，字母序靠前的前缀占不满缩写学科的名额", async () => {
    // 密歇根搜 cs：字面 CS 开头的课按字母序排在 EECS 前，合并查询时会占满 100 行。
    const { client, likeQueries } = fakeSupabase([
      ...rowsFor("umich", "CS", 120),
      ...rowsFor("umich", "EECS", 30),
    ]);

    const result = await createSupabaseCourseSearch(client, { current: "2026-fall", next: null }).searchCourses("umich", "cs");

    expect(likeQueries.sort()).toEqual(["CS%", "EECS%"]);
    expect(result).toHaveLength(50);
    expect(result.slice(0, 30).every((course) => course.code.startsWith("EECS "))).toBe(true);
    expect(result[30].code.startsWith("CS ")).toBe(true);
  });
});
