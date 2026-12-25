import type { ChatOptions, LocalModel } from "./chat";

/** 단일 모델 실행이 UI에 표시할 수 있는 진행 상태다. */
export type BenchmarkStatus =
  | "대기 중"
  | "모델 로딩 중"
  | "생성 중"
  | "완료"
  | "오류"
  | "중단됨";

export interface BenchmarkResult {
  // 모델별 스트리밍 본문, 추론과 성능 지표를 한 카드에 모은다.
  model: LocalModel;
  status: BenchmarkStatus;
  content: string;
  reasoning: string;
  thinkingDurationMs?: number;
  thinkingStartedAt?: number | null;
  totalDurationMs?: number;
  completionTokens?: number;
  tokensPerSecond?: number;
  error?: string;
}

export interface BenchmarkPreset {
  name: string;
  prompt: string;
}

/** 벤치마크 화면에서 유지하는 입력과 결과 상태다. */
export interface BenchmarkState {
  systemPrompt: string;
  prompt: string;
  selectedKeys: string[];
  results: BenchmarkResult[];
}

/** 실행 시작 시 고정되는 프롬프트와 생성 설정의 스냅샷이다. */
export interface BenchmarkExecution {
  systemPrompt: string;
  prompt: string;
  options: ChatOptions;
}

export interface BenchmarkHistoryEntry {
  id: string;
  createdAt: string;
  execution: BenchmarkExecution;
  selectedKeys: string[];
  results: BenchmarkResult[];
}
