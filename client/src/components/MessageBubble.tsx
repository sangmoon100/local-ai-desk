import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Bot, Clock3, User, Zap } from "lucide-react";
import { CodeBlock } from "./CodeBlock";
import { ReasoningAccordion } from "./ReasoningAccordion";
import type { ChatMessage } from "../types/chat";

/** react-markdown의 pre/code 계층에서 언어명과 순수 코드 텍스트를 추출한다. */
function getCodeContent(children: ReactNode): { language: string; text: string; content: ReactNode } {
  const onlyChild = Children.count(children) === 1 ? Children.only(children) : null;
  if (isValidElement<{ className?: string; children?: ReactNode }>(onlyChild)) {
    const language = onlyChild.props.className?.match(/language-([\w-]+)/)?.[1] ?? "";
    const content = onlyChild.props.children ?? "";
    return { language, text: String(content).replace(/\n$/, ""), content };
  }

  return { language: "", text: String(children).replace(/\n$/, ""), content: children };
}

const markdownComponents: Components = {
  img() {
    return null;
  },
  // 펜스 코드 블록만 전용 코드 카드로 치환하고 인라인 코드는 기본 렌더링을 유지한다.
  pre({ children }) {
    const code = getCodeContent(children);
    return (
      <CodeBlock language={code.language} text={code.text}>
        {code.content}
      </CodeBlock>
    );
  },
  code({ className, children, ...props }) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  },
};

interface MessageBubbleProps {
  message: ChatMessage;
  /** 이 메시지가 현재 추론 중이면 시작 시각, 아니면 null이다. */
  thinkingStartedAt?: number | null;
  /** 이 메시지가 아직 생성 중인지 여부다. */
  isGenerating?: boolean;
}

/** 사용자 메시지는 일반 텍스트로, 어시스턴트 메시지는 GFM 마크다운으로 표시한다. */
export function MessageBubble({
  message,
  thinkingStartedAt = null,
  isGenerating = true,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isThinking = thinkingStartedAt !== null;
  const showMetrics =
    !isGenerating &&
    message.totalDurationMs !== undefined &&
    message.completionTokens !== undefined &&
    message.tokensPerSecond !== undefined;

  return (
    <article className={`flex gap-4 ${isUser ? "flex-row-reverse" : ""}`}>
      <div
        className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${
          isUser
            ? "bg-stone-200 text-stone-600"
            : "bg-indigo-100 text-indigo-700"
        }`}
        aria-hidden="true"
      >
        {isUser ? <User size={15} /> : <Bot size={16} />}
      </div>
      <div
        className={`min-w-0 max-w-full ${
          isUser
            ? "rounded-2xl rounded-tr-md bg-stone-100 px-5 py-3.5 text-stone-800"
            : "flex-1 pt-1 text-stone-800"
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap text-base leading-7">{message.content}</p>
        ) : (
          <>
            {message.reasoning && (
              <ReasoningAccordion
                reasoning={message.reasoning}
                durationMs={message.thinkingDurationMs}
                thinkingStartedAt={thinkingStartedAt}
              />
            )}
            {message.content ? (
              <div className="markdown-body max-w-none text-base leading-7">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                  {message.content}
                </ReactMarkdown>
              </div>
            ) : (
              !isThinking && isGenerating && (
                <span className="inline-flex items-center gap-1.5 py-2 text-sm text-stone-400">
                  <span className="size-1.5 animate-pulse rounded-full bg-indigo-400 motion-reduce:animate-none" />
                  답변 생성 중
                </span>
              )
            )}
            {showMetrics && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-md bg-stone-100/80 px-2 py-1 text-micro tabular-nums text-stone-400">
                <span className="inline-flex items-center gap-1">
                  <Clock3 size={11} aria-hidden="true" />
                  총 {(message.totalDurationMs! / 1000).toFixed(1)}초
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Zap size={11} aria-hidden="true" />
                  {message.tokensPerSecond!.toFixed(1)} 토큰/초
                </span>
                <span aria-hidden="true">·</span>
                <span>{message.completionTokens} 토큰</span>
              </div>
            )}
          </>
        )}
      </div>
    </article>
  );
}
