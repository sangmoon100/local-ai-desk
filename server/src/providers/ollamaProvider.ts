import type { ChatMessage } from "../types/chat";
import {
  ModelRuntimeError,
  type ChatDelta,
  type ChatOptions,
  type LLMProvider,
  type LocalModel,
  type ModelCatalog,
} from "./llmProvider";
import { ReasoningTagParser } from "./reasoningParser";

const REQUEST_TIMEOUT_MS = 30_000;
const LOAD_TIMEOUT_MS = 5 * 60_000;
const MAX_LINE_LENGTH = 1024 * 1024;
const MAX_GENERATED_TEXT_LENGTH = 1024 * 1024;
const MAX_COMPLETION_TOKENS = 1_000_000;
const STREAM_IDLE_TIMEOUT_MS = 30_000;
const STREAM_TIMEOUT_MS = 10 * 60_000;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;
const MAX_GENERATE_RESPONSE_BYTES = 256 * 1024;
const MAX_MODELS = 5000;

interface OllamaModel {
  name?: unknown;
  model?: unknown;
  size?: unknown;
  details?: {
    family?: unknown;
    parameter_size?: unknown;
    quantization_level?: unknown;
  };
}

interface OpenAIChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
    };
  }>;
  usage?: { completion_tokens?: number };
}

/** Ollama 스트림이 유휴 상태로 멈추면 Reader를 취소하고 오류로 전환한다. */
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
          reject(new Error("Ollama 스트림 응답이 시간 초과되었습니다."));
        }, STREAM_IDLE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/** 비스트리밍 응답을 합치되 서버 응답 크기가 상한을 넘으면 즉시 중단한다. */
async function readLimitedBody(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Ollama 응답 크기가 허용 범위를 초과했습니다.");
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(merged);
  } finally {
    reader.releaseLock();
  }
}

/** 크기 제한 본문을 JSON으로 파싱해 대형 목록 응답의 메모리 사용을 통제한다. */
async function readLimitedJson(response: Response, maxBytes: number): Promise<unknown> {
  return JSON.parse(await readLimitedBody(response, maxBytes));
}

/** Ollama의 목록·로드 API와 OpenAI 호환 스트리밍을 공통 Provider 계약으로 변환한다. */
export class OllamaProvider implements LLMProvider {
  readonly id = "ollama" as const;
  private readonly baseUrl: string;

