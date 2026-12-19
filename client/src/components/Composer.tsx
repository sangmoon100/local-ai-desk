import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ProviderId } from "../types/chat";

interface ComposerProps {
  value: string;
  isStreaming: boolean;
  disabled?: boolean;
  enableThinking: boolean;
  onThinkingChange: (enabled: boolean) => void;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  provider: ProviderId | null;
}

/** 입력 자동 확장, 전송 단축키와 스트리밍 중단 UI를 제공한다. */
export function Composer({
  value,
  isStreaming,
  disabled = false,
  enableThinking,
  onThinkingChange,
  onChange,
  onSubmit,
  onStop,
  provider,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    // 입력 내용에 맞춰 최대 180px까지만 높이를 확장한다.
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [value]);

  /** Enter는 전송하고 Shift+Enter만 줄바꿈으로 유지한다. */
  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (value.trim() && !isStreaming && !disabled) onSubmit();
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="rounded-2xl border border-stone-200 bg-white p-2 shadow-md transition-shadow focus-within:border-indigo-300 focus-within:shadow-lg">
        <label className="sr-only" htmlFor="chat-input">
          메시지 입력
        </label>
        <textarea
          ref={textareaRef}
          id="chat-input"
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="로컬 모델에게 메시지를 보내세요..."
          disabled={disabled || isStreaming}
          className="max-h-44 min-h-12 w-full resize-none bg-transparent px-3.5 py-3 text-sm leading-6 text-stone-800 outline-none placeholder:text-stone-400 disabled:cursor-not-allowed"
        />
        <div className="flex items-center justify-between gap-3 px-1.5 pb-1">
          <div className="flex min-w-0 items-center gap-4 pl-2">
            <button
              type="button"
              role="switch"
              aria-checked={enableThinking}
              disabled={disabled || isStreaming}
              onClick={() => onThinkingChange(!enableThinking)}
              className="inline-flex items-center gap-2 text-micro font-medium text-stone-500 transition-colors hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
            >
              <span
                aria-hidden="true"
                className={`relative h-4 w-7 rounded-full transition-colors motion-reduce:transition-none ${
                  enableThinking ? "bg-indigo-600" : "bg-stone-300"
                }`}
              >
                <span
                  className={`absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${
                    enableThinking ? "translate-x-3.5" : "translate-x-0.5"
                  }`}
                />
              </span>
              추론 모드
            </button>
            <span className="hidden text-micro text-stone-400 sm:inline">Shift + Enter로 줄바꿈</span>
          </div>
          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              className="flex size-9 items-center justify-center rounded-xl bg-stone-900 text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500/50 motion-reduce:transition-none"
              aria-label="생성 중지"
              title="생성 중지"
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubmit}
              disabled={!value.trim() || disabled}
              className="flex size-9 items-center justify-center rounded-xl bg-indigo-600 text-white transition-all duration-200 ease-out hover:bg-indigo-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-400 motion-reduce:transition-none motion-reduce:transform-none"
              aria-label="메시지 전송"
              title="메시지 전송"
            >
              <ArrowUp size={18} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-center text-micro text-stone-400">
        응답은 {provider === "ollama" ? "Ollama" : "LM Studio"} 모델이 내 컴퓨터에서 직접 생성합니다.
      </p>
    </div>
  );
}
