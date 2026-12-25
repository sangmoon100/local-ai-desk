import type { BenchmarkResult } from "../types/benchmark";
import type { ChatOptions, LocalModel, ProviderId } from "../types/chat";

/** 비교 목적에 따라 서로 다른 능력을 확인하는 기본 테스트 프롬프트다. */
export const BENCHMARK_PRESETS = [
  {
    name: "한국어 요약",
    prompt:
      "다음 내용을 자연스러운 한국어로 세 문장 이내로 요약해 주세요: 인공지능은 반복 작업을 줄이고 인간의 판단을 보조하지만, 결과는 반드시 검증해야 합니다.",
  },
  {
    name: "코딩 문제",
    prompt:
      "TypeScript로 배열의 중복 값을 제거하면서 원래 순서를 유지하는 제네릭 함수를 작성하고, 핵심 판단을 짧게 설명해 주세요.",
  },
  {
    name: "추론 문제",
    prompt:
      "상자 A에는 사과 3개, 상자 B에는 사과 5개가 있습니다. A에서 B로 사과 2개를 옮긴 뒤, 두 상자의 사과 수 차이는 얼마인지 단계별로 설명해 주세요.",
  },
] as const;

/** 런타임 식별자를 사용자에게 표시할 이름으로 변환한다. */
export const PROVIDER_LABELS: Record<ProviderId, string> = {
  lmstudio: "LM Studio",
  ollama: "Ollama",
};

/** Provider별 동일 모델 키 충돌을 막는 UI·목록용 복합 식별자를 만든다. */
export function modelIdentity(model: LocalModel): string {
  return `${model.provider}:${model.modelKey}`;
}

/** 실행 조건과 모델별 성능·응답을 복사 가능한 Markdown 리포트로 만든다. */
export function createBenchmarkReport(
  systemPrompt: string,
  prompt: string,
  results: BenchmarkResult[],
  options?: ChatOptions,
): string {
  const tableRows = results.map((result) => {
    const duration =
      result.totalDurationMs === undefined ? "-" : `${(result.totalDurationMs / 1000).toFixed(1)}초`;
    const speed =
      result.tokensPerSecond === undefined ? "-" : `${result.tokensPerSecond.toFixed(1)} tok/s`;
    const tokens = result.completionTokens ?? "-";
    const thinking =
      result.thinkingDurationMs === undefined
        ? "-"
        : `${(result.thinkingDurationMs / 1000).toFixed(1)}초`;
    return `| ${PROVIDER_LABELS[result.model.provider]} | ${escapeCell(result.model.displayName)} | ${duration} | ${speed} | ${tokens} | ${thinking} | ${escapeCell(result.status)} |`;
  });

  const responses = results
    .map(
      (result) =>
        [
          `## ${PROVIDER_LABELS[result.model.provider]} · ${result.model.displayName}`,
          "",
          result.reasoning ? `### 추론 과정\n\n${result.reasoning}` : "",
          result.content ? `### 최종 응답\n\n${result.content}` : "",
          result.error ? `### 오류\n\n${result.error}` : "",
          !result.content && !result.error ? "### 최종 응답\n\n_응답이 없습니다._" : "",
          "",
        ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n"),
    )
    .join("\n");

  return [
    "# Local AI Desk 벤치마크 리포트",
    "",
    "## 시스템 프롬프트",
    "",
    systemPrompt.trim() || "_설정하지 않음_",
    "",
    "## 테스트 프롬프트",
    "",
    prompt.trim(),
    "",
    "## 공통 생성 설정",
    "",
    `- Temperature: ${options?.temperature.toFixed(1) ?? "-"}`,
    `- Max Tokens: ${options?.maxTokens ?? "-"}`,
    `- 추론 모드: ${options?.enableThinking ? "켜짐" : "꺼짐"}`,
    "",
    "## 성능 비교",
    "",
    "| 런타임 | 모델 | 소요 시간 | 생성 속도 | 출력 토큰 | 추론 시간 | 상태 |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    ...tableRows,
    "",
    "## 모델별 응답",
    "",
    responses,
  ].join("\n");
}

/** Markdown 표 구분 문자를 이스케이프해 모델 이름이나 상태가 열을 깨지 않게 한다. */
function escapeCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}
