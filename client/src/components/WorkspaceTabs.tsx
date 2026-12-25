import { BarChart3, MessageSquare } from "lucide-react";

export type WorkspaceMode = "chat" | "benchmark";

interface WorkspaceTabsProps {
  mode: WorkspaceMode;
  disabled?: boolean;
  onChange: (mode: WorkspaceMode) => void;
}

/** 채팅과 모델 벤치마크 작업 공간을 접근 가능한 탭 형태로 전환한다. */
export function WorkspaceTabs({ mode, disabled = false, onChange }: WorkspaceTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="작업 공간"
      className="flex items-center rounded-lg border border-stone-200 bg-stone-100/80 p-0.5"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === "chat"}
        disabled={disabled}
        onClick={() => onChange("chat")}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${
          mode === "chat"
            ? "bg-white text-stone-800 shadow-sm"
            : "text-stone-500 hover:text-stone-800"
        }`}
      >
        <MessageSquare size={13} />
        채팅
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "benchmark"}
        disabled={disabled}
        onClick={() => onChange("benchmark")}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${
          mode === "benchmark"
            ? "bg-white text-stone-800 shadow-sm"
            : "text-stone-500 hover:text-stone-800"
        }`}
      >
        <BarChart3 size={13} />
        벤치마크
      </button>
    </div>
  );
}
