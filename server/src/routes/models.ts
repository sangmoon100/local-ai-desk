import type { FastifyPluginAsync, FastifyReply } from "fastify";
import {
  ModelRuntimeError,
  type LLMProviders,
  type ProviderId,
} from "../providers/llmProvider";
import type { SwitchLock } from "../runtime/switchLock";

interface ModelRoutesOptions {
  providers: LLMProviders;
  lock: SwitchLock;
}

export const MODEL_KEY_PATTERN = /^[\w./@:+-]{1,200}$/;

/** 런타임 오류 분류를 HTTP 상태와 JSON 오류 본문으로 변환한다. */
function sendRuntimeError(reply: FastifyReply, error: unknown, fallback: string) {
  if (error instanceof ModelRuntimeError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "UNAVAILABLE" ? 503 : 502;
    return reply.code(status).send({ error: { message: error.message } });
  }
  return reply.code(500).send({ error: { message: fallback } });
}

/** 모델 목록 조회와 상호 배타적인 모델 전환 API를 등록한다. */
export const modelRoutes: FastifyPluginAsync<ModelRoutesOptions> = async (app, { providers, lock }) => {
  app.get("/api/models", async (_request, reply) => {
    try {
      // 한 런타임이 중지되어도 다른 Provider의 모델 목록은 사용할 수 있게 한다.
      const results = await Promise.allSettled([
        providers.lmstudio.listModels(),
        providers.ollama.listModels(),
      ]);
      const catalogs = results
        .filter((result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof providers.lmstudio.listModels>>> =>
          result.status === "fulfilled"
        )
        .map((result) => result.value);
      if (catalogs.length === 0 || (
        catalogs.every((catalog) => catalog.models.length === 0) &&
        results.some((result) => result.status === "rejected")
      )) {
        const failed = results.find((result) => result.status === "rejected");
        throw failed?.reason;
      }
      return {
        models: catalogs.flatMap((catalog) => catalog.models),
        loadedModelKeys: catalogs.flatMap((catalog) => catalog.loadedModelKeys),
        switching: lock.isLocked,
      };
    } catch (error) {
      app.log.warn({ err: error }, "Failed to list local models");
      return sendRuntimeError(reply, error, "모델 목록을 불러오지 못했습니다.");
    }
  });

  app.post("/api/models/switch", async (request, reply) => {
    const body = request.body as { modelKey?: unknown; provider?: unknown } | null;
    const modelKey = body?.modelKey;
    const providerId: ProviderId =
      body?.provider === "ollama" || body?.provider === "lmstudio" ? body.provider : "lmstudio";
    if (body?.provider !== undefined && body.provider !== providerId) {
      return reply.code(400).send({ error: { message: "모델 공급자가 올바르지 않습니다." } });
    }
    if (typeof modelKey !== "string" || !MODEL_KEY_PATTERN.test(modelKey)) {
      return reply.code(400).send({ error: { message: "모델 키가 올바르지 않습니다." } });
    }

    // 중복 로드/언로드로 인한 VRAM 충돌을 막기 위해 진행 중이면 즉시 거절한다.
    if (!lock.tryAcquire()) {
      return reply.code(409).send({ error: { message: "이미 모델 전환이 진행 중입니다." } });
    }

    try {
      return { ...(await providers[providerId].switchModel(modelKey)), switching: false };
    } catch (error) {
      app.log.warn({ err: error }, "Failed to switch local model");
      return sendRuntimeError(reply, error, "모델을 전환하지 못했습니다.");
    } finally {
      lock.release();
    }
  });
};
