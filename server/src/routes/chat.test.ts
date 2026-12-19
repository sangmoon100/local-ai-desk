import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildApp } from "../app";
import { SessionStore } from "../storage/sessionStore";
import type { ChatMessage } from "../types/chat";
import type { LLMProvider } from "../providers/llmProvider";

const userMessage: ChatMessage = {
  id: "message-1",
  role: "user",
  content: "Hello",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const emptyCatalog = { models: [], loadedModelKeys: [] };
const chatOptions = {
  systemPrompt: "정확하게 답하세요.",
  temperature: 0.7,
  maxTokens: 2048,
  enableThinking: false,
};

test("streams chat and persists sessions through the local API", async () => {
  // API를 통한 SSE 스트리밍과 세션 CRUD가 같은 저장소에서 일관되게 동작해야 한다.
  const directory = await mkdtemp(path.join(os.tmpdir(), "local-ai-desk-"));
  const filePath = path.join(directory, "sessions.json");
  const app = await buildApp({
    store: new SessionStore(filePath),
    provider: {
      listModels: async () => emptyCatalog,
      switchModel: async () => emptyCatalog,
      async *streamChat(messages, signal, model, options) {
        assert.deepEqual(messages, [userMessage]);
        assert.equal(signal.aborted, false);
        assert.equal(model, undefined);
        assert.deepEqual(options, chatOptions);
        yield { type: "content" as const, text: "Hello" };
        yield { type: "reasoning" as const, text: "why" };
        yield { type: "content" as const, text: " there" };
        yield {
          type: "meta" as const,
          metrics: {
            totalDurationMs: 250,
            completionTokens: 10,
            tokensPerSecond: 40,
          },
        };
      },
    },
  });

  try {
    const stream = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { sessionId: "session-1", messages: [userMessage], options: chatOptions },
    });

    assert.equal(stream.statusCode, 200);
    assert.match(stream.headers["content-type"] ?? "", /text\/event-stream/);
    assert.match(stream.body, /data: \{"token":"Hello"\}/);
    assert.match(stream.body, /data: \{"token":" there"\}/);
    assert.match(stream.body, /data: \{"reasoning":"why"\}/);
    assert.match(
      stream.body,
      /data: \{"meta":\{"totalDurationMs":250,"completionTokens":10,"tokensPerSecond":40\}\}/,
    );
    assert.match(stream.body, /data: \[DONE\]/);

    const session = {
      id: "session-1",
      title: "Hello",
      messages: [userMessage],
      createdAt: userMessage.createdAt,
      updatedAt: userMessage.createdAt,
    };
    const saved = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: session,
    });
    assert.equal(saved.statusCode, 200);

    const listed = await app.inject({ method: "GET", url: "/api/sessions" });
    assert.deepEqual(listed.json(), [session]);
    assert.deepEqual(JSON.parse(await readFile(filePath, "utf8")), [session]);

    const deleted = await app.inject({ method: "DELETE", url: "/api/sessions/session-1" });
    assert.deepEqual(deleted.json(), { deleted: true });
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("routes chat streams to the requested provider", async () => {
  let lmCalled = false;
  let ollamaCalled = false;
  const base: Omit<LLMProvider, "streamChat"> = {
    listModels: async () => ({ models: [], loadedModelKeys: [] }),
    switchModel: async () => ({ models: [], loadedModelKeys: [] }),
  };
  const app = await buildApp({
    providers: {
      lmstudio: {
        ...base,
        async *streamChat() {
          lmCalled = true;
        },
      },
      ollama: {
        ...base,
        async *streamChat(messages, _signal, model, options) {
          ollamaCalled = true;
          assert.deepEqual(messages, [userMessage]);
          assert.equal(model, "qwen3:8b");
          assert.equal(options?.enableThinking, false);
          yield { type: "content" as const, text: "Ollama" };
        },
      },
    },
  });

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: {
        sessionId: "session-1",
        messages: [userMessage],
        model: "qwen3:8b",
        provider: "ollama",
        options: chatOptions,
      },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(lmCalled, false);
    assert.equal(ollamaCalled, true);
    assert.match(response.body, /Ollama/);
  } finally {
    await app.close();
  }
});

test("rejects malformed chat requests before opening an upstream stream", async () => {
  let called = false;
  const app = await buildApp({
    provider: {
      listModels: async () => emptyCatalog,
      switchModel: async () => emptyCatalog,
      async *streamChat() {
        called = true;
      },
    },
  });

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { sessionId: "../../invalid", messages: [userMessage], options: chatOptions },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(called, false);
  } finally {
    await app.close();
  }
});

test("rejects out-of-range chat options before opening an upstream stream", async () => {
  let called = false;
  const app = await buildApp({
    provider: {
      listModels: async () => emptyCatalog,
      switchModel: async () => emptyCatalog,
      async *streamChat() {
        called = true;
      },
    },
  });

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: {
        sessionId: "session-1",
        messages: [userMessage],
        options: { ...chatOptions, temperature: 1.6 },
      },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(called, false);
  } finally {
    await app.close();
  }
});
