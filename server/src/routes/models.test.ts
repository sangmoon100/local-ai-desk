import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../app";
import { LMStudioProvider } from "../providers/lmStudioProvider";
import type { LLMProvider } from "../providers/llmProvider";

const installed = JSON.stringify([
  { type: "llm", modelKey: "model-a", displayName: "Model A", sizeBytes: 10, quantization: { name: "Q4" } },
  { type: "llm", modelKey: "model-b", displayName: "Model B" },
  { type: "embedding", modelKey: "embed" },
]);

/** 설치·로드 상태를 변경하며 호출 순서를 기록하는 lms CLI 테스트 대역이다. */
function createRunner(calls: string[][], loaded: string[], delayMs = 0) {
  return async (args: string[]) => {
    calls.push(args);
    if (args[0] === "ls") return installed;
    if (args[0] === "ps") return JSON.stringify(loaded.map((modelKey) => ({ type: "llm", modelKey })));
    if (args[0] === "unload") loaded.length = 0;
    if (args[0] === "load") {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      loaded.push(args[args.length - 1] ?? "");
    }
    return "";
  };
}

test("lists only LLMs with loaded state", async () => {
  const provider = new LMStudioProvider("http://x/v1", createRunner([], ["model-a"]));
  const app = await buildApp({ provider });
  try {
    const response = await app.inject({ method: "GET", url: "/api/models" });
    const body = response.json();
    assert.equal(response.statusCode, 200);
    assert.deepEqual(body.models.map((m: { modelKey: string; loaded: boolean }) => [m.modelKey, m.loaded]), [
      ["model-a", true],
      ["model-b", false],
    ]);
  } finally {
    await app.close();
  }
});

test("merges providers and routes a switch to the selected provider", async () => {
  let switched = false;
  const base = {
    listModels: async () => ({ models: [], loadedModelKeys: [] }),
    switchModel: async () => ({ models: [], loadedModelKeys: [] }),
    async *streamChat() {},
  } satisfies LLMProvider;
  const lmstudio: LLMProvider = {
    ...base,
    id: "lmstudio",
    listModels: async () => ({
      models: [{
        provider: "lmstudio",
        modelKey: "same",
        displayName: "LM 모델",
        publisher: null,
        sizeBytes: null,
        paramsString: null,
        quantization: null,
        loaded: true,
      }],
      loadedModelKeys: ["same"],
    }),
  };
  const ollama: LLMProvider = {
    ...base,
    id: "ollama",
    listModels: async () => ({
      models: [{
        provider: "ollama",
        modelKey: "same",
        displayName: "Ollama 모델",
        publisher: null,
        sizeBytes: null,
        paramsString: null,
        quantization: null,
        loaded: false,
      }],
      loadedModelKeys: [],
    }),
    switchModel: async () => {
      switched = true;
      return { models: [], loadedModelKeys: ["same"] };
    },
  };
  const app = await buildApp({ providers: { lmstudio, ollama } });
  try {
    const listed = await app.inject({ method: "GET", url: "/api/models" });
    assert.deepEqual(listed.json().models.map((model: { provider: string }) => model.provider), [
      "lmstudio",
      "ollama",
    ]);
    const switchedResponse = await app.inject({
      method: "POST",
      url: "/api/models/switch",
      payload: { provider: "ollama", modelKey: "same" },
    });
    assert.equal(switchedResponse.statusCode, 200);
    assert.equal(switched, true);
  } finally {
    await app.close();
  }
});

test("switch unloads everything before loading and rejects uninstalled keys", async () => {
  const calls: string[][] = [];
  const provider = new LMStudioProvider("http://x/v1", createRunner(calls, ["model-a"]));
  const app = await buildApp({ provider });
  try {
    const missing = await app.inject({ method: "POST", url: "/api/models/switch", payload: { modelKey: "--all" } });
    assert.equal(missing.statusCode, 404);
    const bad = await app.inject({ method: "POST", url: "/api/models/switch", payload: { modelKey: "a b;" } });
    assert.equal(bad.statusCode, 400);

    const ok = await app.inject({ method: "POST", url: "/api/models/switch", payload: { modelKey: "model-b" } });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json().loadedModelKeys, ["model-b"]);
    const actions = calls.map((c) => c[0]).filter((a) => a === "unload" || a === "load");
    assert.deepEqual(actions, ["unload", "load"]);
    assert.deepEqual(calls.find((c) => c[0] === "load"), ["load", "--yes", "model-b"]);
  } finally {
    await app.close();
  }
});

