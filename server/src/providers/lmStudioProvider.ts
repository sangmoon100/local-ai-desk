import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ChatMessage } from "../types/chat";
import {
  ModelRuntimeError,
  type ChatOptions,
  type ChatDelta,
  type LLMProvider,
  type LocalModel,
  type ModelCatalog,
} from "./llmProvider";
import { ReasoningTagParser } from "./reasoningParser";

const execFileAsync = promisify(execFile);
const CLI_TIMEOUT_MS = 30_000;
const LOAD_TIMEOUT_MS = 5 * 60_000;
const MAX_LINE_LENGTH = 1024 * 1024;
const MAX_GENERATED_TEXT_LENGTH = 1024 * 1024;
const MAX_COMPLETION_TOKENS = 1_000_000;
const STREAM_IDLE_TIMEOUT_MS = 30_000;
const STREAM_TIMEOUT_MS = 10 * 60_000;

/** lms CLI를 실행해 stdout을 돌려주는 함수다. 테스트에서 대체할 수 있다. */
export type LmsRunner = (args: string[], timeoutMs?: number) => Promise<string>;

/** 인자 배열 방식의 execFile로만 CLI를 호출해 셸 인젝션을 차단한다. */
function createLmsRunner(cliPath: string): LmsRunner {
  return async (args, timeoutMs = CLI_TIMEOUT_MS) => {
    try {
      const { stdout } = await execFileAsync(cliPath, args, {
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true,
      });
      return stdout;
    } catch (error) {
      const failure = error as NodeJS.ErrnoException & { killed?: boolean };
      if (failure.code === "ENOENT") {
        throw new ModelRuntimeError(
          "lms CLI를 찾을 수 없습니다. LM Studio CLI를 설치하거나 LMS_CLI_PATH를 설정하세요.",
          "UNAVAILABLE",
        );
      }
      if (failure.killed) {
        throw new ModelRuntimeError("lms 명령이 시간 초과되었습니다.", "FAILED");
      }
      throw new ModelRuntimeError("lms 명령 실행에 실패했습니다.", "FAILED");
    }
  };
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** `lms ... --json` 결과가 신뢰할 수 있는 배열 형식인지 검증한다. */
function parseEntries(stdout: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new ModelRuntimeError("lms CLI가 읽을 수 없는 모델 목록을 반환했습니다.", "FAILED");
  }
  if (!Array.isArray(parsed)) {
    throw new ModelRuntimeError("lms CLI가 예상하지 못한 모델 목록을 반환했습니다.", "FAILED");
  }
  return parsed;
}

/** CLI 목록에서 LLM 항목만 골라 다음 로직에서 공통 필드를 사용할 수 있게 한다. */
function llmEntries(entries: unknown[]): Array<Record<string, unknown>> {
  return entries.filter(
    (entry): entry is Record<string, unknown> =>
      !!entry && typeof entry === "object" && (entry as Record<string, unknown>).type === "llm",
  );
}

interface LMStudioChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
    };
  }>;
  usage?: {
    completion_tokens?: number;
  };
}

interface LMStudioModels {
  data?: Array<{ id?: string }>;
}

/** 스트림이 일정 시간 멈추면 Reader를 취소하고 오류로 전환한다. */
async function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          void reader.cancel();
          reject(new Error("LM Studio 스트림 응답이 시간 초과되었습니다."));
        }, STREAM_IDLE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/** LM Studio HTTP 스트리밍과 lms CLI를 공통 Provider 계약으로 감싼 어댑터다. */
export class LMStudioProvider implements LLMProvider {
  readonly id = "lmstudio" as const;
  private readonly baseUrl: string;
  private readonly runLms: LmsRunner;

  constructor(
    baseUrl = process.env.LM_STUDIO_BASE_URL ?? "http://localhost:1234/v1",
    runLms: LmsRunner = createLmsRunner(process.env.LMS_CLI_PATH ?? "lms"),
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.runLms = runLms;
  }

  /** `lms ls --json`과 `lms ps --json`을 합쳐 설치 모델과 로드 상태를 반환한다. */
  async listModels(): Promise<ModelCatalog> {
    return (await this.getModelSnapshot()).catalog;
  }

