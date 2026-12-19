import { Brain, ChevronDown, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface ReasoningAccordionProps {
  reasoning: string;
  durationMs?: number;
  /** 추론이 진행 중일 때의 시작 시각(performance.now 기준)이다. */
  thinkingStartedAt?: number | null;
}

/** 초 단위 소수 첫째 자리까지 표시하되 정수 초는 소수점을 생략한다. */
function formatSeconds(ms: number): string {
  const seconds = Math.round(ms / 100) / 10;
  return Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
}

/** 추론 근거를 접기/펴기 박스로 보여주고 생각한 시간을 표시한다. */
export function ReasoningAccordion({ reasoning, durationMs, thinkingStartedAt }: ReasoningAccordionProps) {
  const [open, setOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const isThinking = thinkingStartedAt != null;

  useEffect(() => {
    if (thinkingStartedAt == null) return;
    // 추론 중에는 100ms마다 경과 시간을 갱신한다.
    const tick = () => setElapsed(performance.now() - thinkingStartedAt);
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [thinkingStartedAt]);

  const label = isThinking
    ? `생각하는 중... (${formatSeconds(elapsed)}초)`
    : durationMs !== undefined
      ? `${formatSeconds(durationMs)}초 동안 생각함`
      : "생각한 내용";

  return (
    <div className="mb-3 max-w-full">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="group inline-flex items-center gap-2 rounded-full border border-stone-200/80 bg-stone-100/70 px-3 py-1.5 text-xs font-medium tabular-nums text-stone-600 transition-all duration-200 ease-out hover:bg-stone-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 motion-reduce:transition-none motion-reduce:transform-none"
      >
        {isThinking ? (
          <Loader2 size={13} className="animate-spin text-indigo-500 motion-reduce:animate-none" />
        ) : (
          <Brain size={13} className="text-stone-400" />
        )}
        {label}
        <ChevronDown
          size={13}
          className={`text-stone-400 transition-transform duration-200 motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && (
        <div className="markdown-body mt-2 max-h-80 overflow-y-auto rounded-xl border border-stone-200/80 bg-stone-100/60 px-4 py-3 text-xs leading-5 text-stone-600">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: () => null }}>{reasoning}</ReactMarkdown>
        </div>
      )}
    </div>
  );
}
