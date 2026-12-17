// @vitest-environment jsdom

import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DirectMessage } from "./direct-message-service";

const realtime = vi.hoisted(() => {
  let statusHandler: ((status: string) => void) | undefined;
  const channel = {
    on: vi.fn(),
    subscribe: vi.fn((handler: (status: string) => void) => {
      statusHandler = handler;
      return channel;
    }),
  };
  channel.on.mockReturnValue(channel);
  return {
    channel,
    client: { channel: vi.fn(() => channel), removeChannel: vi.fn() },
    emit(status: string) {
      statusHandler?.(status);
    },
  };
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => realtime.client,
}));

import { useDirectMessageSync } from "./use-direct-message-sync";

const message = (id: string): DirectMessage => ({
  id,
  conversationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  senderId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  senderDisplayName: "Bob",
  body: `message-${id}`,
  createdAt: "2026-09-11T00:00:00Z",
});

function Harness() {
  const sync = useDirectMessageSync({
    conversationId: message("1").conversationId,
    initialMessages: [message("1")],
    initialHasOlderMessages: false,
  });
  return <div>{sync.connected ? "online" : "offline"}:{sync.messages.map((item) => item.id).join(",")}</div>;
}

describe("direct message sync hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ messages: [message("2")], hasMore: false }),
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("backfills on Realtime subscribe and merges by bigint message id", async () => {
    render(<Harness />);

    act(() => realtime.emit("SUBSCRIBED"));

    await waitFor(() => expect(screen.getByText("online:1,2")).toBeTruthy());
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("?after=1"),
      { cache: "no-store" },
    );
  });

  it("polls while disconnected and visible, then stops after reconnect", async () => {
    vi.useFakeTimers();
    render(<Harness />);
    act(() => realtime.emit("CHANNEL_ERROR"));

    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(fetch).toHaveBeenCalled();
    const callsBeforeReconnect = vi.mocked(fetch).mock.calls.length;

    act(() => realtime.emit("SUBSCRIBED"));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(vi.mocked(fetch).mock.calls.length).toBe(callsBeforeReconnect + 1);
  });
});

describe("聊天消息在不同到达顺序下保持一致", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function setup() {
    return renderHook(() => useDirectMessageSync({
      conversationId: message("10").conversationId,
      initialMessages: [message("10")],
      initialHasOlderMessages: true,
    })).result;
  }

  it("补拉仍包含回执之前尚未收到的消息", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const cursor = new URL(url, "https://example.test").searchParams.get("after");
      const messages = [message("11"), message("12")].filter(
        (row) => BigInt(row.id) > BigInt(cursor ?? "0"),
      );
      return { ok: true, json: async () => ({ messages, hasMore: false }) };
    }));
    const result = setup();
    act(() => result.current.mergeIncoming([message("12")]));
    expect(result.current.syncedThrough).toBe("10");
    await act(async () => { await result.current.backfill(); });
    expect(result.current.messages.map((row) => row.id)).toEqual(["10", "11", "12"]);
    expect(result.current.syncedThrough).toBe("12");
  });

  it("较小 ID 迟提交时从接口复核，不直接显示实时事件里的正文", async () => {
    const fetchPage = vi.fn(async (url: string) => {
      const cursor = new URL(url, "https://example.test").searchParams.get("after");
      const messages = cursor === "10" ? [message("11"), message("12")] : [];
      return { ok: true, json: async () => ({ messages, hasMore: false }) };
    });
    vi.stubGlobal("fetch", fetchPage);
    const { result } = renderHook(() => useDirectMessageSync({
      conversationId: message("10").conversationId,
      initialMessages: [message("10"), message("12")],
      initialHasOlderMessages: false,
    }));
    const inserted = realtime.channel.on.mock.calls.at(-1)![2];
    await act(async () => { inserted({ new: { id: 11, body: "未确认" } }); });
    expect(result.current.messages).toEqual([message("10"), message("11"), message("12")]);
    expect(result.current.syncedThrough).toBe("12");
  });

  it("补拉时区分登录失效和临时故障，恢复后清除提示", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ messages: [], hasMore: false }) }));
    const result = setup();
    await act(async () => { await result.current.backfill(); });
    expect(result.current.sessionExpired).toBe(true);
    await act(async () => { await result.current.backfill(); });
    expect(result.current.sessionExpired).toBe(false);
  });

  it("清除成功后不再显示迟到的历史页", async () => {
    let settle!: (value: unknown) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { settle = resolve; })));
    const result = setup();
    let pending!: Promise<void>;
    act(() => { pending = result.current.loadOlder(); });
    act(() => result.current.clearThrough("10"));
    await act(async () => {
      settle({
        ok: true,
        json: async () => ({ messages: [message("9")], hasMore: true }),
      });
      await pending;
    });
    act(() => result.current.mergeIncoming([message("10")]));
    expect(result.current.messages).toEqual([]);
    expect(result.current.syncedThrough).toBeUndefined();
    expect(result.current.hasOlderMessages).toBe(false);
  });
});
