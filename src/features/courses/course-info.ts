import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/** 课程目录里的补充信息；目录没有这门课或各字段都为空时为 null。 */
export type CourseInfo = {
  credits: string | null;
  requisites: string | null;
  typicallyOffered: string | null;
  description: string | null;
};

const clean = (value: string | null) => (value && value.trim() ? value.trim() : null);

/**
 * 按学校 + 规范化课号查 course_catalog。读取走成员自己的 RLS（已完成引导、当前学校），
 * 不新增可见范围。目录数据只是参考，读不到时返回 null，页面不显示简介即可。
 */
export async function readCourseInfo(
  supabase: SupabaseClient<Database>,
  schoolId: string,
  codeNormalized: string | null,
): Promise<CourseInfo | null> {
  if (!codeNormalized) return null;
  let data;
  try {
    const result = await supabase
      .from("course_catalog")
      .select("credits, requisites, typically_offered, description")
      .eq("school_id", schoolId)
      .eq("code_normalized", codeNormalized)
      .limit(1)
      .maybeSingle();
    if (result.error) return null;
    data = result.data;
  } catch {
    return null;
  }
  if (!data) return null;
  const info = {
    credits: clean(data.credits),
    requisites: clean(data.requisites),
    typicallyOffered: clean(data.typically_offered),
    description: clean(data.description),
  };
  return Object.values(info).some((value) => value !== null) ? info : null;
}

/** 先读课程的规范化课号再查目录；课程不在该学校时返回 null。 */
export async function readCourseInfoById(
  supabase: SupabaseClient<Database>,
  schoolId: string,
  courseId: string,
): Promise<CourseInfo | null> {
  try {
    const { data, error } = await supabase
      .from("courses")
      .select("code_normalized")
      .eq("id", courseId)
      .eq("school_id", schoolId)
      .maybeSingle();
    if (error || !data) return null;
    return await readCourseInfo(supabase, schoolId, data.code_normalized);
  } catch {
    return null;
  }
}