  private async getModelSnapshot(): Promise<{ catalog: ModelCatalog; loadedCount: number }> {
    const [installedOutput, loadedOutput] = await Promise.all([
      this.runLms(["ls", "--json"]),
      this.runLms(["ps", "--json"]),
    ]);
    const loadedEntries = parseEntries(loadedOutput);
    const loadedModelKeys = llmEntries(loadedEntries)
      .map((entry) => asString(entry.modelKey))
      .filter((key): key is string => key !== null);
    const loaded = new Set(loadedModelKeys);

    const models: LocalModel[] = [];
    for (const entry of llmEntries(parseEntries(installedOutput))) {
      const modelKey = asString(entry.modelKey);
      if (!modelKey) continue;
      const quantization = entry.quantization as { name?: unknown } | undefined;
      models.push({
        provider: "lmstudio",
        modelKey,
        displayName: asString(entry.displayName) ?? modelKey,
        publisher: asString(entry.publisher),
        sizeBytes: typeof entry.sizeBytes === "number" ? entry.sizeBytes : null,
        paramsString: asString(entry.paramsString),
        quantization: asString(quantization?.name),
        loaded: loaded.has(modelKey),
      });
    }
    return { catalog: { models, loadedModelKeys }, loadedCount: loadedEntries.length };
  }

  /** 설치된 모델만 허용한 뒤 기존 모델을 모두 해제하고 선택 모델을 로드한다. */
  async switchModel(modelKey: string): Promise<ModelCatalog> {
    const { catalog: current, loadedCount } = await this.getModelSnapshot();
    if (!current.models.some((model) => model.modelKey === modelKey)) {
      throw new ModelRuntimeError("LM Studio에 설치되지 않은 모델입니다.", "NOT_FOUND");
    }
    if (loadedCount === 1 && current.loadedModelKeys[0] === modelKey) {
      return current;
    }

    if (loadedCount > 0) await this.runLms(["unload", "--all"]);
    await this.runLms(["load", "--yes", modelKey], LOAD_TIMEOUT_MS);
    const result = await this.listModels();
    if (!result.loadedModelKeys.includes(modelKey)) {
      throw new ModelRuntimeError("요청한 모델이 로드되지 않았습니다.", "FAILED");
    }
    return result;
  }

