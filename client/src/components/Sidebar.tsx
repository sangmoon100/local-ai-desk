import { Loader2, MessageSquare, Plus, Trash2, X } from "lucide-react";
import type { ChatSession } from "../types/chat";

interface SidebarProps {
  sessions: ChatSession[];
  activeSessionId: string | null;
  isOpen: boolean;
  isBusy: boolean;
  deletingSessionId: string | null;
  onClose: () => void;
  onNewChat: () => void;
  onSelect: (id: string) => void;
  onDelete: (session: ChatSession) => void;
}

/** 세션 목록과 새 대화, 세션 선택 및 삭제 동작을 제공하는 탐색 영역이다. */
export function Sidebar({
  sessions,
  activeSessionId,
  isOpen,
  isBusy,
  deletingSessionId,
  onClose,
  onNewChat,
  onSelect,
  onDelete,
}: SidebarProps) {
  return (
    <>
      {isOpen && (
        <button
          type="button"
          aria-label="탐색 닫기"
          className="fixed inset-0 z-20 bg-stone-950/35 md:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-stone-800 bg-stone-900 text-stone-300 transition-transform duration-200 ease-out motion-reduce:transition-none md:relative md:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="대화 기록"
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <a href="/" className="flex items-center gap-3 text-stone-50" aria-label="Local AI Desk 홈">
            <span className="flex size-8 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-950/40">
              <MessageSquare size={16} strokeWidth={2.2} />
            </span>
            <span className="text-sm font-semibold tracking-tight">Local AI Desk</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-stone-500 hover:bg-white/5 hover:text-stone-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 md:hidden"
            aria-label="사이드바 닫기"
          >
            <X size={17} />
          </button>
        </div>

        <div className="p-4">
          <button
            type="button"
            onClick={onNewChat}
            disabled={isBusy || deletingSessionId !== null}
            className="group flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3.5 py-3 text-sm font-medium text-stone-100 transition-all duration-200 ease-out hover:border-white/15 hover:bg-white/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:transform-none"
          >
            <Plus size={17} className="text-indigo-300" />
            새 대화
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <p className="px-3 pb-2 pt-3 text-micro font-semibold uppercase tracking-widest text-stone-600">
            최근 대화
          </p>
          <nav className="space-y-1">
            {sessions.map((session) => {
              const active = session.id === activeSessionId;
              const isDeleting = session.id === deletingSessionId;
              return (
                <div
                  key={session.id}
                  className={`group flex items-center gap-2 rounded-lg px-3 py-2.5 transition-colors duration-200 ease-out motion-reduce:transition-none ${
                    active
                      ? "bg-white/10 text-stone-100"
                      : "text-stone-400 hover:bg-white/5 hover:text-stone-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(session.id)}
                    disabled={isBusy || deletingSessionId !== null}
                    className="min-w-0 flex-1 truncate text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 disabled:cursor-not-allowed"
                    title={session.title}
                  >
                    {session.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(session)}
                    disabled={isBusy || deletingSessionId !== null}
                    className="rounded-md p-1.5 text-stone-500 opacity-100 transition-all hover:bg-white/10 hover:text-rose-300 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 disabled:cursor-not-allowed md:opacity-0 md:group-hover:opacity-100"
                    aria-label={isDeleting ? `${session.title} 삭제 중` : `${session.title} 삭제`}
                    aria-busy={isDeleting}
                    title="대화 삭제"
                  >
                    {isDeleting ? (
                      <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </button>
                </div>
              );
            })}
          </nav>
          {sessions.length === 0 && (
            <p className="px-3 py-2 text-xs leading-5 text-stone-600">
              대화 내용이 여기에 표시됩니다.
            </p>
          )}
        </div>

        <div className="border-t border-white/10 px-5 py-4">
          <p className="text-xs text-stone-500">프라이버시 우선 설계</p>
          <p className="mt-1 text-micro text-stone-700">대화는 이 기기에만 저장됩니다</p>
        </div>
      </aside>
    </>
  );
}
