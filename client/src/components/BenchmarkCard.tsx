import { Check, Clock3, Copy, Loader2, Zap } from "lucide-react";
import { useState } from "react";
import { PROVIDER_LABELS } from "../lib/benchmark";
import type { BenchmarkResult } from "../types/benchmark";
import { MarkdownContent } from "./MarkdownContent";
import { ReasoningAccordion } from "./ReasoningAccordion";

interface BenchmarkCardProps {
  result: BenchmarkResult;
}

const statusStyles: Record<BenchmarkResult["status"], string> = {
  "대기 중": "border-stone-200 bg-stone-100 text-stone-500",
  "모델 로딩 중": "border-amber-200 bg-amber-50 text-amber-700",
  "생성 중": "border-indigo-200 bg-indigo-50 text-indigo-700",
  완료: "border-emerald-200 bg-emerald-50 text-emerald-700",
  오류: "border-rose-200 bg-rose-50 text-rose-700",
  중단됨: "border-stone-200 bg-stone-100 text-stone-500",
};

/** 한 모델의 실행 상태, 추론 근거, 성능 지표와 최종 응답을 비교 카드로 표시한다. */
export function BenchmarkCard({ result }: BenchmarkCardProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const active = result.status === "모델 로딩 중" || result.status === "생성 중";

  /** 현재 모델의 본문 응답만 클립보드에 복사하고 결과 상태를 짧게 표시한다. */
  async function copyResponse() {
    try {
      await navigator.clipboard.writeText(result.content);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1600);
    } catch {
      setCopyState("failed");
      window.setTimeout(() => setCopyState("idle"), 2400);
    }
  }

  return (
    <article className="group flex min-w-0 min-h-96 flex-col overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-sm transition-all duration-200 ease-out hover:border-stone-300 hover:shadow-md motion-reduce:transition-none">
      <header className="border-b border-stone-100 px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-micro font-medium ${
                  result.model.provider === "ollama"
                    ? "border-sky-200 bg-sky-50 text-sky-700"
                    : "border-violet-200 bg-violet-50 text-violet-700"
                }`}
              >
                {PROVIDER_LABELS[result.model.provider]}
              </span>
              <h3 className="truncate text-sm font-semibold tracking-tight text-stone-900">
                {result.model.displayName}
              </h3>
            </div>
            <span
              className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-micro font-medium ${statusStyles[result.status]}`}
            >
              {active && (
                <Loader2 size={10} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              )}
              {result.status}
            </span>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:gap-2">
          <Metric label="속도" value={result.tokensPerSecond === undefined ? "-" : `${result.tokensPerSecond.toFixed(1)} tok/s`} icon={<Zap size={12} />} />
          <Metric label="시간" value={result.totalDurationMs === undefined ? "-" : `${(result.totalDurationMs / 1000).toFixed(1)}초`} icon={<Clock3 size={12} />} />
          <Metric label="토큰" value={result.completionTokens === undefined ? "-" : String(result.completionTokens)} />
          <Metric label="추론" value={result.thinkingDurationMs === undefined ? "-" : `${(result.thinkingDurationMs / 1000).toFixed(1)}초`} />
        </div>
      </header>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto break-words px-5 py-5">
        {result.reasoning && (
          <ReasoningAccordion
            reasoning={result.reasoning}
            durationMs={result.thinkingDurationMs}
            thinkingStartedAt={result.thinkingStartedAt}
          />
        )}
        {result.error ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700">
            {result.error}
          </div>
        ) : result.content ? (
          <MarkdownContent content={result.content} className="text-sm leading-6" />
        ) : active ? (
          <div className="flex h-40 items-center justify-center text-sm text-stone-400">
            {result.status === "모델 로딩 중" ? "모델을 메모리에 불러오는 중입니다." : "답변을 생성하는 중입니다."}
          </div>
        ) : (
          <p className="py-8 text-center text-xs text-stone-400">실행 전입니다.</p>
        )}
      </div>

      {result.content && (
        <footer className="border-t border-stone-100 px-5 py-3">
          <button
            type="button"
            onClick={() => void copyResponse()}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 motion-reduce:transition-none"
          >
            {copyState === "copied" ? <Check size={13} /> : <Copy size={13} />}
            {copyState === "copied" ? "복사됨" : copyState === "failed" ? "복사 실패" : "응답 복사"}
          </button>
        </footer>
      )}
    </article>
  );
}

/** 벤치마크 카드의 단일 성능 수치를 같은 형식으로 표시한다. */
function Metric({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-lg bg-stone-50 px-2 py-2">
      <div className="flex items-center gap-1 text-micro text-stone-400">
        {icon}
        {label}
      </div>
      <div className="mt-1 whitespace-nowrap text-micro font-semibold tabular-nums text-stone-700">{value}</div>
    </div>
  );
}
