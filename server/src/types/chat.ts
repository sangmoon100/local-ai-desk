export type MessageRole = "user" | "assistant";

/** 프런트엔드와 서버 라우트가 공통으로 사용하는 메시지 타입이다. */
export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  reasoning?: string;
  thinkingDurationMs?: number;
  totalDurationMs?: number;
  completionTokens?: number;
  tokensPerSecond?: number;
}

/** 세션 영속화와 API 검증에 사용하는 세션 데이터 모델이다. */
export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

/** 외부 요청이나 저장소 데이터가 ChatMessage 형태인지 실행 시점에 검증한다. */
export function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return (
    typeof message.id === "string" &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string" &&
    typeof message.createdAt === "string" &&
    (message.reasoning === undefined || typeof message.reasoning === "string") &&
    (message.thinkingDurationMs === undefined ||
      (typeof message.thinkingDurationMs === "number" &&
        Number.isFinite(message.thinkingDurationMs) &&
        message.thinkingDurationMs >= 0)) &&
    (message.totalDurationMs === undefined ||
      (typeof message.totalDurationMs === "number" &&
        Number.isFinite(message.totalDurationMs) &&
        message.totalDurationMs >= 0)) &&
    (message.completionTokens === undefined ||
      (typeof message.completionTokens === "number" &&
        Number.isSafeInteger(message.completionTokens) &&
        message.completionTokens >= 0 &&
        message.completionTokens <= 1_000_000)) &&
    (message.tokensPerSecond === undefined ||
      (typeof message.tokensPerSecond === "number" &&
        Number.isFinite(message.tokensPerSecond) &&
        message.tokensPerSecond >= 0))
  );
}

/** 세션 ID와 메시지 구조를 검사해 손상된 저장 데이터의 반영을 막는다. */
export function isChatSession(value: unknown): value is ChatSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Record<string, unknown>;
  return (
    typeof session.id === "string" &&
    /^[\w-]{1,80}$/.test(session.id) &&
    typeof session.title === "string" &&
    session.title.length <= 160 &&
    Array.isArray(session.messages) &&
    session.messages.every(isChatMessage) &&
    typeof session.createdAt === "string" &&
    typeof session.updatedAt === "string"
  );
}
