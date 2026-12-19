import type { FastifyPluginAsync } from "fastify";
import type { ServerResponse } from "node:http";
import type { ChatOptions, LLMProviders, ProviderId } from "../providers/llmProvider";
import type { SwitchLock } from "../runtime/switchLock";
import { isChatMessage, type ChatMessage } from "../types/chat";
import { MODEL_KEY_PATTERN } from "./models";

interface ChatRoutesOptions {
  providers: LLMProviders;
  lock: SwitchLock;
}

interface ChatRequestBody {
  sessionId: string;
  messages: ChatMessage[];
  model?: string;
  provider?: ProviderId;
  options: ChatOptions;
}

/** 생성 옵션이 서버 허용 범위 안에 있는지 검증한다. */
function isChatOptions(value: unknown): value is ChatOptions {
  if (!value || typeof value !== "object") return false;
  const options = value as Record<string, unknown>;
  return (
    typeof options.systemPrompt === "string" &&
    options.systemPrompt.length <= 20_000 &&
    typeof options.temperature === "number" &&
    Number.isFinite(options.temperature) &&
    options.temperature >= 0 &&
    options.temperature <= 1.5 &&
    typeof options.maxTokens === "number" &&
    Number.isInteger(options.maxTokens) &&
    options.maxTokens >= 256 &&
    options.maxTokens <= 8192 &&
    typeof options.enableThinking === "boolean"
  );
}

/** 요청 본문이 세션 ID와 유효한 메시지 배열을 포함하는지 검증한다. */
function isChatRequest(value: unknown): value is ChatRequestBody {
  if (!value || typeof value !== "object") return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.sessionId === "string" &&
    /^[\w-]{1,80}$/.test(body.sessionId) &&
    Array.isArray(body.messages) &&
    body.messages.length > 0 &&
    body.messages.every(isChatMessage) &&
    (body.model === undefined ||
      (typeof body.model === "string" && MODEL_KEY_PATTERN.test(body.model))) &&
    (body.provider === undefined ||
      body.provider === "lmstudio" ||
      body.provider === "ollama") &&
    isChatOptions(body.options)
  );
}

/** SSE 한 이벤트를 raw 응답 스트림에 기록한다. */
function writeEvent(raw: ServerResponse, value: unknown): boolean {
  return raw.write(`data: ${JSON.stringify(value)}\n\n`);
}

/** 채팅 스트리밍을 SSE로 중계하고 중단·오류·백프레셔를 관리한다. */
export const chatRoutes: FastifyPluginAsync<ChatRoutesOptions> = async (app, { providers, lock }) => {
  app.post("/api/chat", async (request, reply) => {
    const body = request.body;
    if (!isChatRequest(body)) {
      return reply.code(400).send({ error: { message: "채팅 요청이 올바르지 않습니다." } });
    }
    if (lock.isLocked) {
      return reply.code(409).send({ error: { message: "모델 전환 중입니다. 잠시 후 다시 시도하세요." } });
    }

    const controller = new AbortController();
    // 클라이언트가 요청을 중단하면 업스트림 LLM 요청도 즉시 취소한다.
    const abortOnDisconnect = () => {
      if (!reply.raw.writableEnded) controller.abort();
    };
    request.raw.on("aborted", abortOnDisconnect);
    reply.raw.on("close", abortOnDisconnect);

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    try {
      for await (const delta of providers[body.provider ?? "lmstudio"].streamChat(
        body.messages,
        controller.signal,
        body.model,
        body.options,
      )) {
        if (controller.signal.aborted || reply.raw.destroyed) break;
        // 추론 근거와 본문 델타를 서로 다른 SSE 필드로 구분해 전송한다.
        const flushed = writeEvent(
          reply.raw,
          delta.type === "meta"
            ? { meta: delta.metrics }
            : delta.type === "reasoning"
              ? { reasoning: delta.text }
              : { token: delta.text },
        );
        // 느린 클라이언트에서 쓰기 버퍼가 무한히 쌓이지 않도록 drain을 기다린다.
        if (flushed === false) {
          await new Promise<void>((resolve) => {
            const done = () => {
              reply.raw.off("drain", done);
              reply.raw.off("close", done);
              resolve();
            };
            reply.raw.once("drain", done);
            reply.raw.once("close", done);
          });
        }
      }
      if (!controller.signal.aborted && !reply.raw.destroyed) {
        reply.raw.write("data: [DONE]\n\n");
      }
    } catch (error) {
      if (!controller.signal.aborted && !reply.raw.destroyed) {
        const message = error instanceof Error ? error.message : "로컬 모델 요청에 실패했습니다.";
        writeEvent(reply.raw, { error: message });
      }
      app.log.warn({ err: error }, "Local model stream failed");
    } finally {
      request.raw.off("aborted", abortOnDisconnect);
      reply.raw.off("close", abortOnDisconnect);
      if (!reply.raw.destroyed) reply.raw.end();
    }
  });
};
