import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ChatSession } from "../types/chat";
import { isChatSession } from "../types/chat";

/** 대화 세션을 직렬화된 파일 쓰기로 영구 보존하는 로컬 저장소다. */
export class SessionStore {
  // 저장과 삭제가 동시에 실행되어 파일 덮어쓰기를 유발하지 않도록 직렬화한다.
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath = path.resolve(process.cwd(), "data/sessions.json")) {}

  async list(): Promise<ChatSession[]> {
    try {
      const content = await readFile(this.filePath, "utf8");
      const parsed: unknown = JSON.parse(content);
      if (!Array.isArray(parsed) || !parsed.every(isChatSession)) {
        throw new Error("Session storage contains invalid data.");
      }
      return parsed.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") return [];
      throw error;
    }
  }

  async save(session: ChatSession): Promise<ChatSession> {
    // 대기열에 작업을 추가해 이전 저장이 끝난 뒤 최신 세션 목록을 읽는다.
    const operation = this.writeQueue.then(async () => {
      const sessions = await this.list();
      const updated = [session, ...sessions.filter((item) => item.id !== session.id)];
      await this.write(updated);
      return session;
    });
    this.writeQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    await operation;
    return session;
  }

  async delete(id: string): Promise<boolean> {
    const operation = this.writeQueue.then(async () => {
      const sessions = await this.list();
      const remaining = sessions.filter((session) => session.id !== id);
      if (remaining.length === sessions.length) return false;
      await this.write(remaining);
      return true;
    });
    this.writeQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  private async write(sessions: ChatSession[]): Promise<void> {
    // 임시 파일을 완성한 뒤 rename해 세션 파일의 부분 갱신을 줄인다.
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(sessions, null, 2)}\n`, "utf8");
    await rename(temporaryPath, this.filePath);
  }
}

/** Node.js 파일 시스템 오류의 code 필드를 안전하게 판별한다. */
function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
