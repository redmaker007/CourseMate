// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const boundary = vi.hoisted(() => ({
  getCurrentMember: vi.fn(),
  getCourseDetail: vi.fn(),
  joinCourseAction: vi.fn(),
}));

vi.mock("@/features/auth/session", () => boundary);
vi.mock("@/features/courses/queries", () => boundary);
vi.mock("@/features/courses/actions", () => boundary);
vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(path); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

import CourseDetailNotFound from "./not-found";
import CourseDetailPage from "./page";

const id = "13000000-0000-4000-8000-000000000001";
const member = { userId: "student", schoolId: "uw-madison", onboardingComplete: true };
const course = {
  id, schoolId: "uw-madison", code: "COMP SCI 537", title: "Introduction to Operating Systems",
  term: "2026-fall", joined: false, archived: false, canJoin: true,
};
const params = Promise.resolve({ courseId: id });
const searchParams = Promise.resolve({});

beforeEach(() => {
  vi.resetAllMocks();
  boundary.getCurrentMember.mockResolvedValue(member);
  boundary.getCourseDetail.mockResolvedValue({ course });
});
afterEach(cleanup);

it("未加入时显示加入按钮，打开详情只读取课程状态", async () => {
  render(await CourseDetailPage({ params, searchParams }));

  expect(screen.getByRole("heading", { name: course.code })).toBeTruthy();
  expect(screen.getByText(course.title)).toBeTruthy();
  expect(screen.getByText("2026 秋季 · 未加入")).toBeTruthy();
  expect(screen.getByRole("button", { name: "加入课程" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "打开群聊" })).toBeNull();
  expect(boundary.getCourseDetail).toHaveBeenCalledWith(member, id);
  expect(boundary.joinCourseAction).not.toHaveBeenCalled();
});

it("目录有这门课时显示学分与简介，没有时不留空框", async () => {
  boundary.getCourseDetail.mockResolvedValue({ course: { ...course, info: {
    credits: "3", requisites: null, typicallyOffered: "Fall, Spring", description: "Operating systems.",
  } } });
  render(await CourseDetailPage({ params, searchParams }));
  expect(screen.getByRole("region", { name: "课程简介" })).toBeTruthy();
  expect(screen.getByText("3 学分 · 通常开课：Fall, Spring")).toBeTruthy();
  cleanup();

  boundary.getCourseDetail.mockResolvedValue({ course: { ...course, info: null } });
  render(await CourseDetailPage({ params, searchParams }));
  expect(screen.queryByRole("region", { name: "课程简介" })).toBeNull();
});

it("已加入时显示独立群聊入口", async () => {
  boundary.getCourseDetail.mockResolvedValue({ course: { ...course, joined: true, canJoin: false } });
  render(await CourseDetailPage({ params, searchParams }));

  expect(screen.getByRole("link", { name: "打开群聊" }).getAttribute("href")).toBe(`/courses/${id}`);
  expect(screen.queryByRole("button", { name: "加入课程" })).toBeNull();
});

it("失效或不可见的详情显示课程不可用并提供返回课表入口", async () => {
  boundary.getCourseDetail.mockResolvedValue(null);
  await expect(CourseDetailPage({ params, searchParams })).rejects.toThrow("NEXT_NOT_FOUND");
  render(<CourseDetailNotFound />);

  expect(screen.getByRole("heading", { name: "课程不可用" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "返回课表" }).getAttribute("href")).toBe("/dashboard");
});

it("未完成资料时先进入资料页再允许读取详情", async () => {
  boundary.getCurrentMember.mockResolvedValue({ ...member, onboardingComplete: false });
  await expect(CourseDetailPage({ params, searchParams })).rejects.toThrow("/onboarding/profile");
  expect(boundary.getCourseDetail).not.toHaveBeenCalled();
});
