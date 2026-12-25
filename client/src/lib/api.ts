import type {
  ChatMessage,
  ChatOptions,
  ChatSession,
  ModelCatalog,
  ProviderId,
} from "../types/chat";

/** 스트림에서 도착한 추론/본문 조각이다. */
export type StreamDelta =
  | { type: "content"; text: string }
  | { type: "reasoning"; text: string }
  | {
      type: "meta";
      metrics: {
        totalDurationMs: number;
        completionTokens: number;
        tokensPerSecond: number;
      };
    };

/** 서버 스트림 통계가 화면에 표시해도 안전한 범위의 숫자인지 검사한다. */
function isStreamMetrics(value: unknown): value is Extract<StreamDelta, { type: "meta" }>["metrics"] {
  // 서버가 보낸 통계값을 그대로 UI에 표시하기 전에 숫자 범위를 검증한다.
  if (!value || typeof value !== "object") return false;
  const metrics = value as Record<string, unknown>;
  return (
    typeof metrics.totalDurationMs === "number" &&
    Number.isFinite(metrics.totalDurationMs) &&
    metrics.totalDurationMs >= 0 &&
    typeof metrics.completionTokens === "number" &&
    Number.isSafeInteger(metrics.completionTokens) &&
    metrics.completionTokens >= 0 &&
    metrics.completionTokens <= 1_000_000 &&
    typeof metrics.tokensPerSecond === "number" &&
    Number.isFinite(metrics.tokensPerSecond) &&
    metrics.tokensPerSecond >= 0
  );
}

/** JSON API 공통 호출 처리와 서버 오류 메시지 추출을 담당한다. */
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  // body가 없는 GET/DELETE에 Content-Type을 붙이지 않아 불필요한 CORS preflight를 피한다.
  const hasBody = init?.body !== undefined;
  const response = await fetch(url, {
    ...init,
    headers: hasBody
      ? {
          "Content-Type": "application/json",
          ...init?.headers,
        }
      : init?.headers,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(body?.error?.message ?? `요청에 실패했습니다 (${response.status})`);
  }

  return (await response.json()) as T;
}

let pendingModelCatalog: Promise<ModelCatalog> | null = null;

export const modelApi = {
  // 모델 목록과 전환 요청을 Provider 세부 구현과 분리해 노출한다.
  list: () => {
    if (!pendingModelCatalog) {
      pendingModelCatalog = request<ModelCatalog>("/api/models").finally(() => {
        pendingModelCatalog = null;
      });
    }
    return pendingModelCatalog;
  },
  switchTo: (provider: ProviderId, modelKey: string, signal?: AbortSignal) =>
    request<ModelCatalog>("/api/models/switch", {
      method: "POST",
      body: JSON.stringify({ provider, modelKey }),
      signal,
    }),
};

export const chatApi = {
  // 세션 CRUD와 채팅 스트림을 프런트엔드 컴포넌트에 제공하는 API 계층이다.
  listSessions: () => request<ChatSession[]>("/api/sessions"),

  saveSession: (session: ChatSession) =>
    request<ChatSession>("/api/sessions", {
      method: "POST",
      body: JSON.stringify(session),
    }),

  deleteSession: (id: string) =>
    request<{ deleted: boolean }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  async streamChat(
    sessionId: string,
    messages: ChatMessage[],
    signal: AbortSignal,
    onDelta: (delta: StreamDelta) => void,
    model: string | undefined,
    provider: ProviderId,
    options: ChatOptions,
  ): Promise<void> {
    // Fetch 응답 본문을 개별 SSE 라인으로 읽어 추론/본문 조각만 상위 콜백에 전달한다.
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        messages,
        ...(model ? { model } : {}),
        provider,
        options,
      }),
      signal,
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new Error("서버에 연결하지 못했습니다.");
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      throw new Error(body?.error?.message ?? `요청에 실패했습니다 (${response.status})`);
    }

    if (!response.body) {
      throw new Error("서버가 응답 스트림을 시작하지 못했습니다.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const maxEventLength = 1024 * 1024;
    let streamCompleted = false;

    const dispatchLine = (line: string) => {
      // data 접두사만 처리하며 [DONE]과 빈 이벤트는 스트림 종료 제어용으로 건너뛴다.
      if (!line.startsWith("data:")) return;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") return;

      const event = JSON.parse(data) as {
        token?: string;
        reasoning?: string;
        meta?: {
          totalDurationMs: number;
          completionTokens: number;
          tokensPerSecond: number;
        };
        error?: string;
      };
      if (event.error) throw new Error(event.error);
      if (event.reasoning) onDelta({ type: "reasoning", text: event.reasoning });
      if (event.token) onDelta({ type: "content", text: event.token });
      if (event.meta) {
        if (!isStreamMetrics(event.meta)) {
          throw new Error("서버의 응답 통계 형식이 올바르지 않습니다.");
        }
        onDelta({ type: "meta", metrics: event.meta });
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        if (buffer.length > maxEventLength) {
          await reader.cancel();
          throw new Error("스트림 이벤트가 허용 크기를 초과했습니다.");
        }

        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          dispatchLine(buffer.slice(0, newline).replace(/\r$/, ""));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }

        if (done) break;
      }

      if (buffer) dispatchLine(buffer.replace(/\r$/, ""));
      streamCompleted = true;
    } finally {
      if (!streamCompleted) {
        await reader.cancel();
      }
      reader.releaseLock();
    }
  },
};
