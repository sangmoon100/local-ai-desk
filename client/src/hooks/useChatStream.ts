import { useCallback, useEffect, useRef, useState } from "react";
import { chatApi } from "../lib/api";
import { createChatSession, nowIso, titleFromMessage } from "../lib/chatSession";
import type {
  ChatMessage,
  ChatOptions,
  ChatSession,
  ProviderId,
} from "../types/chat";

interface UseChatStreamOptions {
  activeSession: ChatSession | null;
  activeProvider: ProviderId;
  activeModelKey: string | null;
  chatOptions: ChatOptions;
  onSessionUpdate: (session: ChatSession) => void;
  onSessionActivate: (sessionId: string) => void;
  onError: (message: string | null) => void;
}

/** 사용자의 중단 요청은 오류 알림이 아니라 정상 종료로 처리한다. */
function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** 채팅 스트림 수명주기와 추론·성능 통계 누적을 관리한다. */
export function useChatStream({
  activeSession,
  activeProvider,
  activeModelKey,
  chatOptions,
  onSessionUpdate,
  onSessionActivate,
  onError,
}: UseChatStreamOptions) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    // 훅이 사라질 때 진행 중인 서버 요청도 즉시 중단한다.
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const send = useCallback(
    async (promptText: string): Promise<void> => {
      const prompt = promptText.trim();
      if (!prompt || isStreaming) return;

      onError(null);
      const session = activeSession ?? createChatSession();
      if (!activeSession) {
        onSessionUpdate(session);
        onSessionActivate(session.id);
      }

      const userMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: prompt,
        createdAt: nowIso(),
      };
      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "",
        createdAt: nowIso(),
      };
      const messages = [...session.messages, userMessage];
      const initialSession: ChatSession = {
        ...session,
        title: session.messages.length === 0 ? titleFromMessage(prompt) : session.title,
        messages: [...messages, assistantMessage],
        updatedAt: nowIso(),
      };

      onSessionUpdate(initialSession);
      setIsStreaming(true);
      // stop과 언마운트가 같은 컨트롤러를 사용해 업스트림 요청을 취소한다.
      const controller = new AbortController();
      abortRef.current = controller;
      let responseText = "";
      let reasoningText = "";
      let thinkingStart: number | null = null;
      let thinkingDuration: number | undefined;
      let responseMetrics:
        | { totalDurationMs: number; completionTokens: number; tokensPerSecond: number }
        | undefined;

      const buildAssistant = (): ChatMessage => ({
        // 현재까지 수신한 내용을 스트리밍 표시와 저장소 갱신에 공통으로 사용한다.
        ...assistantMessage,
        content: responseText,
        ...(reasoningText ? { reasoning: reasoningText } : {}),
        ...(thinkingDuration !== undefined ? { thinkingDurationMs: thinkingDuration } : {}),
        ...responseMetrics,
      });

      const finishThinking = () => {
        // 첫 본문 토큰이 오거나 스트림이 끝났을 때 추론 시간을 한 번만 확정한다.
        if (thinkingStart !== null && thinkingDuration === undefined) {
          thinkingDuration = performance.now() - thinkingStart;
          setThinkingStartedAt(null);
        }
      };

      try {
        await chatApi.saveSession(initialSession);
        await chatApi.streamChat(
          session.id,
          messages,
          controller.signal,
          (delta) => {
            if (delta.type === "reasoning") {
              if (thinkingStart === null) {
                thinkingStart = performance.now();
                setThinkingStartedAt(thinkingStart);
              }
              reasoningText += delta.text;
            } else if (delta.type === "content") {
              finishThinking();
              responseText += delta.text;
            } else {
              responseMetrics = delta.metrics;
            }

            onSessionUpdate({
              ...initialSession,
              messages: [...messages, buildAssistant()],
              updatedAt: nowIso(),
            });
          },
          activeModelKey ?? undefined,
          activeProvider,
          chatOptions,
        );
      } catch (streamError) {
        if (!isAbortError(streamError)) {
          onError(
            streamError instanceof Error ? streamError.message : "응답 스트림이 실패했습니다.",
          );
        }
      } finally {
        finishThinking();
        abortRef.current = null;
        setIsStreaming(false);
        const completedSession: ChatSession = {
          ...initialSession,
          messages: [...messages, buildAssistant()],
          updatedAt: nowIso(),
        };
        onSessionUpdate(completedSession);
        try {
          await chatApi.saveSession(completedSession);
        } catch (saveError) {
          onError(saveError instanceof Error ? saveError.message : "대화를 저장하지 못했습니다.");
        }
      }
    },
    [
      activeModelKey,
      activeProvider,
      activeSession,
      chatOptions,
      isStreaming,
      onError,
      onSessionActivate,
      onSessionUpdate,
    ],
  );

  const stop = useCallback(() => {
    // SSE 연결을 끊으면 서버와 로컬 모델 요청의 AbortSignal도 함께 취소된다.
    abortRef.current?.abort();
  }, []);

  return {
    isStreaming,
    thinkingStartedAt,
    send,
    stop,
  };
}
