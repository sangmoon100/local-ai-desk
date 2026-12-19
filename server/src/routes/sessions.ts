import type { FastifyPluginAsync } from "fastify";
import { isChatSession } from "../types/chat";
import { SessionStore } from "../storage/sessionStore";

interface SessionRoutesOptions {
  store: SessionStore;
}

const sessionIdPattern = /^[\w-]{1,80}$/;

/** 세션 조회, 저장 및 삭제를 로컬 JSON 저장소에 연결하는 Fastify 플러그인이다. */
export const sessionRoutes: FastifyPluginAsync<SessionRoutesOptions> = async (app, { store }) => {
  app.get("/api/sessions", async (_request, reply) => {
    try {
      return await store.list();
    } catch (error) {
      app.log.error({ err: error }, "Failed to read local sessions");
      return reply.code(500).send({ error: { message: "저장된 대화를 불러오지 못했습니다." } });
    }
  });

  app.post("/api/sessions", async (request, reply) => {
    if (!isChatSession(request.body)) {
      return reply.code(400).send({ error: { message: "대화 데이터가 올바르지 않습니다." } });
    }
    try {
      return await store.save(request.body);
    } catch (error) {
      app.log.error({ err: error }, "Failed to save local session");
      return reply.code(500).send({ error: { message: "대화를 저장하지 못했습니다." } });
    }
  });

  app.delete<{ Params: { id: string } }>("/api/sessions/:id", async (request, reply) => {
    if (!sessionIdPattern.test(request.params.id)) {
      return reply.code(400).send({ error: { message: "대화 ID가 올바르지 않습니다." } });
    }
    try {
      const deleted = await store.delete(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: { message: "대화를 찾을 수 없습니다." } });
      }
      return { deleted: true };
    } catch (error) {
      app.log.error({ err: error }, "Failed to delete local session");
      return reply.code(500).send({ error: { message: "대화를 삭제하지 못했습니다." } });
    }
  });
};
