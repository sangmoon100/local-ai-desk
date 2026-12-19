import "dotenv/config";
import { buildApp } from "./app";

const port = Number(process.env.PORT ?? 3001);

// 유효하지 않은 포트로 서버가 예기치 않게 바인딩되는 것을 방지한다.
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

async function start() {
  // 로컬 호스트에만 바인딩해 외부 네트워크 노출을 막는다.
  const app = await buildApp();
  await app.listen({ host: "127.0.0.1", port });
}

void start().catch((error: unknown) => {
  console.error("Failed to start Local AI Desk:", error);
  process.exitCode = 1;
});
