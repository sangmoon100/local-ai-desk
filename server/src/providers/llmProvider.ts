import type { ChatMessage } from "../types/chat";

/** 라우트와 클라이언트가 모델을 라우팅할 때 사용하는 런타임 식별자다. */
export type ProviderId = "lmstudio" | "ollama";

/** 런타임에 설치된 LLM 한 개의 메타데이터와 메모리 로드 여부다. */
export interface LocalModel {
  provider: ProviderId;
  modelKey: string;
  displayName: string;
  publisher: string | null;
  sizeBytes: number | null;
  paramsString: string | null;
  quantization: string | null;
  loaded: boolean;
}

/** 설치 모델 목록과 현재 로드된 모델 키를 함께 표현한다. */
export interface ModelCatalog {
  models: LocalModel[];
  loadedModelKeys: string[];
}

export type ModelRuntimeErrorCode = "UNAVAILABLE" | "NOT_FOUND" | "FAILED";

/** 런타임 CLI/서버 문제를 라우트가 HTTP 상태로 변환할 수 있게 분류한 오류다. */
export class ModelRuntimeError extends Error {
  constructor(
    message: string,
    readonly code: ModelRuntimeErrorCode,
  ) {
    super(message);
    this.name = "ModelRuntimeError";
  }
}

/** 스트림에서 분리된 조각이다. 추론 근거와 일반 답변 본문을 구분한다. */
export interface ChatMetrics {
  totalDurationMs: number;
  completionTokens: number;
  tokensPerSecond: number;
}

export type ChatDelta =
  | { type: "content"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "meta"; metrics: ChatMetrics };

/** 단일 채팅 요청에 적용할 생성 설정이다. */
export interface ChatOptions {
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  enableThinking: boolean;
}

/** 모든 로컬 LLM 엔진 어댑터가 구현해야 하는 런타임 추상화다. */
export interface LLMProvider {
  readonly id?: ProviderId;
  streamChat(
    messages: ChatMessage[],
    signal: AbortSignal,
    model?: string,
    options?: ChatOptions,
  ): AsyncIterable<ChatDelta>;
  listModels(): Promise<ModelCatalog>;
  switchModel(modelKey: string): Promise<ModelCatalog>;
}

/** Fastify 라우트가 Provider ID로 구현체를 안전하게 조회하는 레지스트리다. */
export type LLMProviders = Record<ProviderId, LLMProvider>;
