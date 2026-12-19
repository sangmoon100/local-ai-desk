import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { LMStudioProvider } from "./lmStudioProvider";
import type { ChatMessage } from "../types/chat";
import type { ChatOptions } from "./llmProvider";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const messages: ChatMessage[] = [
  {
    id: "message-1",
    role: "user",
    content: "Hi",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

const options: ChatOptions = {
  systemPrompt: "정확하게 답하세요.",
  temperature: 0.7,
  maxTokens: 2048,
  enableThinking: false,
};

test("streams LM Studio content and uses the loaded model", async () => {
  // 모델 목록 조회와 채팅 완성 요청 사이의 모델 선택 및 토큰 파싱을 검증한다.
  const requests: Array<{ url: string; body?: string }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "local/test-model" }] }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"there"}}]}\n'));
        controller.enqueue(encoder.encode("data: [DONE]\n"));
        controller.close();
      },
    });
    return new Response(stream);
  };

  const tokens: string[] = [];
  for await (const delta of new LMStudioProvider("http://localhost:1234/v1").streamChat(
    messages,
    new AbortController().signal,
  )) {
    if (delta.type !== "meta") tokens.push(delta.text);
  }

  assert.deepEqual(tokens, ["Hello ", "there"]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.url, "http://localhost:1234/v1/models");
  assert.equal(requests[1]?.url, "http://localhost:1234/v1/chat/completions");
  assert.deepEqual(JSON.parse(requests[1]?.body ?? "{}"), {
    model: "local/test-model",
    messages: [{ role: "user", content: "Hi" }],
    stream: true,
    stream_options: { include_usage: true },
  });
});

test("separates reasoning fields and split inline tags from content", async () => {
  const lines = [
    { reasoning_content: "표준 " },
    { reasoning: "필드" },
    { content: "<thi" },
    { content: "nk>인라인 " },
    { content: "생각</th" },
    { content: "ink>답" },
    { content: "변<|channel>tho" },
    { content: "ught 또 생각<channel|>끝" },
  ];
  globalThis.fetch = async () => {
    const encoder = new TextEncoder();
    const body = lines
      .map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n`)
      .join("") + "data: [DONE]\n";
    return new Response(encoder.encode(body));
  };

  const result = { reasoning: "", content: "" };
  for await (const delta of new LMStudioProvider("http://x/v1").streamChat(
    messages,
    new AbortController().signal,
    "m",
  )) {
    if (delta.type !== "meta") result[delta.type] += delta.text;
  }
  assert.deepEqual(result, { reasoning: "표준 필드인라인 생각 또 생각", content: "답변끝" });
});

test("applies generation options and disables thinking in LM Studio requests", async () => {
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response("data: [DONE]\n");
  };

  for await (const _delta of new LMStudioProvider("http://x/v1").streamChat(
    messages,
    new AbortController().signal,
    "m",
    options,
  )) {
    // 응답 본문 없이도 요청 본문 적용 여부를 검증한다.
  }

  assert.deepEqual(requestBody, {
    model: "m",
    messages: [
      { role: "system", content: "정확하게 답하세요." },
      { role: "user", content: "Hi" },
    ],
    stream: true,
    stream_options: { include_usage: true },
    temperature: 0.7,
    max_tokens: 2048,
    reasoning_effort: "none",
    chat_template_kwargs: { enable_thinking: false },
  });

});

test("uses exact usage metrics and falls back to text length", async () => {
  let call = 0;
  globalThis.fetch = async () => {
    const withUsage = call++ === 0;
    const chunks = withUsage
      ? [
          'data: {"choices":[{"delta":{"content":"1234"}}]}\n',
          'data: {"choices":[],"usage":{"completion_tokens":12}}\n',
        ]
      : [
          'data: {"choices":[{"delta":{"content":"<think>1234</think>5678"}}]}\n',
          'data: {"choices":[],"usage":{"completion_tokens":1e308}}\n',
        ];
    return new Response(chunks.join("") + "data: [DONE]\n");
  };

  for (const expected of [12, 2]) {
    let metrics;
    for await (const delta of new LMStudioProvider("http://x/v1").streamChat(
      messages,
      new AbortController().signal,
      "m",
    )) {
      if (delta.type === "meta") metrics = delta.metrics;
    }
    assert.equal(metrics?.completionTokens, expected);
    assert.equal(metrics && metrics.totalDurationMs >= 1, true);
    assert.equal(metrics && metrics.tokensPerSecond >= 0, true);
  }
});

test("reports a missing loaded model without requesting a completion", async () => {
  let completionRequested = false;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("/models")) {
      return new Response(JSON.stringify({ data: [] }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    completionRequested = true;
    return new Response();
  };

  await assert.rejects(
    async () => {
      for await (const _token of new LMStudioProvider().streamChat(
        messages,
        new AbortController().signal,
      )) {
        // Consume the stream to observe provider errors.
      }
    },
    /LM Studio에 로드된 모델이 없습니다/,
  );
  assert.equal(completionRequested, false);
});


test("switch unloads non-LLM entries even when the requested LLM is already loaded", async () => {
  for (const initial of [
    [{ type: "embedding", modelKey: "embed" }],
    [{ type: "llm", modelKey: "model-a" }, { type: "embedding", modelKey: "embed" }],
  ]) {
    let loaded = initial.slice();
    const calls: string[][] = [];
    const provider = new LMStudioProvider("http://x/v1", async (args) => {
      calls.push(args);
      if (args[0] === "ls") return JSON.stringify([{ type: "llm", modelKey: "model-a" }]);
      if (args[0] === "ps") return JSON.stringify(loaded);
      if (args[0] === "unload") loaded = [];
      if (args[0] === "load") loaded.push({ type: "llm", modelKey: "model-a" });
      return "";
    });
    assert.deepEqual((await provider.listModels()).loadedModelKeys, initial.filter((entry) => entry.type === "llm").map((entry) => entry.modelKey));
    assert.deepEqual((await provider.switchModel("model-a")).loadedModelKeys, ["model-a"]);
    assert.deepEqual(calls.filter((args) => args[0] === "unload" || args[0] === "load"), [
      ["unload", "--all"], ["load", "--yes", "model-a"],
    ]);
  }
});

test("switch fails if the model is not present after load", async () => {
  const calls: string[][] = [];
  const provider = new LMStudioProvider("http://x/v1", async (args) => {
    calls.push(args);
    if (args[0] === "ls") return JSON.stringify([{ type: "llm", modelKey: "model-a" }]);
    if (args[0] === "ps") return "[]";
    return "";
  });
  await assert.rejects(provider.switchModel("model-a"), { name: "ModelRuntimeError", code: "FAILED" });
  assert.deepEqual(calls.filter((args) => args[0] === "unload" || args[0] === "load"), [["load", "--yes", "model-a"]]);
});

test("lms CLI failure does not expose stderr", async () => {
  const previous = process.env.LMS_CLI_PATH;
  process.env.LMS_CLI_PATH = process.execPath;
  try {
    await assert.rejects(new LMStudioProvider().listModels(), {
      name: "ModelRuntimeError", code: "FAILED", message: "lms 명령 실행에 실패했습니다.",
    });
  } finally {
    if (previous === undefined) delete process.env.LMS_CLI_PATH;
    else process.env.LMS_CLI_PATH = previous;
  }
});
