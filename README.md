# 🖥️ Local AI Desk

> **LM Studio와 Ollama를 하나의 화면에서 사용하는 로컬 LLM 챗 워크스페이스**

Local AI Desk는 외부 API 비용과 대화 데이터 유출 걱정 없이, 로컬 PC에 설치된 오픈소스 모델을 브라우저에서 ChatGPT와 유사한 UX로 사용할 수 있는 풀스택 웹 애플리케이션입니다.

## 주요 기능

- **듀얼 로컬 런타임 통합**
  - `LLMProvider` 어댑터를 통해 LM Studio와 Ollama의 설치 모델을 한곳에서 조회합니다.
  - 요청의 Provider와 모델 키를 함께 식별해 같은 이름의 모델이 여러 런타임에 있어도 올바르게 라우팅합니다.
- **동적 모델 전환**
  - 화면 상단 드롭다운에서 모델을 선택하면 백엔드가 기존 모델을 해제하고 새 모델을 메모리에 로드합니다.
  - LM Studio는 `lms` CLI, Ollama는 로컬 REST API를 사용합니다.
  - 모델 전환 중에는 공유 락으로 중복 로드와 VRAM 충돌을 방지합니다.
- **실시간 스트리밍 채팅**
  - Server-Sent Events(SSE)로 토큰을 실시간 전달합니다.
  - 응답 생성 중단 시 `AbortController`로 업스트림 LLM 요청도 즉시 취소합니다.
- **추론 과정 분리**
  - `reasoning_content`, `reasoning`, `<think>`, `<|channel>thought` 형식을 실시간 파싱해 본문과 추론 내용을 분리합니다.
  - 추론 시간을 표시하는 접기/펼치기 UI를 제공하며, 추론 모드 Off 시 모델에 사고 토큰 억제를 요청합니다.
- **성능 텔레메트리**
  - 응답별 총 소요 시간, 생성 속도(`tok/s`), 생성 토큰 수를 표시합니다.
- **로컬 모델 벤치마크**
  - LM Studio와 Ollama의 최대 4개 모델을 같은 프롬프트로 순차 실행해 VRAM 충돌을 줄이면서 비교합니다.
  - 응답, 추론 시간, 생성 속도와 토큰 수를 카드로 표시하고 Markdown 리포트로 복사합니다.
  - 최근 15개의 완료 실행을 브라우저 로컬 저장소에서 불러오거나 삭제할 수 있습니다.
- **파워유저 설정**
  - System Prompt 프리셋·직접 편집, Temperature, Max Tokens, 추론 모드를 제어할 수 있습니다.
- **로컬 세션 저장**
  - 대화 제목, 메시지, 추론 내용과 성능 지표를 `data/sessions.json`에 저장합니다.
  - 마크다운, GFM 표, 구문 강조 코드 블록과 원클릭 복사를 지원합니다.

## 아키텍처

```text
[React Web UI: Vite + Tailwind CSS]
   │  ├─ GET    /api/models
   │  ├─ POST   /api/models/switch
   │  ├─ GET/POST/DELETE /api/sessions
   │  └─ POST   /api/chat ───────────────▶ SSE 스트리밍
   ▼
[Fastify Local Bridge Server]
   ├── LMStudioProvider ─▶ localhost:1234/v1 + lms CLI
   ├── OllamaProvider   ─▶ localhost:11434 REST + OpenAI 호환 API
   └── SessionStore     ─▶ data/sessions.json
```

| 영역 | 기술 |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS |
| UI | Lucide React, react-markdown, remark-gfm |
| Backend | Node.js, Fastify, TypeScript, `tsx` |
| Storage | 로컬 JSON 파일 |

## 사전 준비

- **Node.js 20 이상**
- 다음 로컬 LLM 런타임 중 하나 이상
  - **LM Studio**: Local Server 활성화 및 `lms` CLI 설치
  - **Ollama**: 백그라운드 서비스 실행

두 런타임을 동시에 사용할 필요는 없습니다. 실행 중인 런타임의 모델만 표시되며, Ollama가 꺼져 있어도 LM Studio 기능은 계속 사용할 수 있습니다.

## 설치

