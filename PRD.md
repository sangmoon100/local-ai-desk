# PRD.md — local-ai-desk (Local AI Desk)

## 1. 프로젝트 개요 (Overview)
- **프로젝트명:** `local-ai-desk` (UI 표기: **Local AI Desk**)
- **목적:** 로컬 PC에서 구동되는 LM Studio 및 Ollama 런타임을 백엔드로 연결하여, 웹 브라우저에서 ChatGPT와 유사한 UX로 대화하고 모델을 실시간 전환할 수 있는 개인용 로컬 AI 워크스페이스 구축
- **타겟 사용자:** 로컬 LLM을 다수 보유하고 있으며, 데스크톱 앱이나 터미널을 직접 조작하지 않고 웹 UI에서 모델 스위칭·스트리밍 대화·추론 제어까지 한 번에 처리하려는 개발자
- **핵심 가치:**
  - 외부 API 비용 및 데이터 유출 없는 완전 로컬 AI 챗 환경
  - 런타임 어댑터 패턴(`LLMProvider`)을 통해 웹 드롭다운 선택만으로 백그라운드 CLI/API를 호출해 VRAM 모델을 자동 전환하는 동적 모델 스위칭

---

## 2. 기술 스택 및 아키텍처 (Tech Stack & Architecture)

### 2.1 기술 스택
- **Frontend:** `Vite`, `React`, `TypeScript`, `Tailwind CSS`, `Lucide React`, `react-markdown`, `remark-gfm`
- **Backend Bridge:** `Node.js`, `Fastify`, `@fastify/cors`, `TypeScript` (`tsx`)
  - 브라우저에서 직접 실행할 수 없는 OS 로컬 CLI(`lms` 등) 제어 및 OpenAI 호환 API 스트리밍(`SSE`) 중계 담당
- **LLM Runtime (Provider 구조):**
  - **1차 지원 (Primary):** `LM Studio` (`http://localhost:1234/v1` + `lms` CLI)
  - **통합 지원:** `LM Studio` (`lms` CLI + OpenAI 호환 API), `Ollama` (`/api/tags`, `/api/ps`, `/api/generate`, OpenAI 호환 `/v1/chat/completions`)
- **Data Storage:** 로컬 JSON 파일(`data/sessions.json`) 기반 대화 세션 영구 저장

### 2.2 시스템 흐름
```text
[React Web UI (Vite)]
   │  ├─ GET  /api/models        ──▶ Provider.listModels() (`lms ls/ps` 등)
   │  ├─ POST /api/models/switch ──▶ Provider.switchModel() (언로드 후 선택 모델 로드)
   │  ├─ GET/POST/DELETE /api/sessions ──▶ Local JSON (`data/sessions.json`) CRUD
   │  └─ POST /api/chat          ──▶ Provider.streamChat() (SSE 스트리밍 중계)
   ▼
[Fastify Local Bridge Server]
   └── [Providers: LMStudioProvider / OllamaProvider]
```

### 2.3 디렉토리 구조
```text
local-ai-desk/
├── client/                  # Vite + React + TypeScript 프론트엔드
│   └── src/
│       ├── components/      # Sidebar, ChatArea, MessageBubble, ModelSelector, ReasoningAccordion
│       ├── types/           # ChatSession, Message, LocalModel 타입 정의
│       └── App.tsx
├── server/                  # Fastify 로컬 브릿지 백엔드
│   ├── providers/           # llmProvider.ts, lmStudioProvider.ts, ollamaProvider.ts
│   ├── routes/              # chat.ts, models.ts, sessions.ts (Fastify Plugin 형태 등록)
│   └── index.ts
├── data/                    # 로컬 저장소 (Git 제외: sessions.json)
├── PRD.md                   # 본 제품 요구사항 명세서
└── AGENTS.md                # AI 코딩 에이전트 작업 지침서
```

---

## 3. 단계별 개발 로드맵 및 완료 기준 (Roadmap & DoD)

