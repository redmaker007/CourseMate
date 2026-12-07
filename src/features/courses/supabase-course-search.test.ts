import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { Database } from "@/types/database";

import { createSupabaseCourseSearch } from "./supabase-course-search";

type Row = {
  id: string;
  school_id: string;
  code: string;
  code_normalized: string;
  title: string;
  term: string;
};

/**
 * 只实现搜索用到的链式调用：eq / like / ilike / order / limit，按真实语义过滤、
 * 按 code_normalized 排序后截断，用来复现「候选名额被别的前缀占满」。
 */
function fakeSupabase(rows: Row[]) {
  const likeQueries: string[] = [];
  const from = () => {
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
      like: (column: keyof Row, pattern: string) => {
        likeQueries.push(pattern);
        const regex = toPattern(pattern, "");
        filters.push((row) => regex.test(row[column]));
        return builder;
      },
      ilike: (column: keyof Row, pattern: string) => {
        const regex = toPattern(pattern.replace(/\\(.)/g, "$1"), "i");
        filters.push((row) => regex.test(row[column]));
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
            .sort((a, b) => a.code_normalized.localeCompare(b.code_normalized))
            .slice(0, limit),
          error: null,
        }),
    };
    return builder;
  };
  return { client: { from } as unknown as SupabaseClient<Database>, likeQueries };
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

describe("createSupabaseCourseSearch", () => {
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