  constructor(baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  /** Ollama 서버가 꺼져 있어도 빈 카탈로그를 반환해 다른 런타임 사용을 막지 않는다. */
  async listModels(): Promise<ModelCatalog> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return { models: [], loadedModelKeys: [] };
      const installed = (await readLimitedJson(response, MAX_CATALOG_BYTES)) as {
        models?: OllamaModel[];
      };
      if (!Array.isArray(installed.models)) return { models: [], loadedModelKeys: [] };
      if (installed.models.length > MAX_MODELS) return { models: [], loadedModelKeys: [] };

      let loadedNames: string[] = [];
      try {
        const ps = await fetch(`${this.baseUrl}/api/ps`, {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (ps.ok) {
          const loaded = (await readLimitedJson(ps, MAX_CATALOG_BYTES)) as {
            models?: OllamaModel[];
          };
          if (Array.isArray(loaded.models)) {
            loadedNames = loaded.models
              .map((model) => (typeof model.model === "string" ? model.model : model.name))
              .filter(
                (name): name is string =>
                  typeof name === "string" && name.length > 0 && name.length <= 1000,
              )
              .slice(0, MAX_MODELS);
          }
        }
      } catch {
        // 설치 목록은 유지하고 로드 상태만 비어 있는 것으로 처리한다.
      }

      const loaded = new Set(loadedNames);
      const models: LocalModel[] = installed.models.flatMap((model) => {
        const modelKey =
          typeof model.model === "string"
            ? model.model
            : typeof model.name === "string"
              ? model.name
              : null;
        if (!modelKey || modelKey.length > 1000) return [];
        const details = model.details;
        return [{
          provider: "ollama" as const,
          modelKey,
          displayName: typeof model.name === "string" ? model.name : modelKey,
          publisher: typeof details?.family === "string" ? details.family : null,
          sizeBytes: typeof model.size === "number" ? model.size : null,
          paramsString: typeof details?.parameter_size === "string" ? details.parameter_size : null,
          quantization:
            typeof details?.quantization_level === "string" ? details.quantization_level : null,
          loaded: loaded.has(modelKey),
        }];
      });
      return {
        models,
        loadedModelKeys: models.filter((model) => model.loaded).map((model) => model.modelKey),
      };
    } catch {
      return { models: [], loadedModelKeys: [] };
    }
  }

  /** 로드 중인 모델을 해제한 뒤 선택 모델을 Ollama 메모리에 10분간 프리로드한다. */
  async switchModel(modelKey: string): Promise<ModelCatalog> {
    const current = await this.listModels();
    if (!current.models.some((model) => model.modelKey === modelKey)) {
      throw new ModelRuntimeError("Ollama에 설치되지 않은 모델입니다.", "NOT_FOUND");
    }

    for (const loadedKey of current.loadedModelKeys) {
      await this.generate({ model: loadedKey, keep_alive: 0 });
    }
    await this.generate({ model: modelKey, keep_alive: "10m" });

    const result = await this.listModels();
    if (!result.loadedModelKeys.includes(modelKey)) {
      throw new ModelRuntimeError("요청한 Ollama 모델이 로드되지 않았습니다.", "FAILED");
    }
    return result;
  }

  async *streamChat(
    messages: ChatMessage[],
    signal: AbortSignal,
    requestedModel?: string,
    options?: ChatOptions,
  ): AsyncIterable<ChatDelta> {
    // 요청 모델이 없으면 Ollama에 현재 로드된 첫 모델이 있음을 확인한 뒤 사용한다.
    const model = requestedModel ?? (await this.listModels()).loadedModelKeys[0];
    if (!model) {
      throw new ModelRuntimeError("Ollama에 로드된 모델이 없습니다. 모델을 먼저 선택하세요.", "UNAVAILABLE");
    }

    const startTime = performance.now();
    const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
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
              think: options.enableThinking,
            }
          : {}),
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(STREAM_TIMEOUT_MS)]),
    });

    if (!response.ok) {
      throw new Error(`Ollama 요청에 실패했습니다 (HTTP ${response.status}).`);
    }
    if (!response.body) {
      throw new Error("Ollama가 빈 응답 스트림을 반환했습니다.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const tagParser = new ReasoningTagParser();
    let buffer = "";
    let completionTokens: number | undefined;
    let generatedTextLength = 0;
    let streamCompleted = false;

    const parseLine = (line: string): ChatDelta[] => {
      // OpenAI 호환 SSE에서 본문·추론·usage를 각각 공통 델타 형식으로 변환한다.
      if (!line.startsWith("data:")) return [];
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") return [];

      let chunk: OpenAIChunk;
      try {
        chunk = JSON.parse(payload) as OpenAIChunk;
      } catch {
        throw new Error("Ollama가 잘못된 스트리밍 응답을 보냈습니다.");
      }
      if (
        typeof chunk.usage?.completion_tokens === "number" &&
        Number.isSafeInteger(chunk.usage.completion_tokens) &&
        chunk.usage.completion_tokens >= 0 &&
        chunk.usage.completion_tokens <= MAX_COMPLETION_TOKENS
      ) {
        completionTokens = chunk.usage.completion_tokens;
      }

      const delta = chunk.choices?.[0]?.delta;
      const result: ChatDelta[] = [];
      const reasoning = delta?.reasoning_content || delta?.reasoning;
      if (typeof reasoning === "string" && reasoning) {
        generatedTextLength += reasoning.length;
        result.push({ type: "reasoning", text: reasoning });
      }
      if (typeof delta?.content === "string" && delta.content) {
        const parsed = tagParser.feed(delta.content);
        generatedTextLength += parsed.reduce((total, item) => total + item.text.length, 0);
        result.push(...parsed);
      }
      if (generatedTextLength > MAX_GENERATED_TEXT_LENGTH) {
        throw new Error("Ollama 스트리밍 응답 길이가 제한을 초과했습니다.");
      }
      return result;
    };

    try {
      while (true) {
        if (performance.now() - startTime > STREAM_TIMEOUT_MS) {
          throw new Error("Ollama 스트림이 제한 시간을 초과했습니다.");
        }
        const { done, value } = await readWithTimeout(reader);
        buffer += decoder.decode(value, { stream: !done });

        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, "");
          if (line.length > MAX_LINE_LENGTH) {
            throw new Error("Ollama 스트리밍 응답이 너무 큽니다.");
          }
          yield* parseLine(line);
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
        if (buffer.length > MAX_LINE_LENGTH) {
          throw new Error("Ollama 스트리밍 응답이 너무 큽니다.");
        }
        if (done) break;
      }

      if (buffer) yield* parseLine(buffer.replace(/\r$/, ""));
      const flushed = tagParser.flush();
      generatedTextLength += flushed.reduce((total, item) => total + item.text.length, 0);
      yield* flushed;
      const totalDurationMs = Math.max(1, performance.now() - startTime);
      const finalTokens = completionTokens ?? Math.max(0, Math.ceil(generatedTextLength / 4));
      const tokensPerSecond = finalTokens / (totalDurationMs / 1000);
      if (!Number.isFinite(tokensPerSecond)) {
        throw new Error("Ollama 응답 통계를 계산하지 못했습니다.");
      }
      streamCompleted = true;
      yield {
        type: "meta",
        metrics: { totalDurationMs, completionTokens: finalTokens, tokensPerSecond },
      };
    } finally {
      if (!streamCompleted) await reader.cancel();
      reader.releaseLock();
    }
  }

  /** 모델 언로드 또는 프리로드를 keep_alive 값과 함께 요청한다. */
  private async generate(body: { model: string; keep_alive: number | string }): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(LOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new ModelRuntimeError(`Ollama 모델 전환에 실패했습니다 (HTTP ${response.status}).`, "FAILED");
    }
    await readLimitedBody(response, MAX_GENERATE_RESPONSE_BYTES);
  }
}