### Phase 1: 핵심 챗 UI 및 실시간 스트리밍 (MVP)
- **레이아웃:** ChatGPT 스타일 2단 레이아웃 (좌측 대화 세션 사이드바 + 우측 메인 채팅 영역, 상단 로고 `Local AI Desk`)
- **세션 관리:** 새 채팅 생성(`New Chat`), 세션 목록 조회, 세션 전환, 세션 삭제, 첫 질문 기반 세션 제목 자동 생성
- **스트리밍 응답:** `LMStudioProvider`를 통한 `/v1/chat/completions` (`stream: true`) 실시간 토큰 스트리밍 및 **중단(Stop Generating)** 버튼 지원 (`reply.raw` 기반 SSE 전송 및 클라이언트 연결 종료 시 `AbortController` 연동)
- **메시지 렌더링:** 마크다운 표·리스트 렌더링, 코드 블록 언어 표시 및 원클릭 **복사(Copy)** 버튼
- **완료 기준(DoD):** LM Studio에 수동 로드된 모델과 끊김 없이 스트리밍 대화가 가능하며, 새로고침 후에도 대화 내역이 유지됨

### Phase 2: Provider 기반 동적 모델 스위칭 (`LMStudioProvider` 우선)
- **모델 목록 조회 (`GET /api/models`):** `lms ls --json` 및 `lms ps --json`을 파싱하여 설치된 전체 LLM 목록(모델 키, 용량/양자화, 제공자 태그)과 현재 메모리에 로드된 활성 모델 반환
- **상단 모델 셀렉터 UI:** 채팅창 상단 헤더에 모델 선택 드롭다운 배치 및 현재 활성 모델 상태 뱃지 표시
- **모델 핫스왑 (`POST /api/models/switch`):**
  - 다른 모델 선택 시 기존 로드 모델을 `lms unload --all`로 해제 후 선택 모델을 `lms load <modelKey>`로 로드
  - 모델 로딩 중 입력창 비활성화 및 로딩 상태 UI 표시, 중복 클릭 방지를 위한 서버 단 Lock 적용
- **완료 기준(DoD):** 웹 드롭다운에서 모델을 변경하면 LM Studio VRAM 모델이 실제로 교체되고 즉시 새 모델로 채팅 가능

