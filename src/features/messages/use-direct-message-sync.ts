"use client";

import { mergeMessages } from "@/lib/message-sync";
import { useMessageSync } from "@/lib/use-message-sync";

import type { DirectMessage } from "./direct-message-service";

export function useDirectMessageSync({
  conversationId,
  initialMessages,
  initialHasOlderMessages,
  onMessages,
}: {
  conversationId: string;
  initialMessages: DirectMessage[];
  initialHasOlderMessages: boolean;
  onMessages?(messages: DirectMessage[]): void;
}) {
  return useMessageSync({
    apiPath: `/api/messages/${encodeURIComponent(conversationId)}`,
    channelName: `direct:${conversationId}`,
    conversationId,
    defaultAfter: null,
    initialHasOlderMessages,
    initialMessages,
    merge: mergeMessages,
    onMessages,
  });
}
