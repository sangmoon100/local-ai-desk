import { useCallback, useEffect, useRef, useState } from "react";
import { chatApi, modelApi } from "../lib/api";
import { BENCHMARK_PRESETS, modelIdentity } from "../lib/benchmark";
import type {
  BenchmarkExecution,
  BenchmarkHistoryEntry,
  BenchmarkResult,
} from "../types/benchmark";
import type { ChatMessage, ChatOptions, LocalModel } from "../types/chat";

interface UseBenchmarkOptions {
  chatOptions: ChatOptions;
  onError: (message: string | null) => void;
  onModelsChanged: () => Promise<void>;
}

const HISTORY_KEY = "local-ai-desk.benchmark-history";
const HISTORY_LIMIT = 15;
const MAX_HISTORY_TEXT = 500_000;
const HISTORY_STATUSES = new Set([
  "완료",
  "오류",
  "중단됨",
]);

function readHistory(): { entries: BenchmarkHistoryEntry[]; error: string | null } {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return { entries: [], error: null };
    if (raw.length > 5_000_000) {
      throw new Error("기록이 허용 크기를 초과했습니다.");
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("기록 형식이 올바르지 않습니다.");
    const entries = parsed.filter(isHistoryEntry).slice(0, HISTORY_LIMIT);
    if (entries.length !== parsed.length) {
      return { entries, error: "손상된 벤치마크 기록을 일부 제외했습니다." };
    }
    return { entries, error: null };
  } catch {
    return { entries: [], error: "벤치마크 기록을 불러오지 못했습니다." };
  }
}

function isHistoryEntry(value: unknown): value is BenchmarkHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as BenchmarkHistoryEntry;
  return (
    typeof entry.id === "string" &&
    entry.id.length <= 100 &&
    typeof entry.createdAt === "string" &&
    !Number.isNaN(Date.parse(entry.createdAt)) &&
    typeof entry.execution?.systemPrompt === "string" &&
    entry.execution.systemPrompt.length <= 20_000 &&
    typeof entry.execution?.prompt === "string" &&
    entry.execution.prompt.length <= 20_000 &&
    typeof entry.execution?.options?.temperature === "number" &&
    Number.isFinite(entry.execution.options.temperature) &&
    entry.execution.options.temperature >= 0 &&
    entry.execution.options.temperature <= 1.5 &&
    typeof entry.execution?.options?.maxTokens === "number" &&
    Number.isInteger(entry.execution.options.maxTokens) &&
    entry.execution.options.maxTokens >= 256 &&
    entry.execution.options.maxTokens <= 8192 &&
    typeof entry.execution.options.enableThinking === "boolean" &&
    Array.isArray(entry.selectedKeys) &&
    entry.selectedKeys.length <= 4 &&
    entry.selectedKeys.every((key) => typeof key === "string") &&
    Array.isArray(entry.results) &&
    entry.results.length <= 4 &&
    entry.results.every(
      (result) =>
        !!result &&
        typeof result === "object" &&
        (result.model?.provider === "lmstudio" || result.model?.provider === "ollama") &&
        typeof result.model?.modelKey === "string" &&
        result.model.modelKey.length <= 1000 &&
        typeof result.model?.displayName === "string" &&
        result.model.displayName.length <= 1000 &&
        HISTORY_STATUSES.has(result.status) &&
        typeof result.content === "string" &&
        result.content.length <= MAX_HISTORY_TEXT &&
        typeof result.reasoning === "string" &&
        result.reasoning.length <= MAX_HISTORY_TEXT &&
        (result.error === undefined ||
          (typeof result.error === "string" && result.error.length <= 20_000)) &&
        (result.totalDurationMs === undefined ||
          (Number.isFinite(result.totalDurationMs) && result.totalDurationMs >= 0)) &&
        (result.completionTokens === undefined ||
          (Number.isSafeInteger(result.completionTokens) &&
            result.completionTokens >= 0 &&
            result.completionTokens <= 1_000_000)) &&
        (result.tokensPerSecond === undefined ||
          (Number.isFinite(result.tokensPerSecond) && result.tokensPerSecond >= 0)) &&
        (result.thinkingDurationMs === undefined ||
          (Number.isFinite(result.thinkingDurationMs) && result.thinkingDurationMs >= 0)),
    )
  );
}

function persistHistory(entries: BenchmarkHistoryEntry[]): BenchmarkHistoryEntry[] {
  const pending = [...entries];
  while (pending.length > 0) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(pending));
      return pending;
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "QuotaExceededError") throw error;
      pending.pop();
    }
  }
  throw new Error("브라우저 저장 공간에 새 벤치마크 기록을 보관할 수 없습니다.");
}

