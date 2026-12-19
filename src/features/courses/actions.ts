"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { CourseMessageActionState } from "./course-action-state";
import { courseDetailPath, isUuid } from "./course-identifiers";
import { createProductionCourseOperations } from "./production-course-operations";
import { CONTENT_REJECTED_MESSAGE } from "@/features/moderation/content-filter";

export async function joinCourseAction(courseId: string) {
  if (!isUuid(courseId)) redirect("/dashboard?courseAction=invalid");
  const detailPath = courseDetailPath(courseId);
  let result: Awaited<ReturnType<Awaited<ReturnType<typeof createProductionCourseOperations>>["joinCourse"]>>;
  try {
    const operations = await createProductionCourseOperations();
    result = await operations.joinCourse(courseId);
  } catch {
    redirect(`${detailPath}?courseAction=failed`);
  }
  if (result.status !== "joined") {
    redirect(`${detailPath}?courseAction=failed`);
  }
  revalidatePath("/dashboard");
  revalidatePath(detailPath);
  revalidatePath(`/courses/${courseId}`);
  // 加课的目的就是进群聊：成功后直接进课程页，失败才留在详情页提示重试。
  redirect(`/courses/${courseId}`);
}

export async function leaveCourseAction(courseId: string) {
  if (!isUuid(courseId)) redirect("/dashboard?courseAction=invalid");
  let result: Awaited<ReturnType<Awaited<ReturnType<typeof createProductionCourseOperations>>["leaveCourse"]>>;
  try {
    const operations = await createProductionCourseOperations();
    result = await operations.leaveCourse(courseId);
  } catch {
    redirect(`/courses/${courseId}?courseAction=failed`);
  }
  if (result.status !== "left") {
    redirect(`/courses/${courseId}?courseAction=failed`);
  }
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function sendCourseMessageAction(
  _previousState: CourseMessageActionState,
  formData: FormData,
): Promise<CourseMessageActionState> {
  const courseId = formData.get("courseId");
  const conversationId = formData.get("conversationId");
  const clientMessageId = formData.get("clientMessageId");
  const attemptedBody = String(formData.get("body") ?? "");
  const attempt = {
    clientMessageId: String(clientMessageId ?? ""),
    attemptedBody,
  };
  if (
    !isUuid(courseId) ||
    !isUuid(conversationId) ||
    !isUuid(clientMessageId)
  ) {
    return {
      status: "invalid",
      message: "课程信息无效，请刷新页面。",
      ...attempt,
    };
  }

  let result: Awaited<ReturnType<Awaited<ReturnType<typeof createProductionCourseOperations>>["sendCourseMessage"]>>;
  try {
    const operations = await createProductionCourseOperations();
    result = await operations.sendCourseMessage(
      conversationId,
      clientMessageId,
      attemptedBody,
    );
  } catch {
    return {
      status: "unavailable",
      message: "消息暂时无法发送。",
      ...attempt,
    };
  }
  switch (result.status) {
    case "sent":
      revalidatePath(`/courses/${courseId}`);
      return {
        status: "sent",
        message: "消息已发送。",
        ...attempt,
        savedMessage: result.message,
      };
    case "invalid":
      return {
        status: "invalid",
        message: "请输入 1–4000 个字符。",
        ...attempt,
      };
    case "content_rejected":
      return {
        status: "invalid",
        message: CONTENT_REJECTED_MESSAGE,
        ...attempt,
      };
    case "unauthenticated":
      return { status: "invalid", message: "请登录并完成个人资料。", ...attempt };
    case "not_available":
    case "not_allowed":
      return { status: "invalid", message: "当前课程会话不可发送消息。", ...attempt };
    case "idempotency_conflict":
      return { status: "invalid", message: "发送内容已改变，请作为新消息发送。", ...attempt };
    case "temporarily_unavailable":
      return {
        status: "unavailable",
        message: "消息暂时无法发送。",
        ...attempt,
      };
  }
}
