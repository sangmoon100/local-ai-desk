# Local AI Desk 아키텍처 및 데이터 흐름

## 1. 프로젝트 아키텍처

```mermaid
flowchart TD
    Browser["사용자 브라우저"]

    subgraph Client["프론트엔드 (React / Vite)"]
        App["App / WorkspaceTabs"]
        Chat["채팅 화면과 Hook"]
        Benchmark["벤치마크 화면과 Hook"]
        Api["API / SSE 클라이언트"]
        BrowserStore["localStorage (벤치마크 기록)"]
    end

    subgraph Server["로컬 브릿지 (Fastify)"]
        Guard["Host / Origin 검증"]
        Routes["API 라우트"]
        Lock["SwitchLock"]
        Providers["LLMProvider 어댑터"]
        SessionStore["SessionStore"]
    end

    subgraph Runtime["로컬 런타임과 저장소"]
        LM["LM Studio"]
        Ollama["Ollama"]
        Json["data/sessions.json"]
    end

    Browser --> App
    App --> Chat
    App --> Benchmark
    Chat --> Api
    Benchmark --> Api
    Benchmark --> BrowserStore
    Api -->|"HTTP / SSE"| Guard
    Guard --> Routes
    Routes --> Lock
    Routes --> Providers
    Routes --> SessionStore
    Providers --> LM
    Providers --> Ollama
    SessionStore --> Json
```

- 브라우저는 채팅과 벤치마크를 전환하며 공통 API 계층으로 모델·채팅·세션 요청을 보낸다.
- Fastify는 로컬 Host/Origin 검증 후 라우트를 실행하고, 모델 전환은 공유 `SwitchLock`으로 직렬화한다.
- 런타임 제어는 `LLMProvider` 뒤에서 LM Studio와 Ollama로 분리되며, 대화 세션만 `data/sessions.json`에 저장된다.

## 2. 데이터 및 API 처리 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant UI as React UI / Hook
    participant API as Vite Proxy / API Client
    participant Fastify as Fastify Routes
    participant Guard as Lock / Input Guard
    participant Provider as LLMProvider
    participant Runtime as LM Studio / Ollama
    participant Store as SessionStore / JSON

    User->>UI: 모델 또는 세션 선택
    UI->>API: GET /api/models
    API->>Fastify: 모델 목록 요청
    Fastify->>Provider: listModels
    Provider->>Runtime: CLI / REST 조회
    Runtime-->>UI: 모델과 로드 상태

    User->>UI: 모델 전환
    UI->>API: POST /api/models/switch
    API->>Fastify: provider + modelKey
    Fastify->>Guard: Lock 획득과 검증
    alt 전환 가능
        Guard->>Provider: switchModel
        Provider->>Runtime: 기존 언로드 / 신규 로드
        Runtime-->>UI: 변경된 모델 목록
    else 중복 전환
        Guard-->>UI: 409 오류
    end

    User->>UI: 메시지 또는 벤치마크 실행
    UI->>API: POST /api/chat
    API->>Fastify: 메시지 + 옵션 + 모델
    Fastify->>Guard: 요청 검증 / 전환 상태 확인
    Guard->>Provider: streamChat
    Provider->>Runtime: 스트리밍 생성 요청
    loop SSE 스트림
        Runtime-->>Provider: 추론 / 본문 / usage
        Provider-->>UI: SSE delta / meta
    end
    alt 클라이언트 중단
        UI-->>Provider: AbortController 취소
    end

    UI->>API: POST /api/sessions
    API->>Fastify: 채팅 세션
    Fastify->>Store: save
    Store-->>UI: 저장된 세션

    note over UI: 벤치마크는 모델 전환과 /api/chat을 순차 재사용
    note over UI: 최근 완료 기록은 브라우저 localStorage에 보관
```

- 개발 환경에서 Vite는 `/api` 요청을 Fastify로 프록시하고, 프로덕션에서는 Fastify가 `client/dist`와 API를 함께 제공한다.
- 채팅 스트림은 `token`, `reasoning`, `meta` SSE 이벤트로 분리되며, 클라이언트 연결 중단 시 업스트림 생성 요청도 취소된다.
- 세션은 서버의 로컬 JSON에, 벤치마크 기록은 브라우저 `localStorage`에 저장되어 서로 다른 생명주기를 가진다.
