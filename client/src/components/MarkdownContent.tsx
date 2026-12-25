import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";

/** react-markdown의 pre/code 구조에서 복사용 순수 텍스트와 언어명을 추출한다. */
function getCodeContent(children: ReactNode): {
  language: string;
  text: string;
  content: ReactNode;
} {
  const onlyChild = Children.count(children) === 1 ? Children.only(children) : null;
  if (isValidElement<{ className?: string; children?: ReactNode }>(onlyChild)) {
    const language = onlyChild.props.className?.match(/language-([\w-]+)/)?.[1] ?? "";
    const content = onlyChild.props.children ?? "";
    return { language, text: String(content).replace(/\n$/, ""), content };
  }
  return { language: "", text: String(children).replace(/\n$/, ""), content: children };
}

const markdownComponents: Components = {
  // 외부 이미지 요청을 막고 펜스 코드 블록만 전용 코드 카드로 교체한다.
  img() {
    return null;
  },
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

interface MarkdownContentProps {
  content: string;
  className?: string;
}

/** 채팅과 벤치마크에서 동일한 안전한 GFM/코드 블록 렌더링을 사용한다. */
export function MarkdownContent({ content, className = "" }: MarkdownContentProps) {
  return (
    <div className={`markdown-body max-w-none ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