### Phase 3: 파워유저 기능 (추론 UI & 파라미터 제어)
- **다중 런타임 모델 통합:** `/api/models`에서 LM Studio와 Ollama 설치·로드 모델을 합쳐 표시하고, 요청의 `provider`에 따라 모델 전환·채팅을 해당 어댑터로 라우팅한다
- **Ollama 지원:** Ollama 서버가 꺼져 있으면 빈 목록으로 격리하며, `switchModel`은 기존 로드 모델 언로드 후 선택 모델을 10분간 프리로드한다
- **추론(Reasoning/Thinking) 아코디언 UI:** `reasoning_content` 또는 `<|channel>thought` / `<think>` 태그를 파싱하여 본문과 분리된 **접기/펴기(Thinking Process)** 박스로 표시
- **채팅 설정 드로어(Drawer):** `System Prompt` 프리셋, `Temperature`, `Max Tokens`, `Enable Thinking` 토글 제어
- **완료 기준(DoD):** 추론 토큰이 본문 답변을 오염시키지 않고 접힘 상태로 깔끔히 분리되며, 파라미터 조정이 실제 API 요청에 반영됨
- **추론 분리·시간 측정 상세(구현됨):**
  - `/api/chat` SSE는 본문 델타를 `{ "token" }`, 추론 델타를 `{ "reasoning" }` 이벤트로 구분해 전송하며, `delta.reasoning_content`/`delta.reasoning` 필드와 `<think>`, `<|channel>thought ... <channel|>` 인라인 태그(청크 경계 포함)를 모두 지원
  - 어시스턴트 메시지는 `reasoning?`(추론 원문)과 `thinkingDurationMs?`(첫 추론 토큰~본문 시작/종료)를 가지며 `data/sessions.json`에 보존
  - UI: 추론 중 `생각하는 중... (N초)` 실시간 카운터, 완료 후 기본 접힘 `N초 동안 생각함`, 클릭 시 추론 근거 표시, 추론 없는 응답에는 미표시
  - 채팅 설정 드로어는 시스템 프롬프트 프리셋 3종(기본 어시스턴트, 시니어 코드 리뷰어, 기술 문서 번역가)과 직접 편집, `Temperature` 0.0~1.5, `Max Tokens` 256~8192 슬라이더를 제공
  - 입력창의 `추론 모드` 토글 기본값은 Off이며, Off 상태 요청에는 `reasoning_effort: "none"`과 `chat_template_kwargs.enable_thinking: false`를 포함해 추론 토큰 생성을 억제한다
  - `systemPrompt`, `temperature`, `maxTokens`, `enableThinking`은 `/api/chat`의 `options`로 전달해 Provider가 실제 LM Studio 요청 본문에 반영한다
  - `/v1/chat/completions` 요청에 `stream_options.include_usage: true`를 포함하고, 마지막 SSE `meta` 이벤트로 총 소요 시간(`totalDurationMs`), 생성 토큰 수(`completionTokens`), 초당 토큰 수(`tokensPerSecond`)를 전달한다
  - 런타임이 `usage.completion_tokens`를 반환하지 않으면 추론·본문 텍스트 길이를 기준으로 토큰 수를 추정해 통계가 누락되지 않게 한다
  - 완료된 어시스턴트 메시지 하단에 `총 N초 · N 토큰/초 · N 토큰` 성능 배지를 표시하며, 세 항목은 `data/sessions.json`에 영구 보존한다

## Phase 4: 로컬 모델 A/B 벤치마크 & 프롬프트 비교 탭 (`Benchmark Mode`)

### 1. 목적 및 핵심 가치
- 동일한 시스템 프롬프트와 테스트 질문을 여러 로컬 모델(`LM Studio` / `Ollama`)에 순차 실행하여 **응답 품질, 추론(`Thinking`) 과정, 생성 속도(`tok/s`), 총 소요 시간**을 한 화면에서 객관적으로 비교한다.
- 단일 GPU(VRAM 12GB 등) 환경에서 OOM(메모리 초과)이 발생하지 않도록 **순차 실행 큐(Sequential Execution Queue)** 방식을 기본으로 한다.

### 2. UI 및 사용자 흐름
- **모드 전환 네비게이션:** 상단 헤더에 `[💬 채팅]` | `[⚖️ 벤치마크]` 탭 전환 버튼을 추가한다. (탭 전환 시 기존 채팅 상태는 유지)
- **벤치마크 입력 패널 (상단):**
  - **공통 시스템 프롬프트** 입력창 (접기/펼치기 지원)
  - **테스트 프롬프트** 입력창 + 한국어/코딩/추론 샘플 프리셋 드롭다운(1~2종 기본 제공)
  - **비교 대상 모델 다중 선택 체크박스:** 현재 연결된 `LM Studio` 및 `Ollama`의 사용 가능 모델 목록을 통합 표시 (최소 2개 ~ 최대 4개 선택 권장)
  - `[벤치마크 실행]` 및 `[중단(Abort)]` 버튼
- **비교 결과 그리드 (하단):**
  - 선택한 모델 수에 맞춰 2열(또는 3열) 반응형 카드 그리드로 배치
  - 각 결과 카드 구성:
    1. **헤더:** 런타임 배지(`LM Studio` / `Ollama`) + 모델명 + 실행 상태(`대기 중` / `모델 로딩 중` / `생성 중` / `완료` / `오류`)
    2. **텔레메트리 요약 배지:** `생성 속도(tok/s)`, `총 소요 시간(초)`, `출력 토큰 수`, `추론 시간(Thinking Time)`
    3. 실행 시작 시 공통 `systemPrompt`, `Temperature`, `Max Tokens`를 스냅샷으로 고정해 모든 모델에 동일 적용하고, 결과 영역에 실제 실행 조건을 요약한다
    3. **추론 과정 아코디언:** 기존 채팅창의 `<think>` 분리 컴포넌트 재사용
    4. **최종 응답 본문:** 마크다운 렌더링 + 개별 응답 복사 버튼

