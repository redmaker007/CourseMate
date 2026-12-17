// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CourseSearch } from "./course-search";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), refresh: vi.fn() } }));
const { push, refresh } = router;
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  push.mockReset();
  refresh.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([false, true])("点选搜索结果打开课程详情，已加入=%s", (joined) => {
  const id = "13000000-0000-4000-8000-000000000001";
  render(<CourseSearch schoolId="uw-madison" query="cs537" results={[{
    id, schoolId: "uw-madison", code: "COMP SCI 537", title: "Introduction to Operating Systems",
    term: "2026-fall", joined, matchKind: "exact_code", memberCount: 2,
  }]} />);

  expect(screen.getByRole("link", { name: /COMP SCI 537.*Introduction to Operating Systems/ }).getAttribute("href"))
    .toBe(`/courses/${id}/details`);
  expect(screen.queryByRole("button", { name: "加入课程" })).toBeNull();
});

it("提交后的长课名允许完整换行", () => {
  const title = "Introduction to the Theory and Design of Programming Languages";
  render(<CourseSearch schoolId="uw-madison" query="cs538" results={[{
    id: "course-538", schoolId: "uw-madison", code: "COMP SCI 538", title,
    term: "2026-fall", joined: false, matchKind: "exact_code", memberCount: 0,
  }]} />);
  expect(screen.getByText(title).className).not.toMatch(/line-clamp|truncate/);
});

const subjectResponse = (code = "COMP SCI", schoolId = "uw-madison") => Response.json({
  status: "ok", schoolId, currentTerm: "2026-fall", stage: "subject",
  suggestions: [{ code, matchKind: "subject_prefix" }],
});
const courseResponse = () => Response.json({
  status: "ok", schoolId: "uw-madison", currentTerm: "2026-fall", stage: "course",
  suggestions: [
    { id: "course-537", code: "COMP SCI 537", title: "Introduction to Operating Systems", matchKind: "code_prefix" },
    { id: "course-538", code: "COMP SCI 538", title: "Algorithms", matchKind: "code_suggestion" },
  ],
});
const waitForSuggestions = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
};

it("鼠标点学科后原框继续输入，键盘点课程直达详情", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValueOnce(subjectResponse()).mockResolvedValueOnce(courseResponse());
  vi.stubGlobal("fetch", fetch);
  render(<CourseSearch schoolId="uw-madison" query="" results={[]} />);

  const input = screen.getByRole<HTMLInputElement>("combobox");
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "CO" } });
  expect(screen.getByRole("status").textContent).toContain("加载");
  await waitForSuggestions();
  const subject = screen.getByRole("option", { name: "COMP SCI" });
  expect(fireEvent.mouseDown(subject)).toBe(false);
  fireEvent.click(subject);
  expect(screen.getByRole("combobox")).toBe(input);
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("COMP SCI ");
  expect(input.selectionStart).toBe(9);
  expect(input.getAttribute("aria-expanded")).toBe("false");
  expect(push).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "COMP SCI 53" } });
  await waitForSuggestions();
  expect(screen.getByRole("option", { name: /COMP SCI 537.*Introduction to Operating Systems/ })).toBeTruthy();
  expect(screen.getByRole("option", { name: /COMP SCI 538.*Algorithms.*课号建议/ })).toBeTruthy();
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0].id);
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(push).toHaveBeenCalledWith("/courses/course-537/details");
});

it("键盘补全学科和鼠标点课也能连续操作", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(subjectResponse()).mockResolvedValueOnce(courseResponse()));
  render(<CourseSearch schoolId="uw-madison" query="" results={[]} />);
  const input = screen.getByRole<HTMLInputElement>("combobox");
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "CO" } });
  await waitForSuggestions();
  fireEvent.keyDown(input, { key: "ArrowUp" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input.value).toBe("COMP SCI ");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "COMP SCI 53" } });
  await waitForSuggestions();
  fireEvent.click(screen.getByRole("option", { name: /COMP SCI 538/ }));
  expect(push).toHaveBeenCalledWith("/courses/course-538/details");
});

it("清除旧输入和旧学校响应，关闭候选后回车保留普通提交", async () => {
  vi.useFakeTimers();
  const oldInput = Promise.withResolvers<Response>();
  const oldSchool = Promise.withResolvers<Response>();
  const fetch = vi.fn()
    .mockReturnValueOnce(oldInput.promise).mockResolvedValueOnce(subjectResponse())
    .mockReturnValueOnce(oldSchool.promise).mockResolvedValueOnce(subjectResponse("EECS", "umich"));
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(<CourseSearch schoolId="uw-madison" query="" results={[]} />);
  let input = screen.getByRole<HTMLInputElement>("combobox");
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "C" } });
  await waitForSuggestions();
  fireEvent.change(input, { target: { value: "CO" } });
  await waitForSuggestions();
  await act(async () => oldInput.resolve(subjectResponse("CHEM")));
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(screen.queryByRole("option", { name: "CHEM" })).toBeNull();

  fireEvent.change(input, { target: { value: "CS" } });
  await waitForSuggestions();
  rerender(<CourseSearch schoolId="umich" query="" results={[]} />);
  input = screen.getByRole<HTMLInputElement>("combobox");
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "CS" } });
  await waitForSuggestions();
  await act(async () => oldSchool.resolve(subjectResponse()));
  expect(fetch.mock.calls[2][1].signal.aborted).toBe(true);
  expect(screen.queryByRole("option", { name: "COMP SCI" })).toBeNull();
  expect(screen.getByRole("option", { name: "EECS" })).toBeTruthy();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
  expect(input.form?.method).toBe("get");
  expect(input.form ? new FormData(input.form).get("q") : null).toBe("CS");
});

it("空结果和失败保留文字，下次输入重新获取建议", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ status: "ok", stage: "course", schoolId: "uw-madison", currentTerm: "2026-fall", suggestions: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(subjectResponse()));
  render(<CourseSearch schoolId="uw-madison" query="" results={[]} />);
  const input = screen.getByRole<HTMLInputElement>("combobox");
  fireEvent.change(input, { target: { value: "cs0099" } });
  await waitForSuggestions();
  expect(screen.getByRole("status").textContent).toContain("没有候选");
  expect(input.value).toBe("cs0099");
  fireEvent.change(input, { target: { value: "C" } });
  await waitForSuggestions();
  expect(screen.getByRole("status").textContent).toContain("暂时无法加载");
  expect(input.value).toBe("C");
  fireEvent.change(input, { target: { value: "CO" } });
  await waitForSuggestions();
  expect(screen.getByRole("option", { name: "COMP SCI" })).toBeTruthy();
});

it("建议响应的学校改变时刷新页面会话，并避免跟随登录重定向", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValue(subjectResponse("EECS", "umich"));
  vi.stubGlobal("fetch", fetch);
  render(<CourseSearch schoolId="uw-madison" query="" results={[]} />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "CS" } });
  await waitForSuggestions();
  expect(fetch).toHaveBeenCalledWith("/api/courses/suggestions?q=CS", expect.objectContaining({ redirect: "error" }));
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("option", { name: "EECS" })).toBeNull();
});
