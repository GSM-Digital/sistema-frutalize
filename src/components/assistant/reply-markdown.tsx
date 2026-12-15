import { memo } from "react";
import Markdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { replyWithReadableLabels } from "@/lib/agent/reply-labels";

export const ReplyMarkdown = memo(function ReplyMarkdown({
  text,
}: {
  text: string;
}) {
  return (
    <div className="assistant-markdown">
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        skipHtml
        disallowedElements={["img"]}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          table: ({ children }) => (
            <div className="assistant-markdown-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {replyWithReadableLabels(text)}
      </Markdown>
    </div>
  );
});
