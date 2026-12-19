export type MessageRole = "user" | "assistant";

/** 채팅 화면과 로컬 저장소가 공유하는 단일 메시지 구조다. */
export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  /** 모델의 추론(생각 근거) 원문이다. 추론이 없는 응답에는 없다. */
  reasoning?: string;
  /** 첫 추론 토큰부터 본문 시작(또는 종료)까지의 경과 시간(ms)이다. */
  thinkingDurationMs?: number;
  /** 요청 전송부터 스트림 완료까지의 총 소요 시간(ms)이다. */
  totalDurationMs?: number;
  /** 완료 응답에서 생성된 총 토큰 수다. */
  completionTokens?: number;
  /** 완료 응답의 초당 토큰 생성 속도다. */
  tokensPerSecond?: number;
}

/** 대화 세션의 메타데이터와 메시지 목록을 나타낸다. */
export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

/** 모델 키의 출처를 구분하기 위해 지원 런타임을 명시적으로 식별한다. */
export type ProviderId = "lmstudio" | "ollama";

/** 다음 채팅 요청에 적용할 생성 설정이다. */
export interface ChatOptions {
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  enableThinking: boolean;
}

/** 서버가 반환하는 설치 모델 정보다. */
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

/** 설치 모델 전체와 현재 메모리에 로드된 모델 상태를 나타낸다. */
export interface ModelCatalog {
  models: LocalModel[];
  loadedModelKeys: string[];
  switching?: boolean;
}