  async *streamChat(
    messages: ChatMessage[],
    signal: AbortSignal,
    requestedModel?: string,
    options?: ChatOptions,
  ): AsyncIterable<ChatDelta> {
    // 선택 모델이 없으면 현재 활성 모델을 조회한 뒤 채팅 완성 요청을 연다.
    const model = requestedModel ?? (await this.getLoadedModel(signal));
    const startTime = performance.now();
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          ...(options?.systemPrompt.trim()
            ? [{ role: "system" as const, content: options.systemPrompt.trim() }]
            : []),
          ...messages.map(({ role, content }) => ({ role, content })),
        ],
        stream: true,
        stream_options: { include_usage: true },
        ...(options
          ? {
              temperature: options.temperature,
              max_tokens: options.maxTokens,
              reasoning_effort: options.enableThinking ? "medium" : "none",
              chat_template_kwargs: {
                enable_thinking: options.enableThinking,
              },
            }
          : {}),
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`LM Studio 요청에 실패했습니다 (HTTP ${response.status}).`);
    }
    if (!response.body) {
      throw new Error("LM Studio가 빈 응답 스트림을 반환했습니다.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const tagParser = new ReasoningTagParser();
    let completionTokens: number | undefined;
    let generatedTextLength = 0;
    let streamCompleted = false;

    const parseLine = (line: string): ChatDelta[] => {
      // 표준 reasoning 필드는 그대로 분리하고, content의 인라인 추론 태그는 파서로 분리한다.
      if (!line.startsWith("data:")) return [];
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") return [];

      let chunk: LMStudioChunk;
      try {
        chunk = JSON.parse(payload) as LMStudioChunk;
      } catch {
        throw new Error("LM Studio가 잘못된 스트리밍 응답을 보냈습니다.");
      }

      const delta = chunk.choices?.[0]?.delta;
      const deltas: ChatDelta[] = [];
      if (
        typeof chunk.usage?.completion_tokens === "number" &&
        Number.isSafeInteger(chunk.usage.completion_tokens) &&
        chunk.usage.completion_tokens >= 0 &&
        chunk.usage.completion_tokens <= MAX_COMPLETION_TOKENS
      ) {
        completionTokens = chunk.usage.completion_tokens;
      }
      const reasoning = delta?.reasoning_content || delta?.reasoning;
      if (typeof reasoning === "string" && reasoning) {
        generatedTextLength += reasoning.length;
        if (generatedTextLength > MAX_GENERATED_TEXT_LENGTH) {
          throw new Error("LM Studio 스트리밍 응답 길이가 제한을 초과했습니다.");
        }
        deltas.push({ type: "reasoning", text: reasoning });
      }
      if (typeof delta?.content === "string" && delta.content) {
        const parsed = tagParser.feed(delta.content);
        generatedTextLength += parsed.reduce((total, item) => total + item.text.length, 0);
        if (generatedTextLength > MAX_GENERATED_TEXT_LENGTH) {
          throw new Error("LM Studio 스트리밍 응답 길이가 제한을 초과했습니다.");
        }
        deltas.push(...parsed);
      }
      return deltas;
    };

    try {
      while (true) {
        if (performance.now() - startTime > STREAM_TIMEOUT_MS) {
          throw new Error("LM Studio 스트림이 제한 시간을 초과했습니다.");
        }
        const { done, value } = await readWithTimeout(reader);
        buffer += decoder.decode(value, { stream: !done });

        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, "");
          if (line.length > MAX_LINE_LENGTH) {
            throw new Error("LM Studio 스트리밍 응답이 너무 큽니다.");
          }
          const deltas = parseLine(line);
          buffer = buffer.slice(newline + 1);
          yield* deltas;
          newline = buffer.indexOf("\n");
        }

        if (buffer.length > MAX_LINE_LENGTH) {
          throw new Error("LM Studio 스트리밍 응답이 너무 큽니다.");
        }
        if (generatedTextLength > MAX_GENERATED_TEXT_LENGTH) {
          throw new Error("LM Studio 스트리밍 응답 길이가 제한을 초과했습니다.");
        }

        if (done) break;
      }

      if (buffer) {
        const finalLine = buffer.replace(/\r$/, "");
        if (finalLine.length > MAX_LINE_LENGTH) {
          throw new Error("LM Studio 스트리밍 응답이 너무 큽니다.");
        }
        yield* parseLine(finalLine);
      }
      const flushed = tagParser.flush();
      generatedTextLength += flushed.reduce((total, item) => total + item.text.length, 0);
      if (generatedTextLength > MAX_GENERATED_TEXT_LENGTH) {
        throw new Error("LM Studio 스트리밍 응답 길이가 제한을 초과했습니다.");
      }
      yield* flushed;
      const totalDurationMs = Math.max(1, performance.now() - startTime);
      const fallbackTokens = Math.max(0, Math.ceil(generatedTextLength / 4));
      const finalTokens = completionTokens ?? fallbackTokens;
      const tokensPerSecond = finalTokens / (totalDurationMs / 1000);
      if (!Number.isFinite(tokensPerSecond)) {
        throw new Error("LM Studio 응답 통계를 계산하지 못했습니다.");
      }
      streamCompleted = true;
      yield {
        type: "meta",
        metrics: {
          totalDurationMs,
          completionTokens: finalTokens,
          tokensPerSecond,
        },
      };
    } finally {
      if (!streamCompleted) {
        await reader.cancel();
      }
      reader.releaseLock();
    }
  }

  private async getLoadedModel(signal: AbortSignal): Promise<string> {
    const response = await fetch(`${this.baseUrl}/models`, { signal });
    if (!response.ok) {
      throw new Error(
        `${this.baseUrl}의 LM Studio에 연결하지 못했습니다 (HTTP ${response.status}).`,
      );
    }

    const models = (await response.json()) as LMStudioModels;
    const model = models.data?.[0]?.id;
    if (!model) {
      throw new Error("LM Studio에 로드된 모델이 없습니다. 모델을 로드한 뒤 다시 시도하세요.");
    }
    return model;
  }
}
