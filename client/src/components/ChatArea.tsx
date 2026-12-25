import { Menu, Settings2, Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";
import { Composer } from "./Composer";
import { MessageBubble } from "./MessageBubble";
import { ModelSelector } from "./ModelSelector";
import { WorkspaceTabs, type WorkspaceMode } from "./WorkspaceTabs";
import type { ChatMessage, ChatSession, LocalModel, ProviderId } from "../types/chat";

interface ChatAreaProps {
  session: ChatSession | null;
  draft: string;
  isStreaming: boolean;
  isLoading: boolean;
  isSwitching: boolean;
  isDeleting: boolean;
  thinkingStartedAt: number | null;
  models: LocalModel[];
  activeModelKey: string | null;
  activeProvider: ProviderId | null;
  enableThinking: boolean;
  error: string | null;
  sidebarOpen: boolean;
  onModelSelect: (provider: ProviderId, modelKey: string) => void;
  onThinkingChange: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onOpenSidebar: () => void;
  onSuggestion: (value: string) => void;
  onModeChange: (mode: WorkspaceMode) => void;
}

const suggestions = [
  "어려운 개념을 쉽게 설명해 줘",
  "내 코드를 개선하도록 도와줘",
  "메모를 명확한 할 일로 요약해 줘",
];

/** 채팅 헤더, 메시지 목록, 빈 화면 안내와 입력창을 조합한다. */
export function ChatArea({
  session,
  draft,
  isStreaming,
  isLoading,
  isSwitching,
  isDeleting,
  thinkingStartedAt,
  models,
  activeModelKey,
  activeProvider,
  enableThinking,
  error,
  sidebarOpen,
  onModelSelect,
  onThinkingChange,
  onOpenSettings,
  onDraftChange,
  onSubmit,
  onStop,
  onOpenSidebar,
  onSuggestion,
  onModeChange,
}: ChatAreaProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const messages: ChatMessage[] = session?.messages ?? [];

  useEffect(() => {
    // 새 메시지나 스트리밍 토큰이 추가될 때마다 마지막 줄을 화면에 맞춘다.
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, isStreaming]);

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-stone-50">
      <header className="flex h-16 shrink-0 items-center border-b border-stone-200/80 bg-white/70 px-4 backdrop-blur-md md:px-8">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="mr-3 rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 md:hidden"
          aria-label={sidebarOpen ? "사이드바 닫기" : "사이드바 열기"}
        >
          <Menu size={18} />
        </button>
        <div className="hidden min-w-0 sm:block">
          <h1 className="truncate text-sm font-semibold tracking-tight text-stone-800">
            {session?.title ?? "새 대화"}
          </h1>
          <p className="mt-0.5 text-micro text-stone-400">
            {isStreaming ? "답변을 생성하는 중" : "로컬 대화"}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <WorkspaceTabs mode="chat" disabled={isStreaming || isSwitching} onChange={onModeChange} />
          <ModelSelector
            models={models}
            activeModelKey={activeModelKey}
            activeProvider={activeProvider}
            isSwitching={isSwitching}
            disabled={isStreaming}
            onSelect={onModelSelect}
          />
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="ml-2 rounded-lg p-2 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 motion-reduce:transition-none"
          aria-label="채팅 설정 열기"
          title="채팅 설정"
        >
          <Settings2 size={17} />
        </button>
      </header>

      {isSwitching && (
        <div
          role="status"
          className="mx-4 mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 md:mx-8"
        >
          <div className="size-4 animate-spin rounded-full border-2 border-amber-200 border-t-amber-600 motion-reduce:animate-none" />
          모델을 전환하는 중입니다. 최대 1분 정도 걸릴 수 있으며, 완료될 때까지 입력이 일시 중지됩니다.
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="mx-4 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 md:mx-8"
        >
          {error}
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 md:px-8">
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <div className="size-5 animate-spin rounded-full border-2 border-stone-200 border-t-indigo-500 motion-reduce:animate-none" />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center py-16">
            <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
              <Sparkles size={21} />
            </div>
            <p className="text-xs font-medium uppercase tracking-widest text-indigo-700">
              나만의 프라이빗 워크스페이스
            </p>
            <h2 className="mt-3 max-w-xl text-3xl font-semibold leading-tight tracking-tight text-stone-900 md:text-4xl">
              로컬 AI와 함께 차분하게 생각을 정리해 보세요.
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-6 text-stone-500">
              궁금한 점을 묻고, 아이디어를 탐색하고, 문제를 풀어 보세요. 대화는 이 기기에만
              저장됩니다.
            </p>
            <div className="mt-9 grid gap-2 sm:grid-cols-3">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSuggestion(suggestion)}
                  className="rounded-xl border border-stone-200/80 bg-white/70 p-3.5 text-left text-xs leading-5 text-stone-600 transition-all duration-200 ease-out hover:border-indigo-200 hover:bg-white hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 motion-reduce:transition-none"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-8 py-8 md:py-10">
            {messages.map((message, index) => (
              <MessageBubble
                key={message.id}
                message={message}
                thinkingStartedAt={index === messages.length - 1 ? thinkingStartedAt : null}
                isGenerating={isStreaming && index === messages.length - 1}
              />
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pb-5 pt-3 md:px-8 md:pb-7">
        <Composer
          value={draft}
          isStreaming={isStreaming}
          disabled={isLoading || isSwitching || isDeleting || !session}
          onChange={onDraftChange}
          onSubmit={onSubmit}
          onStop={onStop}
          provider={activeProvider}
          enableThinking={enableThinking}
          onThinkingChange={onThinkingChange}
        />
      </div>
    </main>
  );
}
