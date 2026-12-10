// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CourseInfoPanel } from "./course-info-panel";

describe("CourseInfoPanel", () => {
  afterEach(() => cleanup());

  it("目录没有这门课时不渲染任何内容", () => {
    const { container } = render(<CourseInfoPanel info={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("显示学分、开课学期、先修，简介放在可展开区域", () => {
    render(<CourseInfoPanel info={{ credits: "3", typicallyOffered: "Fall, Spring", requisites: "CS 300", description: "Intermediate programming." }} />);
    expect(screen.getByRole("region", { name: "课程简介" })).toBeTruthy();
    expect(screen.getByText("3 学分 · 通常开课：Fall, Spring")).toBeTruthy();
    expect(screen.getByText("先修：CS 300")).toBeTruthy();
    expect(screen.getByText("查看简介").closest("details")).toBeTruthy();
    expect(screen.getByText("Intermediate programming.")).toBeTruthy();
  });

  it("只有部分字段时省略缺失项", () => {
    render(<CourseInfoPanel info={{ credits: null, typicallyOffered: null, requisites: null, description: "Only a description." }} />);
    expect(screen.queryByText(/学分/)).toBeNull();
    expect(screen.queryByText(/先修/)).toBeNull();
    expect(screen.getByText("Only a description.")).toBeTruthy();
  });
});
