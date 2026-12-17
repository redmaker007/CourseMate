"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { courseDetailPath } from "../course-identifiers";
import { requestCourseSuggestions, type CourseSuggestionResponse } from "../course-suggestion-request";

type Suggestion = CourseSuggestionResponse["suggestions"][number];

export function CourseSearchForm({ initialQuery, schoolId }: { initialQuery: string; schoolId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const moveCaret = useRef(false);
  const generation = useRef(0);
  const listId = useId();
  const [value, setValue] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [result, setResult] = useState<CourseSuggestionResponse | "failed" | null>(null);
  const query = value.trim();
  const request = open && query.length && Array.from(query).length <= 120 ? value : "";
  const options = result && result !== "failed" ? result.suggestions : [];
  const hasOptions = Boolean(request && options.length);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const attempt = generation.current;
    const timer = window.setTimeout(async () => {
      try {
        const next = await requestCourseSuggestions(request, controller.signal);
        if (controller.signal.aborted || generation.current !== attempt) return;
        if (next.schoolId !== schoolId) {
          setOpen(false);
          router.refresh();
          return;
        }
        setResult(next);
      } catch {
        if (!controller.signal.aborted && generation.current === attempt) setResult("failed");
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request, router, schoolId]);

  useLayoutEffect(() => {
    if (!moveCaret.current) return;
    moveCaret.current = false;
    input.current?.setSelectionRange(value.length, value.length);
  }, [value]);

  function close() {
    generation.current++;
    setOpen(false);
    setSelectedIndex(-1);
    setResult(null);
  }

  function choose(option: Suggestion) {
    if ("id" in option) {
      close();
      router.push(courseDetailPath(option.id));
      return;
    }
    const filled = option.code + " ";
    input.current?.focus();
    if (filled === value) {
      input.current?.setSelectionRange(filled.length, filled.length);
    } else {
      moveCaret.current = true;
      setValue(filled);
    }
    close();
  }

  function handleKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close();
      return;
    }
    if (hasOptions && event.key === "Enter" && options[selectedIndex]) {
      event.preventDefault();
      choose(options[selectedIndex]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!hasOptions) {
      if (!open && query) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }
    event.preventDefault();
    const nextIndex = event.key === "ArrowDown"
      ? (selectedIndex + 1) % options.length
      : (selectedIndex < 1 ? options.length - 1 : selectedIndex - 1);
    setSelectedIndex(nextIndex);
    document.getElementById(listId + "-" + nextIndex)?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <form className="relative flex gap-2" method="get" onSubmit={close}>
      <label className="sr-only" htmlFor="course-query">课程代码或名称</label>
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
          size={14}
          strokeWidth={1.75}
        />
        <input
          aria-activedescendant={hasOptions && selectedIndex >= 0 ? listId + "-" + selectedIndex : undefined}
          aria-autocomplete="list"
          aria-controls={hasOptions ? listId : undefined}
          aria-expanded={hasOptions}
          autoComplete="off"
          className="h-9 w-full rounded-lg border border-line bg-card pl-8 pr-3 text-sm text-ink outline-none placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/30"
          id="course-query"
          name="q"
          onBlur={close}
          onChange={(event) => {
            generation.current++;
            setValue(event.target.value);
            setSelectedIndex(-1);
            setResult(null);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeys}
          placeholder="课号、缩写或名称，例如 CS 540、stats"
          ref={input}
          role="combobox"
          type="search"
          value={value}
        />
      </div>
      <button
        className="h-9 shrink-0 rounded-lg bg-brand px-3 text-sm font-medium text-white transition hover:bg-brand-hover"
        type="submit"
      >
        搜索
      </button>
      {request ? (
        <div className="absolute inset-x-0 top-full z-20 mt-2 rounded-lg border border-line bg-card shadow-lg">
          {hasOptions ? (
            <ul aria-label={result && result !== "failed" && result.stage === "course" ? "课程候选" : "学科候选"}
              className="max-h-64 overflow-y-auto overscroll-contain p-1" id={listId} role="listbox">
              {options.map((option, index) => (
                <li
                  aria-selected={index === selectedIndex}
                  className="cursor-pointer rounded-md px-3 py-2.5 text-sm text-ink hover:bg-panel aria-selected:bg-panel aria-selected:outline aria-selected:-outline-offset-1 aria-selected:outline-brand"
                  id={listId + "-" + index}
                  key={"id" in option ? option.id : option.code}
                  onClick={() => choose(option)}
                  onMouseDown={(event) => event.preventDefault()}
                  role="option"
                >
                  <span className="font-semibold">{option.code}</span>
                  {"title" in option ? <span className="block break-words">{option.title}</span> : null}
                  {option.matchKind === "code_suggestion"
                    ? <span className="text-xs text-muted">课号建议</span>
                    : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2.5 text-sm text-muted" role="status">
              {result === "failed" ? "暂时无法加载建议，仍可提交搜索。" : result ? "没有候选。" : "正在加载建议…"}
            </p>
          )}
        </div>
      ) : null}
    </form>
  );
}