```powershell
git clone <repository-url>
Set-Location local-ai-desk
npm install
Copy-Item .env.example .env
```

`.env` 기본값:

```env
PORT=3001
LM_STUDIO_BASE_URL=http://localhost:1234/v1
LMS_CLI_PATH=lms
OLLAMA_BASE_URL=http://localhost:11434
CLIENT_ORIGINS=http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:3001,http://localhost:3001
```

프론트엔드와 백엔드의 포트를 변경한 경우 `CLIENT_ORIGINS`와 `vite.config.ts`의 개발 프록시 포트도 함께 맞춰야 합니다.

## 개발 서버 실행

```powershell
npm run dev
```

- Frontend: <http://127.0.0.1:5174>
- Backend: <http://127.0.0.1:3001>

Vite는 `/api` 요청을 Fastify 서버로 프록시합니다.

## 빌드 및 실행

```powershell
npm run build
npm start
```

프로덕션 빌드 후에는 Fastify가 `client/dist` 정적 파일과 API를 같은 서버에서 제공합니다.

```text
http://127.0.0.1:3001
```

## 검증

```powershell
npm run typecheck
npm test
npm run build
```

## 프로젝트 구조

```text
local-ai-desk/
├── client/
│   └── src/
│       ├── components/       # 채팅, 모델 선택, 설정, 추론 UI
│       ├── lib/              # API 및 SSE 클라이언트
│       └── types/            # 프런트엔드 타입
├── server/
│   └── src/
│       ├── providers/        # LM Studio/Ollama 어댑터
│       ├── routes/           # chat, models, sessions API
│       ├── runtime/          # 모델 전환 동시성 제어
│       └── storage/          # 로컬 세션 저장소
├── data/                     # 로컬 대화 데이터(Git 제외)
├── PRD.md
├── PRD_LAYOUT.md             # 채팅·벤치마크 화면 레이아웃 명세
└── README.md
```

제품 요구사항은 [PRD.md](PRD.md), 화면 구조는 [PRD_LAYOUT.md](PRD_LAYOUT.md), 로컬 런타임 사용법은 [docs/ai-use/LOCAL_AI_GUIDE.md](docs/ai-use/LOCAL_AI_GUIDE.md)를 참고하세요.

## API 요약

| Method | Endpoint | 설명 |
| --- | --- | --- |
| `GET` | `/api/models` | LM Studio와 Ollama의 설치·로드 모델 조회 |
| `POST` | `/api/models/switch` | 선택한 Provider의 모델 로드 |
| `POST` | `/api/chat` | SSE 채팅 스트리밍 |
| `GET` | `/api/sessions` | 저장된 세션 목록 조회 |
| `POST` | `/api/sessions` | 세션 생성 또는 갱신 |
| `DELETE` | `/api/sessions/:id` | 세션 삭제 |

## 로컬 전용 보안

- 서버는 `127.0.0.1`에만 바인딩됩니다.
- API는 허용된 `Origin`과 로컬 `Host` 요청만 받습니다.
- `lms` 실행은 셸 문자열 조합이 아닌 인자 배열 기반 `execFile`을 사용합니다.
- `.env`와 `data/`는 버전 관리에서 제외합니다.
- 대화 내용은 외부 서버로 전송되지 않으며, 구성된 로컬 런타임에만 전달됩니다.

## 문제 해결

- **LM Studio 모델이 보이지 않는 경우**
  - LM Studio의 Local Server를 실행하고 `lms ls --json` 명령이 동작하는지 확인합니다.
- **Ollama 모델이 보이지 않는 경우**
  - `ollama list`와 `http://localhost:11434/api/tags`가 응답하는지 확인합니다.
- **브라우저에서 403 응답이 발생하는 경우**
  - 접속 주소가 `127.0.0.1` 또는 `localhost`이며 `CLIENT_ORIGINS`에 해당 Origin이 포함되어 있는지 확인합니다.
- **응답 생성이 멈춘 경우**
  - 선택한 모델이 실제로 로드되어 있는지 확인하고, 백엔드 터미널에서 Provider 오류를 확인합니다.

## ⚖️ 로컬 모델 A/B 벤치마크 모드 (Phase 4)

