import type { ChatDelta } from "./llmProvider";

type TextDelta = Exclude<ChatDelta, { type: "meta" }>;

const OPEN_TAGS = ["<|channel>thought", "<think>"];
const CLOSE_TAGS = ["<channel|>", "</think>"];

/** 청크 경계에 걸친 태그 접두사의 길이를 구해, 다음 청크까지 보류할 꼬리를 결정한다. */
function partialTagLength(text: string, tags: string[]): number {
  let longest = 0;
  for (const tag of tags) {
    const max = Math.min(tag.length - 1, text.length);
    for (let length = max; length > longest; length -= 1) {
      if (text.endsWith(tag.slice(0, length))) {
        longest = length;
        break;
      }
    }
  }
  return longest;
}

/** `<think>` / `<|channel>thought` 인라인 블록을 본문과 분리하는 스트리밍 파서다. */
export class ReasoningTagParser {
  private mode: "content" | "reasoning" = "content";
  private pending = "";

  /** 새 청크를 처리해 본문·추론 델타로 변환한다. */
  feed(text: string): TextDelta[] {
    const input = this.pending + text;
    const out: TextDelta[] = [];
    // 남은 문자열을 자르지 않고 커서만 이동해 큰 청크에서도 선형 시간으로 처리한다.
    let cursor = 0;

    while (true) {
      const tags = this.mode === "content" ? OPEN_TAGS : CLOSE_TAGS;
      let index = -1;
      let tagLength = 0;
      for (const tag of tags) {
        const found = input.indexOf(tag, cursor);
        if (found !== -1 && (index === -1 || found < index)) {
          index = found;
          tagLength = tag.length;
        }
      }

      if (index !== -1) {
        this.emit(out, input.slice(cursor, index));
        cursor = index + tagLength;
        this.mode = this.mode === "content" ? "reasoning" : "content";
        continue;
      }

      // 태그가 쪼개져 도착할 수 있으므로 접두사로 보이는 꼬리는 보류한다.
      const rest = input.slice(cursor);
      const hold = partialTagLength(rest, tags);
      this.emit(out, rest.slice(0, rest.length - hold));
      this.pending = rest.slice(rest.length - hold);
      return out;
    }
  }

  /** 스트림 종료 시 보류 중인 텍스트를 현재 모드로 내보낸다. */
  flush(): TextDelta[] {
    const out: TextDelta[] = [];
    this.emit(out, this.pending);
    this.pending = "";
    return out;
  }

  private emit(out: TextDelta[], text: string): void {
    if (text) out.push({ type: this.mode, text });
  }
}
