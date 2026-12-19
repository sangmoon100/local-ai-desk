import { useCallback, useEffect, useMemo, useState } from "react";
import { chatApi } from "../lib/api";
import { createChatSession } from "../lib/chatSession";
import type { ChatSession } from "../types/chat";

interface UseChatSessionsOptions {
  onError: (message: string | null) => void;
}

/** 로컬 API의 대화 목록과 현재 선택 세션, CRUD 상태를 관리한다. */
export function useChatSessions({ onError }: UseChatSessionsOptions) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  const replaceSession = useCallback((updated: ChatSession) => {
    // 변경된 세션을 맨 앞으로 올리고 수정 시각 순서를 유지한다.
    setSessions((current) =>
      [updated, ...current.filter((session) => session.id !== updated.id)].sort(
        (left, right) => right.updatedAt.localeCompare(left.updatedAt),
      ),
    );
  }, []);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  useEffect(() => {
    // 언마운트 후 비동기 응답이 상태를 덮어쓰지 않도록 완료 시점을 검증한다.
    let cancelled = false;

    async function loadSessions() {
      try {
        const loaded = await chatApi.listSessions();
        if (cancelled) return;
        if (loaded.length > 0) {
          setSessions(loaded);
          setActiveSessionId(loaded[0]?.id ?? null);
          return;
        }

        const session = await chatApi.saveSession(createChatSession());
        if (!cancelled) {
          setSessions([session]);
          setActiveSessionId(session.id);
        }
      } catch (loadError) {
        if (!cancelled) {
          onError(loadError instanceof Error ? loadError.message : "대화를 불러오지 못했습니다.");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void loadSessions();
    return () => {
      cancelled = true;
    };
  }, [onError]);

  const selectSession = useCallback(
    // 세션을 바꿀 때 이전 대화에서 발생한 오류 메시지도 정리한다.
    (sessionId: string) => {
      setActiveSessionId(sessionId);
      onError(null);
    },
    [onError],
  );

  const createNewChat = useCallback(async (): Promise<ChatSession | null> => {
    // 서버 저장이 성공해야 신규 세션을 UI에 반영한다.
    onError(null);
    try {
      const session = await chatApi.saveSession(createChatSession());
      replaceSession(session);
      setActiveSessionId(session.id);
      return session;
    } catch (saveError) {
      onError(saveError instanceof Error ? saveError.message : "새 대화를 만들지 못했습니다.");
      return null;
    }
  }, [onError, replaceSession]);

  const deleteSession = useCallback(
    async (session: ChatSession, blocked: boolean): Promise<void> => {
      // 삭제가 겹치거나 스트리밍 중인 경우 세션 목록의 일관성을 우선 보장한다.
      if (deletingSessionId !== null || blocked) return;
      if (!window.confirm(`"${session.title}" 대화를 삭제할까요? 이 작업은 되돌릴 수 없습니다.`)) {
        return;
      }

      onError(null);
      setDeletingSessionId(session.id);
      try {
        await chatApi.deleteSession(session.id);
        const remaining = sessions.filter((item) => item.id !== session.id);
        if (remaining.length > 0) {
          setSessions(remaining);
          if (activeSessionId === session.id) {
            setActiveSessionId(remaining[0]?.id ?? null);
          }
          return;
        }

        setSessions([]);
        setActiveSessionId(null);
        try {
          // 마지막 대화를 삭제해도 입력 가능한 기본 세션 하나는 유지한다.
          const next = await chatApi.saveSession(createChatSession());
          setSessions([next]);
          setActiveSessionId(next.id);
        } catch (createError) {
          onError(
            createError instanceof Error ? createError.message : "새 대화를 만들지 못했습니다.",
          );
        }
      } catch (deleteError) {
        onError(deleteError instanceof Error ? deleteError.message : "대화를 삭제하지 못했습니다.");
      } finally {
        setDeletingSessionId(null);
      }
    },
    [activeSessionId, deletingSessionId, onError, sessions],
  );

  return {
    sessions,
    activeSession,
    activeSessionId,
    isLoading,
    deletingSessionId,
    replaceSession,
    selectSession,
    createNewChat,
    deleteSession,
  };
}