동일한 시스템 프롬프트와 공통 생성 설정(`Temperature`, `Max Tokens`, `Thinking On/Off`) 아래에서 여러 로컬 모델(`LM Studio` / `Ollama`)의 응답 품질과 추론 성능을 객관적으로 비교할 수 있습니다.

- **VRAM 안전 순차 실행 큐(Sequential Queue):** 단일 GPU 환경에서 메모리 초과(OOM)가 발생하지 않도록 선택된 모델을 한 번에 하나씩 자동 로드(`lms` CLI 핫스왑)하며 순차 추론합니다.
- **실시간 텔레메트리 및 결과 그리드:** 모델별 생성 속도(`tok/s`), 총 소요 시간, 출력 토큰 수, 추론(`Thinking`) 시간을 카드 그리드로 나란히 비교합니다.
- **경량 히스토리 및 마크다운 리포트 내보내기:** 최근 실행 기록(`localStorage`, 최대 15건)을 유지하며, 클릭 한 번으로 전체 비교 표와 응답 본문을 마크다운 문서로 복사할 수 있습니다.

---

### 📊 실측 벤치마크 리포트 (로컬 환경 기준)

- **공통 조건:** `Temperature 0.7` | `추론 모드(Thinking): 꺼짐` | 런타임: `LM Studio`
- **비교 모델:** `Gemma 4 12B QAT` vs `Qwen3.5 4B Uncensored HauhauCS Aggressive`

| 테스트 영역 | 프롬프트 요약 | `Gemma 4 12B QAT` | `Qwen3.5 4B` | 결과 및 추론 분석 |
| :--- | :--- | :---: | :---: | :--- |
| **1. 코드 구현** | TypeScript 배열 중복 제거 및 순서 유지 제네릭 함수 | `6.3 tok/s`<br>(`69.6초` / `436 tok`) | `41.7 tok/s`<br>(`3.5초` / `145 tok`) | **속도 약 6.6배 차이.** 둘 다 정확히 동작하나, `Gemma`는 관용적 코드(`[...new Set()]`)와 원리 설명이 우수하고 `Qwen`은 3.5초 만에 빠른 스니펫 제공 |
| **2. 명시적 산술** | 사과 상자 이동 후 개수 차이 단계별 계산 (`3-2` vs `5+2`) | `5.6 tok/s`<br>(`30.3초` / `170 tok`) | `41.8 tok/s`<br>(`4.0초` / `168 tok`) | **출력 토큰 수는 동일(170 vs 168)하나 소요 시간 7.5배 차이.** 둘 다 정답(`6개`) 도출 (`Gemma`는 서술형, `Qwen`은 수식·기호 중심 전개) |
| **3. 논리 제약 함정** | *"세차장이 50m 떨어져 있는데 세차하려면 걸어갈까, 운전할까?"* | `5.9 tok/s`<br>(`76.0초` / `452 tok`) | `43.4 tok/s`<br>(`8.3초` / `359 tok`) | **추론 모드 꺼짐 상태의 한계 노출.** 두 모델 모두 *"차량이 세차장에 이동해야 세차가 성립한다"*는 물리적 제약 조건 추출 실패 (`Gemma`는 걷기 오답, `Qwen`은 운전 정답을 짚었으나 엉뚱한 근거 제시) |

#### 💡 벤치마크 종합 인사이트
1. **속도 vs 설명 밀도 트레이드오프:** 12GB VRAM 환경에서 `Qwen3.5 4B`는 `41~43 tok/s`의 압도적 속도로 단순 코딩·명시적 연산·빠른 요약에 최적이며, `Gemma 4 12B QAT`는 `5.6~6.3 tok/s`로 느리지만 문서화·제약 준수·자연스러운 한국어 서술 완성도가 높음
2. **추론 모드(`Thinking`)의 필요성 검증:** 명시적 수식 문제는 추론 모드 없이도 소형 모델이 정확히 처리하지만, 숨겨진 전제 조건을 세워야 하는 **암묵적 논리·제약 조건 추론**에서는 파라미터 크기와 무관하게 **추론 모드(`Thinking On`)** 활성화가 필수적임