test("concurrent switches and chats get 409 while locked", async () => {
  const provider = new LMStudioProvider("http://x/v1", createRunner([], ["model-a"], 50));
  const app = await buildApp({ provider });
  try {
    const first = app.inject({ method: "POST", url: "/api/models/switch", payload: { modelKey: "model-b" } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await app.inject({ method: "POST", url: "/api/models/switch", payload: { modelKey: "model-a" } });
    assert.equal(second.statusCode, 409);
    const chat = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: {
        sessionId: "s1",
        messages: [{ id: "1", role: "user", content: "hi", createdAt: "2026-01-01T00:00:00.000Z" }],
        options: {
          systemPrompt: "",
          temperature: 0.7,
          maxTokens: 2048,
          enableThinking: false,
        },
      },
    });
    assert.equal(chat.statusCode, 409);
    assert.equal((await first).statusCode, 200);
  } finally {
    await app.close();
  }
});

test("missing lms CLI returns 503 without crashing", async () => {
  const { ModelRuntimeError } = await import("../providers/llmProvider");
  const provider = new LMStudioProvider("http://x/v1", async () => {
    throw new ModelRuntimeError("missing", "UNAVAILABLE");
  });
  const app = await buildApp({ provider });
  try {
    const response = await app.inject({ method: "GET", url: "/api/models" });
    assert.equal(response.statusCode, 503);
  } finally {
    await app.close();
  }
});


test("API Host validation accepts loopback and rejects other hosts", async () => {
  const app = await buildApp({ provider: new LMStudioProvider("http://x/v1", createRunner([], [])) });
  try {
    for (const host of ["localhost", "localhost:80", "127.0.0.1:1234", "[::1]:8080", "LOCALHOST:99"]) {
      const response = await app.inject({ method: "GET", url: "/api/models", headers: { host } });
      assert.equal(response.statusCode, 200, host);
    }
    for (const host of ["evil.example", "localhost.evil.example", "127.0.0.2", "[::2]", "localhost:80@evil.example"]) {
      const response = await app.inject({ method: "GET", url: "/api/models", headers: { host } });
      assert.equal(response.statusCode, 403, host);
      assert.equal(typeof response.json().error.message, "string");
    }
    const unknown = await app.inject({ method: "GET", url: "/api/unknown", headers: { host: "evil.example" } });
    assert.equal(unknown.statusCode, 403);
  } finally {
    await app.close();
  }
});

test("API Origin validation precedes CORS and accepts configured client ports", async () => {
  const app = await buildApp({ provider: new LMStudioProvider("http://x/v1", createRunner([], [])) });
  try {
    for (const origin of [
      "http://localhost:5174",
      "http://127.0.0.1:5174",
      "http://localhost:3001",
      "http://127.0.0.1:3001",
    ]) {
      const response = await app.inject({ method: "GET", url: "/api/models", headers: { origin } });
      assert.equal(response.statusCode, 200, origin);
      assert.equal(response.headers["access-control-allow-origin"], origin);
    }
    for (const origin of ["", "null", "http://localhost:4321", "http://127.0.0.1:9999", "https://localhost:5174", "http://localhost.evil.example", "http://[::1]:5174", "http://localhost:5174/path", "http://localhost@evil.example"]) {
      const response = await app.inject({ method: "GET", url: "/api/models", headers: { origin } });
      assert.equal(response.statusCode, 403, origin);
      assert.equal(typeof response.json().error.message, "string");
    }
    const crossSite = await app.inject({
      method: "GET",
      url: "/api/models",
      headers: { "sec-fetch-site": "cross-site" },
    });
    assert.equal(crossSite.statusCode, 403);
    const preflight = await app.inject({ method: "OPTIONS", url: "/api/models", headers: { origin: "http://evil.example", "access-control-request-method": "GET" } });
    assert.equal(preflight.statusCode, 403);
  } finally {
    await app.close();
  }
});
