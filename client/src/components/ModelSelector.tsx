import { ChevronDown, Loader2 } from "lucide-react";
import { useState } from "react";
import type { LocalModel, ProviderId } from "../types/chat";

interface ModelSelectorProps {
  models: LocalModel[];
  activeModelKey: string | null;
  activeProvider: ProviderId | null;
  isSwitching: boolean;
  disabled?: boolean;
  onSelect: (provider: ProviderId, modelKey: string) => void;
}

/** 동일한 모델 키도 런타임별로 구분해 보여주는 UI 표시명이다. */
const PROVIDER_LABELS: Record<ProviderId, string> = {
  lmstudio: "LM Studio",
  ollama: "Ollama",
};

/** 설치된 모델 드롭다운과 현재 활성 모델 상태 뱃지를 보여준다. */
export function ModelSelector({
  models,
  activeModelKey,
  activeProvider,
  isSwitching,
  disabled = false,
  onSelect,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const active = models.find(
    // Provider와 modelKey를 함께 비교해 이름이 같은 다른 런타임의 모델을 오선택하지 않는다.
    (model) => model.provider === activeProvider && model.modelKey === activeModelKey,
  );

  return (
    <div className="flex items-center gap-2">
      <span
        role="status"
        className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-micro font-medium sm:flex ${
          isSwitching
            ? "border-amber-200/70 bg-amber-50/80 text-amber-800"
            : active
              ? "border-emerald-200/70 bg-emerald-50/80 text-emerald-800"
              : "border-stone-200 bg-stone-100/80 text-stone-500"
        }`}
      >
        {isSwitching ? (
          <Loader2 size={12} className="animate-spin motion-reduce:animate-none" />
        ) : (
          <span className={`size-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-stone-400"}`} />
        )}
        {isSwitching ? "모델 불러오는 중…" : active ? "로드됨" : "로드된 모델 없음"}
      </span>
      <div className="relative min-w-0">
        <button
          id="model-select"
          type="button"
          disabled={disabled || isSwitching || models.length === 0}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className="flex max-w-48 items-center gap-2 rounded-lg border border-stone-200 bg-white py-1.5 pl-3 pr-2 text-left text-xs text-stone-700 transition-colors hover:border-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none sm:max-w-64"
        >
          <span className="truncate">{active?.displayName ?? "모델을 선택하세요"}</span>
          {active && (
            <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 text-micro font-medium text-stone-500">
              {PROVIDER_LABELS[active.provider]}
            </span>
          )}
          <ChevronDown
            size={14}
            className={`ml-auto shrink-0 text-stone-400 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
        {open && (
          <div
            role="listbox"
            aria-label="모델 선택"
            className="absolute right-0 top-full z-30 mt-2 max-h-80 w-72 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl"
          >
            {models.map((model) => {
              const selected =
                model.provider === activeProvider && model.modelKey === activeModelKey;
              return (
                <button
                  key={`${model.provider}:${model.modelKey}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setOpen(false);
                    onSelect(model.provider, model.modelKey);
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 motion-reduce:transition-none ${
                    selected ? "bg-indigo-50 text-indigo-800" : "text-stone-700 hover:bg-stone-50"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{model.displayName}</span>
                  <span
                    className={`shrink-0 rounded-full border px-1.5 py-0.5 text-micro font-medium ${
                      model.provider === "ollama"
                        ? "border-sky-200 bg-sky-50 text-sky-700"
                        : "border-violet-200 bg-violet-50 text-violet-700"
                    }`}
                  >
                    {PROVIDER_LABELS[model.provider]}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
