import type { ChatSession } from "../types/chat";

/** 세션 생성·수정 시 공통으로 사용할 UTC ISO 시각을 반환한다. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** 빈 메시지 목록과 고유 ID를 가진 신규 대화 세션을 만든다. */
export function createChatSession(): ChatSession {
  const timestamp = nowIso();
  return {
    id: crypto.randomUUID(),
    title: "새 대화",
    messages: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** 첫 사용자 메시지를 공백 정리 후 최대 44자로 세션 제목으로 변환한다. */
export function titleFromMessage(message: string): string {
  const title = message.trim().replace(/\s+/g, " ");
  return title.length > 44 ? `${title.slice(0, 44).trimEnd()}…` : title;
}
