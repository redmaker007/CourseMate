"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SEND_TIMEOUT_MS = 15_000;

type SendState<T> = {
  status: string;
  message: string;
  clientMessageId?: string;
  attemptedBody?: string;
  savedMessage?: T;
};

type SendAction<S> = (previousState: S, formData: FormData) => Promise<S>;

export type MessageSendAttempt = {
  clientMessageId: string;
  body: string;
  status: "sending" | "failed";
  retryable?: boolean;
};

export function useMessageSend<T, S extends SendState<T>>({
  action,
  currentUserId,
  fixedFields,
  initialState,
  onSaved,
  onStart,
}: {
  action: SendAction<S>;
  currentUserId: string;
  fixedFields: Record<string, string>;
  initialState: S;
  onSaved(message: T): void;
  onStart(): void;
}) {
  const [attempts, setAttempts] = useState<MessageSendAttempt[]>([]);
  const [state, setState] = useState(initialState);
  const pending = attempts.some((attempt) => attempt.status === "sending");
  const requestVersions = useRef(new Map<string, number>());
  const timeoutHandles = useRef(new Set<ReturnType<typeof setTimeout>>());

  // 补拉也能确认发送。只认本人消息，撤销对应请求版本，让超时和迟到的失败回调失效。
  const confirmMessages = useCallback((
    messages: readonly { senderId: string | null; clientMessageId?: string | null }[],
  ) => {
    if (!requestVersions.current.size) return;
    const confirmed = new Set<string>();
    for (const row of messages) {
      if (row.senderId === currentUserId && row.clientMessageId &&
          requestVersions.current.delete(row.clientMessageId)) {
        confirmed.add(row.clientMessageId);
      }
    }
    if (!confirmed.size) return;
    setAttempts((current) => current.filter((attempt) => !confirmed.has(attempt.clientMessageId)));
    setState((current) => current.clientMessageId && confirmed.has(current.clientMessageId)
      ? initialState : current);
  }, [currentUserId, initialState]);

  useEffect(() => () => {
    for (const timeoutHandle of timeoutHandles.current) {
      clearTimeout(timeoutHandle);
    }
  }, []);

  const send = useCallback((formData: FormData, isRetry: boolean) => {
    const clientMessageId = String(
      formData.get("clientMessageId") || crypto.randomUUID(),
    );
    const body = String(formData.get("body") ?? "");
    formData.set("clientMessageId", clientMessageId);
    const requestVersion = (requestVersions.current.get(clientMessageId) ?? 0) + 1;
    requestVersions.current.set(clientMessageId, requestVersion);
    setAttempts((current) => [
      ...current.filter((attempt) => attempt.clientMessageId !== clientMessageId),
      { clientMessageId, body, status: "sending" },
    ]);
    if (!isRetry) onStart();
    const timeoutHandle = setTimeout(() => {
      timeoutHandles.current.delete(timeoutHandle);
      if (requestVersions.current.get(clientMessageId) !== requestVersion) return;
      setAttempts((current) => current.map((attempt) =>
        attempt.clientMessageId === clientMessageId
          ? { ...attempt, status: "failed", retryable: true }
          : attempt,
      ));
    }, SEND_TIMEOUT_MS);
    timeoutHandles.current.add(timeoutHandle);
    const clearWatchdog = () => {
      clearTimeout(timeoutHandle);
      timeoutHandles.current.delete(timeoutHandle);
    };
    void action(state, formData)
      .then((result) => {
        clearWatchdog();
        const currentVersion = requestVersions.current.get(clientMessageId);
        if (currentVersion === undefined) return;
        if (result.status === "sent" && result.savedMessage) {
          requestVersions.current.delete(clientMessageId);
          setState(result);
          onSaved(result.savedMessage);
          setAttempts((current) => current.filter(
            (attempt) => attempt.clientMessageId !== clientMessageId,
          ));
          return;
        }
        if (currentVersion !== requestVersion) return;
        setState(result);
        setAttempts((current) => current.map((attempt) =>
          attempt.clientMessageId === clientMessageId
            ? {
                ...attempt,
                status: "failed",
                retryable: ["temporarily_unavailable", "unavailable"].includes(
                  result.status,
                ),
              }
            : attempt,
        ));
      })
      .catch(() => {
        clearWatchdog();
        if (requestVersions.current.get(clientMessageId) !== requestVersion) return;
        setAttempts((current) => current.map((attempt) =>
          attempt.clientMessageId === clientMessageId
            ? {
                ...attempt,
                status: "failed",
                retryable: true,
              }
            : attempt,
        ));
      });
  }, [action, onSaved, onStart, state]);

  const formAction = useCallback((formData: FormData) => send(formData, false), [send]);

  const retry = useCallback((clientMessageId: string) => {
    const attempt = attempts.find(
      (candidate) => candidate.clientMessageId === clientMessageId,
    );
    if (
      !attempt ||
      !attempt.retryable ||
      pending
    ) return;
    const formData = new FormData();
    for (const [name, value] of Object.entries(fixedFields)) {
      formData.set(name, value);
    }
    formData.set("clientMessageId", attempt.clientMessageId);
    formData.set("body", attempt.body);
    send(formData, true);
  }, [attempts, fixedFields, send, pending]);

  return { attempts, confirmMessages, formAction, pending, retry, state };
}
