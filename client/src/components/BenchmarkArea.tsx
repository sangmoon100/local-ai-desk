import {
  Check,
  ChevronDown,
  ClipboardCopy,
  Menu,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import {
  BENCHMARK_PRESETS,
  createBenchmarkReport,
  modelIdentity,
  PROVIDER_LABELS,
} from "../lib/benchmark";
import type {
  BenchmarkExecution,
  BenchmarkHistoryEntry,
  BenchmarkResult,
} from "../types/benchmark";
import type { LocalModel } from "../types/chat";
import { BenchmarkCard } from "./BenchmarkCard";
import { WorkspaceTabs, type WorkspaceMode } from "./WorkspaceTabs";

interface BenchmarkAreaProps {
  models: LocalModel[];
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  prompt: string;
  selectedKeys: string[];
  results: BenchmarkResult[];
  isRunning: boolean;
  execution: BenchmarkExecution | null;
  history: BenchmarkHistoryEntry[];
  sidebarOpen: boolean;
  error: string | null;
  onSystemPromptChange: (value: string) => void;
  onTemperatureChange: (value: number) => void;
  onMaxTokensChange: (value: number) => void;
  onPromptChange: (value: string) => void;
  onToggleModel: (model: LocalModel) => void;
  onRun: () => void;
  onStop: () => void;
  onModeChange: (mode: WorkspaceMode) => void;
  onOpenSidebar: () => void;
  onLoadHistory: (entryId: string) => void;
  onDeleteHistory: (entryId: string) => void;
}

/** 동일 프롬프트로 여러 런타임 모델을 순차 실행하고 결과를 비교하는 화면이다. */
export function BenchmarkArea({
  models,
  systemPrompt,
  temperature,
  maxTokens,
  prompt,
  selectedKeys,
  results,
  isRunning,
  execution,
  history,
  sidebarOpen,
  error,
  onSystemPromptChange,
  onTemperatureChange,
  onMaxTokensChange,
  onPromptChange,
  onToggleModel,
  onRun,
  onStop,
  onModeChange,
  onOpenSidebar,
  onLoadHistory,
  onDeleteHistory,
}: BenchmarkAreaProps) {
  const [systemOpen, setSystemOpen] = useState(true);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [historyId, setHistoryId] = useState("");
  const completed = results.length > 0 && results.every(
    (result) => result.status === "완료" || result.status === "오류" || result.status === "중단됨",
  );

  /** 실행 시작 시점의 입력 스냅샷과 현재 결과를 Markdown 리포트로 복사한다. */
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(
        createBenchmarkReport(
          execution?.systemPrompt ?? systemPrompt,
          execution?.prompt ?? prompt,
          results,
          execution?.options,
        ),
      );
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("failed");
      window.setTimeout(() => setCopyState("idle"), 2400);
    }
  }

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
        <div className="min-w-0">
          <h1 className="text-sm font-semibold tracking-tight text-stone-800">모델 벤치마크</h1>
          <p className="mt-0.5 text-micro text-stone-400">
            {isRunning ? "선택한 모델을 순서대로 실행하는 중" : "동일 질문을 여러 모델로 비교"}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden items-center gap-1.5 sm:flex">
            <label className="sr-only" htmlFor="benchmark-history">이전 벤치마크 기록</label>
            <select
              id="benchmark-history"
              value={historyId}
              disabled={isRunning || history.length === 0}
              onChange={(event) => {
                const value = event.target.value;
                setHistoryId(value);
                if (value) onLoadHistory(value);
              }}
              className="max-w-52 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-600 outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">{history.length ? "이전 기록 불러오기" : "최근 기록 없음"}</option>
              {history.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {new Date(entry.createdAt).toLocaleString("ko-KR", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })} · {entry.results.length}개 모델
                </option>
              ))}
            </select>
            {historyId && (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  onDeleteHistory(historyId);
                  setHistoryId("");
                }}
                className="rounded-lg p-2 text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 disabled:opacity-50"
                aria-label="선택한 벤치마크 기록 삭제"
                title="기록 삭제"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
          <WorkspaceTabs mode="benchmark" disabled={isRunning} onChange={onModeChange} />
        </div>
      </header>

      {error && (
        <div role="alert" className="mx-4 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 md:mx-8">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
          <section className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-sm md:p-6">
            <div className="grid gap-6 lg:grid-cols-5">
              <div className="space-y-5 lg:col-span-3">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label htmlFor="benchmark-system" className="text-xs font-semibold text-stone-700">
                      공통 시스템 프롬프트
                    </label>
                    <button
                      type="button"
                      onClick={() => setSystemOpen((open) => !open)}
                      aria-expanded={systemOpen}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-micro text-stone-400 hover:bg-stone-50 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                    >
                      {systemOpen ? "접기" : "펼치기"}
                      <ChevronDown size={12} className={systemOpen ? "rotate-180" : ""} />
                    </button>
                  </div>
                  {systemOpen && (
                    <textarea
                      id="benchmark-system"
                      value={systemPrompt}
                      disabled={isRunning}
                      onChange={(event) => onSystemPromptChange(event.target.value)}
                      rows={3}
                      maxLength={20_000}
                      className="w-full resize-y rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-sm leading-6 text-stone-700 outline-none focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-500/10 disabled:opacity-60"
                      placeholder="모든 모델에 공통으로 적용할 역할과 규칙을 입력하세요."
                    />
                  )}
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label htmlFor="benchmark-prompt" className="text-xs font-semibold text-stone-700">
                      테스트 프롬프트
                    </label>
                    <select
                      aria-label="테스트 프롬프트 프리셋"
                      disabled={isRunning}
                      value=""
                      onChange={(event) => {
                        const preset = BENCHMARK_PRESETS.find((item) => item.name === event.target.value);
                        if (preset) onPromptChange(preset.prompt);
                      }}
                      className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-micro text-stone-600 outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-60"
                    >
                      <option value="">샘플 프리셋 선택</option>
                      {BENCHMARK_PRESETS.map((preset) => (
                        <option key={preset.name} value={preset.name}>{preset.name}</option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    id="benchmark-prompt"
                    value={prompt}
                    disabled={isRunning}
                    onChange={(event) => onPromptChange(event.target.value)}
                    rows={5}
                    maxLength={20_000}
                    className="w-full resize-y rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-sm leading-6 text-stone-700 outline-none focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-500/10 disabled:opacity-60"
                    placeholder="모든 모델에 보낼 동일한 질문을 입력하세요."
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="flex items-center justify-between text-xs font-semibold text-stone-700">
                      <span>Temperature</span>
                      <output className="tabular-nums font-medium text-indigo-700">
                        {temperature.toFixed(1)}
                      </output>
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="1.5"
                      step="0.1"
                      value={temperature}
                      disabled={isRunning}
                      onChange={(event) => onTemperatureChange(Number(event.target.value))}
                      className="mt-3 w-full accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </label>
                  <label className="block">
                    <span className="flex items-center justify-between text-xs font-semibold text-stone-700">
                      <span>Max Tokens</span>
                      <output className="tabular-nums font-medium text-indigo-700">
                        {maxTokens}
                      </output>
                    </span>
                    <input
                      type="range"
                      min="256"
                      max="8192"
                      step="256"
                      value={maxTokens}
                      disabled={isRunning}
                      onChange={(event) => onMaxTokensChange(Number(event.target.value))}
                      className="mt-3 w-full accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </label>
                </div>
              </div>

              <div className="lg:col-span-2">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-stone-700">비교 모델</h2>
                  <span className="text-micro tabular-nums text-stone-400">
                    {selectedKeys.length}/4개 선택
                  </span>
                </div>
                <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-2">
                  {models.map((model) => {
                    const key = modelIdentity(model);
                    const selected = selectedKeys.includes(key);
                    const disabled = isRunning || (!selected && selectedKeys.length >= 4);
                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors motion-reduce:transition-none ${
                          selected
                            ? "border-indigo-200 bg-indigo-50/80"
                            : "border-transparent hover:bg-white"
                        } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={disabled}
                          onChange={() => onToggleModel(model)}
                          className="size-4 accent-indigo-600"
                        />
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-stone-700">
                          {model.displayName}
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-micro ${
                            model.provider === "ollama"
                              ? "border-sky-200 bg-sky-50 text-sky-700"
                              : "border-violet-200 bg-violet-50 text-violet-700"
                          }`}
                        >
                          {PROVIDER_LABELS[model.provider]}
                        </span>
                      </label>
                    );
                  })}
                  {models.length === 0 && (
                    <p className="px-3 py-8 text-center text-xs text-stone-400">
                      사용 가능한 모델이 없습니다.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-5">
              <p className="text-xs text-stone-400">
                최소 2개, 권장 2~4개를 선택하세요. 모델은 VRAM 충돌 방지를 위해 순서대로 실행됩니다.
              </p>
              <div className="flex items-center gap-2">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500/40"
                  >
                    <Square size={13} fill="currentColor" />
                    중단
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onRun}
                    disabled={!prompt.trim() || selectedKeys.length < 2}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-all hover:bg-indigo-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-400 motion-reduce:transition-none motion-reduce:transform-none"
                  >
                    <Play size={14} fill="currentColor" />
                    벤치마크 실행
                  </button>
                )}
              </div>
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-stone-900">비교 결과</h2>
                <p className="mt-1 text-xs text-stone-400">실행 중에도 각 모델의 응답이 실시간으로 표시됩니다.</p>
              </div>
              {completed && (
                <button
                  type="button"
                  onClick={() => void copyReport()}
                  className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-600 transition-colors hover:border-stone-300 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                >
                  {copyState === "copied" ? <Check size={14} /> : copyState === "failed" ? <RotateCcw size={14} /> : <ClipboardCopy size={14} />}
                  {copyState === "copied" ? "복사됨" : copyState === "failed" ? "복사 실패" : "마크다운 리포트 복사"}
                </button>
              )}
            </div>

            {execution && (
              <div
                aria-label="실행 조건 요약"
                className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-100/70 px-3 py-2.5 text-xs text-stone-500"
              >
                <span className="font-medium text-stone-600">실행 조건</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Temperature {execution.options.temperature.toFixed(1)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Max Tokens {execution.options.maxTokens}</span>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 basis-full truncate" title={execution.prompt}>
                  질문: {execution.prompt}
                </span>
                <span className="min-w-0 basis-full truncate" title={execution.systemPrompt}>
                  시스템: {execution.systemPrompt || "설정 없음"}
                </span>
              </div>
            )}

            {results.length === 0 ? (
              <div className="flex min-h-64 items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white/60 text-center">
                <div className="max-w-sm px-6">
                  <p className="text-sm font-medium text-stone-600">아직 실행한 비교 결과가 없습니다.</p>
                  <p className="mt-2 text-xs leading-5 text-stone-400">
                    모델을 2개 이상 선택한 뒤 동일한 프롬프트로 성능과 응답을 비교해 보세요.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {results.map((result) => (
                  <BenchmarkCard key={modelIdentity(result.model)} result={result} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
