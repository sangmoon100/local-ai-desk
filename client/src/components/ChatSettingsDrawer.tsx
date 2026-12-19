import { Check, RotateCcw, X } from "lucide-react";
import { useEffect } from "react";
import type { ChatOptions } from "../types/chat";

interface PromptPreset {
  name: string;
  description: string;
  value: string;
}

export const SYSTEM_PROMPT_PRESETS: PromptPreset[] = [
  {
    name: "기본 어시스턴트",
    description: "정확하고 친절한 일반 대화",
    value: "당신은 정확하고 친절한 한국어 AI 어시스턴트입니다.",
  },
  {
    name: "시니어 코드 리뷰어",
    description: "버그·성능·유지보수 중심 리뷰",
    value:
      "당신은 시니어 코드 리뷰어입니다. 정확성, 보안, 성능, 유지보수성을 우선해 문제점을 구체적으로 지적하고 개선안을 제시하세요.",
  },
  {
    name: "기술 문서 번역가",
    description: "기술 용어와 형식을 보존한 번역",
    value:
      "당신은 기술 문서 번역가입니다. 원문의 기술 용어, 구조, 코드와 의미를 정확히 보존하며 자연스러운 한국어로 번역하세요.",
  },
];

export const DEFAULT_CHAT_OPTIONS: ChatOptions = {
  systemPrompt: SYSTEM_PROMPT_PRESETS[0]!.value,
  temperature: 0.7,
  maxTokens: 2048,
  enableThinking: false,
};

interface ChatSettingsDrawerProps {
  open: boolean;
  options: ChatOptions;
  disabled?: boolean;
  onChange: (options: ChatOptions) => void;
  onClose: () => void;
}

/** 시스템 프롬프트와 생성 파라미터를 채팅 요청 직전에 설정하는 우측 패널이다. */
export function ChatSettingsDrawer({
  open,
  options,
  disabled = false,
  onChange,
  onClose,
}: ChatSettingsDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, onClose]);

  if (!open) return null;

  const patchOptions = (patch: Partial<ChatOptions>) => {
    if (!disabled) onChange({ ...options, ...patch });
  };

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        className="absolute inset-0 bg-stone-950/20 backdrop-blur-sm"
        onClick={onClose}
        aria-label="설정 닫기"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="chat-settings-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-stone-200 bg-white shadow-2xl"
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-stone-200 px-6">
          <div>
            <h2 id="chat-settings-title" className="text-sm font-semibold text-stone-900">
              채팅 설정
            </h2>
            <p className="mt-0.5 text-micro text-stone-400">다음 응답부터 적용됩니다</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 motion-reduce:transition-none"
            aria-label="설정 닫기"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-6">
          <section aria-labelledby="prompt-presets-title">
            <div className="mb-3">
              <h3 id="prompt-presets-title" className="text-sm font-semibold text-stone-800">
                시스템 프롬프트
              </h3>
              <p className="mt-1 text-xs leading-5 text-stone-400">
                역할과 응답 방식을 프리셋으로 고르거나 직접 작성하세요.
              </p>
            </div>
            <div className="grid gap-2">
              {SYSTEM_PROMPT_PRESETS.map((preset) => {
                const selected = options.systemPrompt === preset.value;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={disabled}
                    onClick={() => patchOptions({ systemPrompt: preset.value })}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${
                      selected
                        ? "border-indigo-200 bg-indigo-50/70"
                        : "border-stone-200 hover:border-stone-300 hover:bg-stone-50"
                    }`}
                  >
                    <span>
                      <span className="block text-sm font-medium text-stone-800">{preset.name}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-stone-400">
                        {preset.description}
                      </span>
                    </span>
                    {selected && <Check size={16} className="mt-0.5 shrink-0 text-indigo-600" />}
                  </button>
                );
              })}
            </div>
            <label className="mt-4 block">
              <span className="mb-2 block text-xs font-medium text-stone-500">직접 편집</span>
              <textarea
                value={options.systemPrompt}
                disabled={disabled}
                onChange={(event) => patchOptions({ systemPrompt: event.target.value })}
                rows={6}
                maxLength={20_000}
                className="w-full resize-y rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-sm leading-6 text-stone-700 outline-none transition-colors placeholder:text-stone-400 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-500/10 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
                placeholder="모델이 따라야 할 역할과 규칙을 입력하세요."
              />
            </label>
          </section>

          <section aria-labelledby="generation-title" className="space-y-6">
            <div>
              <h3 id="generation-title" className="text-sm font-semibold text-stone-800">
                생성 파라미터
              </h3>
              <p className="mt-1 text-xs leading-5 text-stone-400">
                응답의 다양성과 최대 길이를 조절합니다.
              </p>
            </div>
            <label className="block">
              <span className="flex items-center justify-between text-xs font-medium text-stone-500">
                <span>창의성</span>
                <output className="tabular-nums text-stone-800">{options.temperature.toFixed(1)}</output>
              </span>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.1"
                value={options.temperature}
                disabled={disabled}
                onChange={(event) => patchOptions({ temperature: Number(event.target.value) })}
                className="mt-3 w-full accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="mt-1 flex justify-between text-micro text-stone-400">
                <span>정확함 0.0</span>
                <span>다양함 1.5</span>
              </span>
            </label>
            <label className="block">
              <span className="flex items-center justify-between text-xs font-medium text-stone-500">
                <span>최대 생성 토큰</span>
                <output className="tabular-nums text-stone-800">{options.maxTokens}</output>
              </span>
              <input
                type="range"
                min="256"
                max="8192"
                step="256"
                value={options.maxTokens}
                disabled={disabled}
                onChange={(event) => patchOptions({ maxTokens: Number(event.target.value) })}
                className="mt-3 w-full accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="mt-1 flex justify-between text-micro text-stone-400">
                <span>256</span>
                <span>8,192</span>
              </span>
            </label>
          </section>
        </div>

        <div className="shrink-0 border-t border-stone-200 bg-stone-50 px-6 py-4">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(DEFAULT_CHAT_OPTIONS)}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
          >
            <RotateCcw size={14} />
            기본값으로 초기화
          </button>
        </div>
      </aside>
    </div>
  );
}