function compactResult(result: BenchmarkResult): BenchmarkResult {
  return {
    ...result,
    content:
      result.content.length > MAX_HISTORY_TEXT
        ? `${result.content.slice(0, MAX_HISTORY_TEXT - 64)}\n\n_[긴 응답의 뒷부분은 기록에서 생략되었습니다.]_`
        : result.content,
    reasoning:
      result.reasoning.length > MAX_HISTORY_TEXT
        ? `${result.reasoning.slice(0, MAX_HISTORY_TEXT - 64)}\n\n_[긴 추론의 뒷부분은 기록에서 생략되었습니다.]_`
        : result.reasoning,
    thinkingStartedAt: null,
  };
}

function isAbortError(error: unknown): boolean {
  // 사용자가 실행을 중단해 발생한 취소는 일반 모델 오류와 구분한다.
  return error instanceof DOMException && error.name === "AbortError";
}

/** 모델 전환과 SSE 스트리밍을 순차 실행해 VRAM 충돌 없이 비교 결과를 수집한다. */
export function useBenchmark({ chatOptions, onError, onModelsChanged }: UseBenchmarkOptions) {
  const [systemPrompt, setSystemPrompt] = useState(chatOptions.systemPrompt);
  const [prompt, setPrompt] = useState<string>(BENCHMARK_PRESETS[0].prompt);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [results, setResults] = useState<BenchmarkResult[]>([]);
  const [temperature, setTemperature] = useState(chatOptions.temperature);
  const [maxTokens, setMaxTokens] = useState(chatOptions.maxTokens);
  const [execution, setExecution] = useState<BenchmarkExecution | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const initialHistoryRef = useRef(readHistory());
  const [history, setHistory] = useState<BenchmarkHistoryEntry[]>(initialHistoryRef.current.entries);
  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);

  useEffect(
    // 화면을 벗어나면 후속 모델 로드와 현재 SSE 요청을 모두 취소한다.
    () => () => {
      cancelledRef.current = true;
      abortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (initialHistoryRef.current.error) onError(initialHistoryRef.current.error);
  }, [onError]);

  const toggleModel = useCallback((model: LocalModel) => {
    // Provider와 modelKey의 조합을 기준으로 최대 4개까지만 선택한다.
    const key = modelIdentity(model);
    setSelectedKeys((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : current.length < 4
          ? [...current, key]
          : current,
    );
  }, []);

  const run = useCallback(
    async (models: LocalModel[]): Promise<void> => {
      if (isRunning || prompt.trim().length === 0 || selectedKeys.length < 2) return;
      if (systemPrompt.length > 20_000 || prompt.length > 20_000) {
        onError("시스템 프롬프트와 테스트 프롬프트는 각각 20,000자 이내로 입력하세요.");
        return;
      }
      const selected = selectedKeys
        .map((key) => models.find((model) => modelIdentity(model) === key))
        .filter((model): model is LocalModel => model !== undefined);
      if (selected.length < 2) {
        onError("벤치마크할 모델을 2개 이상 선택하세요.");
        return;
      }

      onError(null);
      cancelledRef.current = false;
      const executionSnapshot: BenchmarkExecution = {
        // 실행 도중 입력 컨트롤이 바뀌어도 각 모델은 같은 설정 스냅샷을 사용한다.
        systemPrompt: systemPrompt.trim(),
        prompt: prompt.trim(),
        options: {
          ...chatOptions,
          systemPrompt: systemPrompt.trim(),
          temperature,
          maxTokens,
        },
      };
      setExecution(executionSnapshot);
      setIsRunning(true);
      let finalResults: BenchmarkResult[] = selected.map((model) => ({
        model,
        status: "대기 중",
        content: "",
        reasoning: "",
      }));
      const updateResult = (index: number, patch: Partial<BenchmarkResult>) => {
        finalResults = finalResults.map((result, resultIndex) =>
          resultIndex === index ? { ...result, ...patch } : result,
        );
        setResults([...finalResults]);
      };
      setResults([...finalResults]);

      for (const [index, model] of selected.entries()) {
        if (cancelledRef.current) break;
        updateResult(index, { status: "모델 로딩 중" });
        const controller = new AbortController();
        abortRef.current = controller;
        let content = "";
        let reasoning = "";
        let thinkingStartedAt: number | null = null;
        let thinkingDurationMs: number | undefined;

        const finishThinking = () => {
          // 첫 본문 토큰이 오거나 실행이 끝날 때 추론 시간을 한 번만 확정한다.
          if (thinkingStartedAt !== null && thinkingDurationMs === undefined) {
            thinkingDurationMs = performance.now() - thinkingStartedAt;
            thinkingStartedAt = null;
          }
        };

        try {
          // 모델을 순서대로 전환한 뒤 채팅 스트림을 실행해 VRAM 충돌을 방지한다.
          await modelApi.switchTo(model.provider, model.modelKey, controller.signal);
          await onModelsChanged();
          if (cancelledRef.current) {
            updateResult(index, {
              status: "중단됨",
              thinkingStartedAt: null,
            });
            break;
          }

          const userMessage: ChatMessage = {
            id: crypto.randomUUID(),
            role: "user",
            content: executionSnapshot.prompt,
            createdAt: new Date().toISOString(),
          };
          updateResult(index, { status: "생성 중" });

          await chatApi.streamChat(
            crypto.randomUUID(),
            [userMessage],
            controller.signal,
            (delta) => {
              if (delta.type === "reasoning") {
                if (thinkingStartedAt === null) thinkingStartedAt = performance.now();
                reasoning += delta.text;
                updateResult(index, {
                  reasoning,
                  thinkingStartedAt,
                });
              } else if (delta.type === "content") {
                finishThinking();
                content += delta.text;
                updateResult(index, {
                  content,
                  reasoning,
                  thinkingDurationMs,
                  thinkingStartedAt: null,
                });
              } else {
                updateResult(index, delta.metrics);
              }
            },
            model.modelKey,
            model.provider,
            executionSnapshot.options,
          );

          finishThinking();
          updateResult(index, {
            status: "완료",
            content,
            reasoning,
            thinkingDurationMs,
            thinkingStartedAt: null,
          });
        } catch (error) {
          finishThinking();
          if (isAbortError(error) || cancelledRef.current) {
            updateResult(index, {
              status: "중단됨",
              content,
              reasoning,
              thinkingDurationMs,
              thinkingStartedAt: null,
            });
            break;
          }
          updateResult(index, {
            status: "오류",
            content,
            reasoning,
            thinkingDurationMs,
            thinkingStartedAt: null,
            error: error instanceof Error ? error.message : "모델 실행에 실패했습니다.",
          });
        } finally {
          abortRef.current = null;
        }
      }

      if (cancelledRef.current) {
        finalResults = finalResults.map((result) =>
          result.status === "대기 중" ? { ...result, status: "중단됨" } : result,
        );
        setResults([...finalResults]);
      } else {
        const entry: BenchmarkHistoryEntry = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          execution: executionSnapshot,
          selectedKeys: [...selectedKeys],
          results: finalResults.map(compactResult),
        };
        try {
          const savedHistory = persistHistory([entry, ...history].slice(0, HISTORY_LIMIT));
          setHistory(savedHistory);
          if (savedHistory.length < HISTORY_LIMIT && savedHistory.length < history.length + 1) {
            onError("브라우저 저장 공간 부족으로 오래된 벤치마크 기록 일부를 제외했습니다.");
          }
        } catch (storageError) {
          onError(
            storageError instanceof Error
              ? `벤치마크 기록을 저장하지 못했습니다: ${storageError.message}`
              : "벤치마크 기록을 저장하지 못했습니다.",
          );
        }
      }
      setIsRunning(false);
    },
    [
      chatOptions,
      isRunning,
      onError,
      onModelsChanged,
      prompt,
      selectedKeys,
      systemPrompt,
      temperature,
      maxTokens,
      history,
    ],
  );

  const loadHistory = useCallback((entryId: string) => {
    const entry = history.find((item) => item.id === entryId);
    if (!entry || isRunning) return;
    setSystemPrompt(entry.execution.systemPrompt);
    setPrompt(entry.execution.prompt);
    setTemperature(entry.execution.options.temperature);
    setMaxTokens(entry.execution.options.maxTokens);
    setSelectedKeys(entry.selectedKeys);
    setExecution(entry.execution);
    setResults(
      entry.results.map((result) => ({
        ...result,
        thinkingStartedAt: null,
      })),
    );
    onError(null);
  }, [history, isRunning, onError]);

  const deleteHistory = useCallback((entryId: string) => {
    if (isRunning) return;
    const nextHistory = history.filter((item) => item.id !== entryId);
    try {
      if (nextHistory.length === 0) {
        localStorage.removeItem(HISTORY_KEY);
        setHistory([]);
      } else {
        setHistory(persistHistory(nextHistory));
      }
    } catch (storageError) {
      onError(
        storageError instanceof Error
          ? `벤치마크 기록을 삭제하지 못했습니다: ${storageError.message}`
          : "벤치마크 기록을 삭제하지 못했습니다.",
      );
    }
  }, [history, isRunning, onError]);

  const stop = useCallback(() => {
    // 현재 요청을 취소하고 다음 모델 루프가 시작되지 않도록 플래그를 세운다.
    cancelledRef.current = true;
    abortRef.current?.abort();
  }, []);

  return {
    systemPrompt,
    setSystemPrompt,
    temperature,
    setTemperature,
    maxTokens,
    setMaxTokens,
    prompt,
    setPrompt,
    selectedKeys,
    toggleModel,
    results,
    isRunning,
    execution,
    history,
    loadHistory,
    deleteHistory,
    run,
    stop,
  };
}
