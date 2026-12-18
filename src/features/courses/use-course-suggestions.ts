"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { requestCourseSuggestions, type CourseSuggestionResponse } from "./course-suggestion-request";

export function useCourseSuggestions(value: string, schoolId: string, term: string | null = null) {
  const router = useRouter();
  const generation = useRef(0);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<CourseSuggestionResponse | "failed" | null>(null);
  const query = value.trim();
  const request = open && query.length && Array.from(query).length <= 120 ? value : "";

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const attempt = generation.current;
    const timer = window.setTimeout(async () => {
      try {
        const next = await requestCourseSuggestions(request, controller.signal, term);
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
  }, [request, router, schoolId, term]);

  function resetSuggestions(show: boolean) {
    generation.current++;
    setOpen(show);
    setResult(null);
  }

  return { open, request, result, resetSuggestions };
}