### 3. 실행 엔진 및 기술 요구사항
- **순차 실행 큐 (VRAM 보호):**
  - 선택된 모델 리스트를 `for...of` 비동기 큐로 하나씩 순차 실행한다.
  - `LM Studio` 모델 차례가 되면 기존 `LMStudioProvider`의 자동 모델 로드(`lms` CLI 핫스왑)를 수행한 뒤 스트리밍 추론을 시작한다.
  - 한 모델에서 오류가 발생하더라도 전체 벤치마크가 멈추지 않고 해당 카드에만 에러 상태를 표시한 뒤 다음 모델로 진행한다.
- **결과 리포트 내보내기 (경량 기능):**
  - 비교 완료 후 `[마크다운 리포트 복사]` 버튼을 제공하여 프롬프트, 실행 조건, 모델별 지표 테이블(`tok/s`, 소요 시간), 응답 결과를 클립보드에 복사한다.
  - 완료된 결과는 `localStorage`에 최근 15건까지 자동 저장하고, 상단 히스토리에서 불러오기·삭제할 수 있다. 저장 공간 초과 시 오래된 기록부터 제외한다.

### 4. 구현 제약 및 크레딧 절약 가드레일
- 백엔드(`Fastify`) 신규 엔드포인트는 꼭 필요한 경우를 제외하고 추가하지 않으며, 기존 `/api/chat` 스트리밍 및 `/api/models` 인터페이스를 그대로 재사용한다.
- 기존 채팅 컴포넌트(`ThinkingAccordion`, `MarkdownRenderer`, `TelemetryBadge` 등)를 최대한 재사용하여 신규 파일 생성을 최소화한다.

---

## 4. 백엔드 API 명세 요약

| Method | Endpoint | 설명 |
|---|---|---|
| `GET` | `/api/models` | 활성 Provider의 설치 모델 목록 및 현재 로드 상태 조회 |
| `POST` | `/api/models/switch` | `{ modelKey, provider? }` 받아 모델 언로드 후 새 모델 로드 |
| `POST` | `/api/chat` | `{ sessionId, messages, model, options }` SSE 스트리밍 응답 |
| `GET` / `POST` | `/api/sessions` | 대화 세션 목록 조회 및 생성/저장 (`data/sessions.json`) |
| `DELETE` | `/api/sessions/:id` | 특정 대화 세션 삭제 |

---

## 5. 환경 설정 및 제약 사항
- **환경 변수 (`.env`):**
  - `PORT=3001`
  - `LM_STUDIO_BASE_URL=http://localhost:1234/v1`
  - `LMS_CLI_PATH=lms`
  - `OLLAMA_BASE_URL=http://localhost:11434`
  - `CLIENT_ORIGINS=http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:3001,http://localhost:3001`
- **보안:** 로컬 CLI 호출 시 셸 인젝션 방지를 위해 문자열 결합(`exec`) 대신 인자 배열 방식(`execFile` / `spawn`) 사용, `data/` 및 `.env`는 `.gitignore` 처리
- **UI 언어(한국어 현지화):** 프런트엔드의 모든 UI 텍스트(버튼, 플레이스홀더, 빈 화면 안내, 툴팁, 상태 배지, 확인 대화상자, 에러 메시지)와 사용자에게 노출되는 서버 에러 메시지는 자연스러운 한국어로 표기한다. 단, 서비스 로고 타이틀 `Local AI Desk`와 코드 블록의 프로그래밍 언어명은 영문 그대로 유지한다.
