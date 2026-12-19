import cors from "@fastify/cors";
import fastify, { LogController, type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import path from "node:path";
import { existsSync } from "node:fs";
import { chatRoutes } from "./routes/chat";
import { modelRoutes } from "./routes/models";
import { sessionRoutes } from "./routes/sessions";
import { LMStudioProvider } from "./providers/lmStudioProvider";
import { OllamaProvider } from "./providers/ollamaProvider";
import { SwitchLock } from "./runtime/switchLock";
import { SessionStore } from "./storage/sessionStore";
import type { LLMProvider, LLMProviders } from "./providers/llmProvider";

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/i;
// 개발 포트와 배포 포트는 환경별 allowlist로 제한해 임의 원본을 허용하지 않는다.
const allowedOrigins = new Set(
  (
    process.env.CLIENT_ORIGINS ??
    `http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:${process.env.PORT ?? 3001},http://localhost:${process.env.PORT ?? 3001}`
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);

/** 요청 Origin이 환경 설정에 명시된 로컬 출처인지 확인한다. */
function isAllowedOrigin(origin: string): boolean {
  return allowedOrigins.has(origin);
}

interface BuildAppOptions {
  // 테스트와 확장 구현을 위해 Provider와 저장소는 의존성 주입이 가능하다.
  provider?: LLMProvider;
  providers?: Partial<LLMProviders>;
  store?: SessionStore;
}

/** Fastify 인스턴스에 CORS, 세션/채팅 라우트와 정적 프런트엔드를 등록한다. */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = fastify({
    logger: true,
    bodyLimit: 5 * 1024 * 1024,
    logController: new LogController({
      disableRequestLogging: (request) =>
        request.method === "GET" && request.url.split("?", 1)[0] === "/api/models",
    }),
  });
  const providers: LLMProviders = {
    lmstudio: options.provider ?? options.providers?.lmstudio ?? new LMStudioProvider(),
    ollama: options.providers?.ollama ?? new OllamaProvider(),
  };
  const store = options.store ?? new SessionStore();
  const lock = new SwitchLock();
  const clientDist = path.resolve(__dirname, "../../client/dist");

  // 브라우저 확장이나 외부 사이트가 로컬 API를 호출하지 못하도록 요청 출처를 검사한다.
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/api/")) return;
    if (request.headers["sec-fetch-site"] === "cross-site") {
      return reply.code(403).send({ error: { message: "교차 사이트 API 요청은 허용되지 않습니다." } });
    }
    if (!request.headers.host || !LOCAL_HOST.test(request.headers.host)) {
      return reply.code(403).send({ error: { message: "잘못된 Host 헤더입니다." } });
    }
    if (request.headers.origin !== undefined && !isAllowedOrigin(request.headers.origin)) {
      return reply.code(403).send({ error: { message: "잘못된 Origin 헤더입니다." } });
    }
  });

  await app.register(cors, {
    origin: (origin, callback) => callback(null, !origin || isAllowedOrigin(origin)),
  });
  await app.register(sessionRoutes, { store });
  await app.register(modelRoutes, { providers, lock });
  await app.register(chatRoutes, { providers, lock });

  if (existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist,
      prefix: "/",
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/") || request.method !== "GET") {
      return reply.code(404).send({ error: { message: "경로를 찾을 수 없습니다." } });
    }
    if (existsSync(path.join(clientDist, "index.html"))) {
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: { message: "클라이언트 빌드를 찾을 수 없습니다. npm run build를 실행하세요." } });
  });

  return app;
}
