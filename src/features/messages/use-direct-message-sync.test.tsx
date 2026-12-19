// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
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

import { ChatWorkspace } from "./components/chat-workspace";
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
    vi.useRealTimers();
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

  it("迟到消息复核失败后，即使实时连接仍在也能自动补回", async () => {
    vi.useFakeTimers();
    const fetchPage = vi.fn(async (url: string) => {
      const after = new URL(url, "https://example.test").searchParams.get("after");
      const messages = after === "10" ? [message("11"), message("12")] : [];
      return { ok: true, json: async () => ({ messages, hasMore: false }) };
    });
    vi.stubGlobal("fetch", fetchPage);
    const { result } = renderHook(() => useDirectMessageSync({
      conversationId: message("10").conversationId,
      initialMessages: [message("10"), message("12")],
      initialHasOlderMessages: false,
    }));
    await act(async () => { realtime.emit("SUBSCRIBED"); });
    fetchPage.mockRejectedValueOnce(new Error("连接中断"));
    const inserted = realtime.channel.on.mock.calls.at(-1)![2];
    await act(async () => { inserted({ new: { id: 11 } }); });
    expect(result.current.messages.map((row) => row.id)).toEqual(["10", "12"]);
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(result.current.messages.map((row) => row.id)).toEqual(["10", "11", "12"]);
    const calls = fetchPage.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(fetchPage).toHaveBeenCalledTimes(calls);
  });

  it("在途分页已含最小通知时仍补齐同批迟提交的消息，补齐前不提前标读", async () => {
    let finishFirst!: (page: Response) => void;
    let finishSecond!: (page: Response) => void;
    const fetchPage = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((done) => { finishFirst = done; }))
      .mockImplementationOnce(() => new Promise<Response>((done) => { finishSecond = done; }));
    vi.stubGlobal("fetch", fetchPage);
    const result = setup();
    const inserted = realtime.channel.on.mock.calls.at(-1)![2];
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = result.current.backfill();
      for (const id of [11, 13, 12]) inserted({ new: { id } });
      finishFirst(Response.json({ messages: [message("11"), message("13")], hasMore: false }));
    });
    expect(result.current.syncedThrough).toBe("10");
    const url = new URL(fetchPage.mock.calls[1][0], "https://example.test");
    const cursor = BigInt(url.searchParams.get("after") ?? "0");
    await act(async () => {
      const messages = [message("11"), message("12"), message("13")].filter(
        (row) => BigInt(row.id) > cursor,
      );
      finishSecond(Response.json({ messages, hasMore: false }));
      await pending;
    });
    expect(result.current.messages.map((row) => row.id)).toEqual(["10", "11", "12", "13"]);
    expect(result.current.syncedThrough).toBe("13");
  });

  const ownMessage = {
    ...message("12"),
    senderId: "alice",
    clientMessageId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  };

  function openChat(
    sendAction: React.ComponentProps<typeof ChatWorkspace>["sendAction"],
    initialMessages: DirectMessage[] = [message("10")],
  ) {
    vi.stubGlobal("crypto", { randomUUID: () => ownMessage.clientMessageId });
    const clearAction = vi.fn(async (_state: unknown, data: FormData) => ({
      status: "updated", message: "已更新", throughMessageId: String(data.get("throughMessageId")),
    }));
    const markReadAction = vi.fn(async () => "updated");
    render(<ChatWorkspace clearAction={clearAction} conversationId={ownMessage.conversationId}
      currentUserId="alice" initialHasOlderMessages={false} initialMessages={initialMessages}
      markReadAction={markReadAction} otherDisplayName="Bob" reportAction={vi.fn()}
      sendAction={sendAction} sendStatus="allowed" />);
    fireEvent.change(screen.getByRole("textbox", { name: "消息" }), { target: { value: ownMessage.body } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    return { clearAction, markReadAction };
  }

  it.each([{ initial: [] }, { initial: [message("10")] }])(
    "回执领先时先补拉，补齐前不允许清除可见历史（初始 $initial.length 条）",
    async ({ initial }) => {
      let finish!: (page: Response) => void;
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((done) => { finish = done; })));
      const { clearAction, markReadAction } = openChat(async () => ({
        status: "sent", message: "已发送", savedMessage: ownMessage,
      }), initial);
      await screen.findByText(ownMessage.body);
      const clear = () => screen.getByRole("button", { name: "清除我的历史" }) as HTMLButtonElement;
      expect(clear().disabled).toBe(true);
      expect(markReadAction).not.toHaveBeenCalledWith(ownMessage.conversationId, "12");
      expect(clearAction).not.toHaveBeenCalled();
      await act(async () => {
        finish(Response.json({ messages: [message("11"), ownMessage], hasMore: false }));
      });
      expect(screen.getByText("message-11")).toBeTruthy();
      expect(clear().disabled).toBe(false);
      await act(async () => { fireEvent.click(clear()); });
      expect(clearAction.mock.calls[0][1].get("throughMessageId")).toBe("12");
      expect(screen.queryByText(ownMessage.body)).toBeNull();
    },
  );

  it("回执丢失后补拉确认本人消息，清除不会再显示失败正文或重试入口", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ messages: [ownMessage], hasMore: false })));
    openChat(async () => { throw new Error("发送响应丢失"); });
    await screen.findByRole("button", { name: "重试" });
    await act(async () => { realtime.emit("SUBSCRIBED"); });
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
    expect(screen.getAllByText(ownMessage.body)).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "清除我的历史" })); });
    expect(screen.queryByText(ownMessage.body)).toBeNull();
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
  });

  it("仅本人消息能确认发送，清除后迟到的失败响应和超时都不能恢复旧正文", async () => {
    vi.useFakeTimers();
    const other = { ...message("11"), clientMessageId: ownMessage.clientMessageId };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ messages: [other], hasMore: false }))
      .mockResolvedValueOnce(Response.json({ messages: [ownMessage], hasMore: false })));
    let reject!: (reason: Error) => void;
    openChat(() => new Promise((_resolve, fail) => { reject = fail; }));
    await act(async () => { realtime.emit("SUBSCRIBED"); });
    expect(screen.getByRole("button", { name: "发送中…" })).toBeTruthy();
    expect(screen.getByText(ownMessage.body)).toBeTruthy();
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(screen.getByRole("button", { name: "发送" })).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "清除我的历史" })); });
    await act(async () => vi.advanceTimersByTimeAsync(16_000));
    expect(screen.queryByText(ownMessage.body)).toBeNull();
    await act(async () => { reject(new Error("迟到的失败响应")); });
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
    expect(screen.queryByText(ownMessage.body)).toBeNull();
  });

  it("向前复核跨页失败时保持原历史边界，重试能接回中间的完整分页", async () => {
    const range = (start: number, count: number) =>
      Array.from({ length: count }, (_, index) => message(String(start + index)));
    let failed = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const after = Number(new URL(url, "https://example.test").searchParams.get("after"));
      if (after === 199 && !failed) {
        failed = true;
        return new Response(null, { status: 503 });
      }
      const messages = range(after + 1, Math.min(100, 350 - after));
      return Response.json({ messages, hasMore: messages.length === 100 });
    }));
    const { result } = renderHook(() => useDirectMessageSync({
      conversationId: message("350").conversationId,
      initialMessages: range(301, 50),
      initialHasOlderMessages: true,
    }));
    const inserted = realtime.channel.on.mock.calls.at(-1)![2];
    await act(async () => { inserted({ new: { id: 100 } }); });
    expect(failed).toBe(true);
    expect(result.current.messages[0].id).toBe("301");
    await act(async () => { await result.current.backfill(); });
    expect(result.current.messages).toEqual(range(100, 251));
    expect(result.current.syncedThrough).toBe("350");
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
