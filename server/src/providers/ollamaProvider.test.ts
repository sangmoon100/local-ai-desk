import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { OllamaProvider } from "./ollamaProvider";
import type { ChatMessage } from "../types/chat";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const messages: ChatMessage[] = [
  { id: "1", role: "user", content: "안녕", createdAt: "2026-01-01T00:00:00.000Z" },
];

test("returns an empty Ollama catalog while the server is unavailable", async () => {
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  assert.deepEqual(await new OllamaProvider().listModels(), { models: [], loadedModelKeys: [] });
});

test("lists installed and loaded Ollama models with provider tags", async () => {
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("/api/tags")) {
      return new Response(JSON.stringify({
        models: [{
          name: "qwen3:8b",
          model: "qwen3:8b",
          size: 123,
          details: { family: "qwen", parameter_size: "8B", quantization_level: "Q4" },
        }],
      }));
    }
    return new Response(JSON.stringify({ models: [{ model: "qwen3:8b" }] }));
  };

  assert.deepEqual((await new OllamaProvider("http://x").listModels()), {
    models: [{
      provider: "ollama",
      modelKey: "qwen3:8b",
      displayName: "qwen3:8b",
      publisher: "qwen",
      sizeBytes: 123,
      paramsString: "8B",
      quantization: "Q4",
      loaded: true,
    }],
    loadedModelKeys: ["qwen3:8b"],
  });
});

test("unloads loaded models before preloading the requested Ollama model", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  let loaded = ["old:latest"];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/api/tags")) {
      return new Response(JSON.stringify({ models: [{ model: "old:latest" }, { model: "new:latest" }] }));
    }
    if (url.endsWith("/api/ps")) {
      return new Response(JSON.stringify({ models: loaded.map((model) => ({ model })) }));
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    loaded = body.keep_alive === 0 ? [] : [String(body.model)];
    return new Response(JSON.stringify({ done: true }));
  };

  await new OllamaProvider("http://x").switchModel("new:latest");
  assert.deepEqual(bodies, [
    { model: "old:latest", keep_alive: 0 },
    { model: "new:latest", keep_alive: "10m" },
  ]);
});

test("streams Ollama reasoning, usage and thinking controls", async () => {
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response([
      'data: {"choices":[{"delta":{"reasoning_content":"생각"}}]}\n',
      'data: {"choices":[{"delta":{"content":"답변"}}]}\n',
      'data: {"choices":[],"usage":{"completion_tokens":7}}\n',
      "data: [DONE]\n",
    ].join(""));
  };

  const output = { reasoning: "", content: "", completionTokens: 0 };
  for await (const delta of new OllamaProvider("http://x").streamChat(
    messages,
    new AbortController().signal,
    "qwen3:8b",
    { systemPrompt: "한국어로 답하세요.", temperature: 0.2, maxTokens: 512, enableThinking: false },
  )) {
    if (delta.type === "meta") output.completionTokens = delta.metrics.completionTokens;
    else output[delta.type] += delta.text;
  }

  assert.deepEqual(output, { reasoning: "생각", content: "답변", completionTokens: 7 });
  assert.equal(requestBody?.think, false);
  assert.equal(requestBody?.reasoning_effort, "none");
  assert.deepEqual(requestBody?.stream_options, { include_usage: true });
});
