"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { pollingDelayMs } from "@/lib/message-sync";
import { createClient } from "@/lib/supabase/client";

type MessageId = string | number;

export function useMessageSync<T extends { id: MessageId }>({
  apiPath,
  channelName,
  conversationId,
  defaultAfter,
  initialHasOlderMessages,
  initialMessages,
  merge,
  onMessages,
}: {
  apiPath: string;
  channelName: string;
  conversationId: string;
  defaultAfter: MessageId | null;
  initialHasOlderMessages: boolean;
  initialMessages: T[];
  onMessages?(messages: T[]): void;
  merge(current: readonly T[], incoming: readonly T[]): T[];
}) {
  const [messages, setMessages] = useState(initialMessages);
  const messagesRef = useRef(initialMessages);
  // 发送回执可以抢先显示，但只有服务端连续分页能推进补拉和已读位置。
  const afterRef = useRef<MessageId | null>(initialMessages.at(-1)?.id ?? defaultAfter);
  const [syncedThrough, setSyncedThrough] = useState<T["id"] | undefined>(
    initialMessages.at(-1)?.id,
  );
  const clearedRef = useRef<string | null>(null);
  const syncingRef = useRef<Promise<boolean> | null>(null);
  const resyncRequestedRef = useRef(false);
  const pendingInserts = useRef(new Set<bigint>());
  const [sessionExpired, setSessionExpired] = useState(false);
  const [needsRetry, setNeedsRetry] = useState(false);
  const [connected, setConnected] = useState(false);
  const [visible, setVisible] = useState(
    () =>
      typeof document !== "undefined" &&
      document.visibilityState === "visible",
  );
  const [hasOlderMessages, setHasOlderMessages] = useState(
    initialHasOlderMessages,
  );
  const [loadingOlder, setLoadingOlder] = useState(false);

  const clearThrough = useCallback((id: string) => {
    const boundary = BigInt(id);
    if (clearedRef.current !== null && boundary <= BigInt(clearedRef.current)) return;
    clearedRef.current = id;
    if (afterRef.current === null || boundary >= BigInt(afterRef.current)) {
      afterRef.current = id;
      setSyncedThrough(undefined);
    }
    messagesRef.current = messagesRef.current.filter((row) => BigInt(row.id) > boundary);
    setMessages(messagesRef.current);
    setHasOlderMessages(false);
  }, []);

  const mergeIncoming = useCallback(
    (incoming: T[]) => {
      // 历史页、增量页和发送回执都可能晚于清除请求返回。
      const cleared = clearedRef.current;
      const visibleRows = cleared === null
        ? incoming
        : incoming.filter((row) => BigInt(row.id) > BigInt(cleared));
      if (!visibleRows.length) return;
      onMessages?.(visibleRows);
      const next = merge(messagesRef.current, visibleRows);
      messagesRef.current = next;
      setMessages(next);
    },
    [merge, onMessages],
  );

  const pageUrl = useCallback(
    (direction: "after" | "before", cursor: MessageId | null) =>
      cursor === null
        ? apiPath
        : `${apiPath}?${direction}=${encodeURIComponent(String(cursor))}`,
    [apiPath],
  );

  const backfill = useCallback(() => {
    if (syncingRef.current) {
      resyncRequestedRef.current = true;
      return syncingRef.current;
    }

    const request = (async () => {
      let succeeded = false;
      try {
        let newest: T["id"] | undefined;
        do {
          resyncRequestedRef.current = false;
          // 仅在整批分页成功后消费这批通知。请求期间新到的 ID 留给下一轮。
          const batch = Array.from(pendingInserts.current);
          let cursor: MessageId | null = newest ?? afterRef.current;
          if (batch.length && cursor !== null) {
            const known = new Set(messagesRef.current.map((row) => BigInt(row.id)));
            for (const id of batch) {
              if (cursor === null || id > BigInt(cursor) || known.has(id)) continue;
              if (clearedRef.current !== null && id <= BigInt(clearedRef.current)) continue;
              cursor = id === BigInt(1) ? defaultAfter : String(id - BigInt(1));
            }
          }
          // 回退复核可能跨越多页。整段接上后再展示，避免失败时把历史入口移到缺口之前。
          const received: T[] = [];
          let hasMore = true;
          while (hasMore) {
            const response = await fetch(pageUrl("after", cursor), {
              cache: "no-store",
            });
            if (!response.ok) {
              if (response.status === 401) setSessionExpired(true);
              return false;
            }
            setSessionExpired(false);
            const payload = (await response.json()) as {
              messages: T[];
              hasMore: boolean;
            };
            const latest = payload.messages.at(-1)?.id;
            if (latest === undefined) {
              if (payload.hasMore) return false;
              break;
            }
            if (cursor !== null && BigInt(latest) <= BigInt(cursor)) return false;
            received.push(...payload.messages);
            cursor = latest;
            if (newest === undefined || BigInt(latest) > BigInt(newest)) newest = latest;
            hasMore = payload.hasMore;
          }
          mergeIncoming(received);
          for (const id of batch) pendingInserts.current.delete(id);
        } while (resyncRequestedRef.current);
        // 同步中的通知全部核对完成后，才允许已读位置前进。清除期间不能倒退。
        if (newest !== undefined &&
            (afterRef.current === null || BigInt(newest) > BigInt(afterRef.current))) {
          afterRef.current = newest;
          setSyncedThrough(newest);
        }
        succeeded = true;
        return true;
      } catch {
        return false;
      } finally {
        setNeedsRetry(!succeeded);
        syncingRef.current = null;
      }
    })();
    syncingRef.current = request;
    return request;
  }, [defaultAfter, mergeIncoming, pageUrl]);

  const loadOlder = useCallback(async () => {
    const before = messagesRef.current[0]?.id;
    if (before === undefined) return;
    const clearedAtStart = clearedRef.current;
    setLoadingOlder(true);
    try {
      const response = await fetch(pageUrl("before", before), {
        cache: "no-store",
      });
      if (!response.ok) {
        if (response.status === 401) setSessionExpired(true);
        return;
      }
      setSessionExpired(false);
      const payload = (await response.json()) as {
        messages: T[];
        hasMore: boolean;
      };
      mergeIncoming(payload.messages);
      if (clearedAtStart === clearedRef.current) setHasOlderMessages(payload.hasMore);
    } catch {
      // 网络失败时保留历史入口，允许重试。
    } finally {
      setLoadingOlder(false);
    }
  }, [mergeIncoming, pageUrl]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const id = payload?.new?.id;
          if ((typeof id === "string" && /^[1-9]\d{0,18}$/.test(id)) ||
              (Number.isSafeInteger(id) && id > 0)) {
            pendingInserts.current.add(BigInt(id));
          }
          void backfill();
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setConnected(true);
          void backfill();
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setConnected(false);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [backfill, channelName, conversationId]);

  useEffect(() => {
    const syncWhenVisible = () => {
      const isVisible = document.visibilityState === "visible";
      setVisible(isVisible);
      if (isVisible) void backfill();
    };
    const syncWhenOnline = () => void backfill();
    window.addEventListener("focus", syncWhenVisible);
    window.addEventListener("online", syncWhenOnline);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      window.removeEventListener("focus", syncWhenVisible);
      window.removeEventListener("online", syncWhenOnline);
      document.removeEventListener("visibilitychange", syncWhenVisible);
    };
  }, [backfill]);

  const shouldPoll = visible && (!connected || needsRetry);
  useEffect(() => {
    if (!shouldPoll) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (failures: number) => {
      timer = setTimeout(async () => {
        const succeeded = await backfill();
        if (!cancelled) schedule(succeeded ? 0 : failures + 1);
      }, pollingDelayMs(failures));
    };
    schedule(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [backfill, shouldPoll]);

  return {
    backfill,
    connected,
    clearThrough,
    hasOlderMessages,
    loadOlder,
    loadingOlder,
    mergeIncoming,
    messages,
    sessionExpired,
    syncedThrough,
  };
}
