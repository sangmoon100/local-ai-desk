import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

interface CodeBlockProps {
  language: string;
  text: string;
  children: ReactNode;
}

/** 마크다운 코드 블록과 언어명, 클립보드 복사 상태를 렌더링한다. */
export function CodeBlock({ language, text, children }: CodeBlockProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  /** 클립보드 결과를 잠시 화면에 표시한 뒤 기본 상태로 복구한다. */
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1600);
    } catch {
      setCopyState("failed");
      window.setTimeout(() => setCopyState("idle"), 2400);
    }
  }

  return (
    <div className="code-card group/code">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <span className="font-mono text-xs text-stone-400">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-stone-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 motion-reduce:transition-none"
          aria-label={copyState === "copied" ? "코드 복사됨" : copyState === "failed" ? "복사 실패" : "코드 복사"}
        >
          {copyState === "copied" ? <Check size={13} /> : <Copy size={13} />}
          {copyState === "copied" ? "복사됨" : copyState === "failed" ? "복사 실패" : "복사"}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 py-3 text-sm leading-6">
        <code className="font-mono">{children}</code>
      </pre>
    </div>
  );
}
