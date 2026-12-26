import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  className?: string;
  children?: ReactNode;
}

function CodeBlock({ className, children }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const codeText = String(children ?? '').replace(/\n$/, '');
  const match = /language-([\w-]+)/.exec(className || '');
  const lang = match ? match[1] : '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[#D8E2E6] dark:border-[#243842] bg-[#0F1E25] text-[#E8F1F4]">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10 bg-[#142730]">
        <span className="font-mono text-xs text-[#9BB4BF]">
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#C2D6DE] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38A3B0] rounded px-1.5 py-0.5"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#5FD0BC]" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

function isSafeHref(href?: string): string | undefined {
  if (!href) return undefined;
  try {
    const parsed = new URL(href, 'https://example.com');
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

interface MarkdownMessageProps {
  content: string;
}

export function MarkdownMessage({ content }: MarkdownMessageProps) {
  return (
    <div className="text-[15px] leading-[1.7] text-[#142A33] dark:text-[#E6EEF2] space-y-3 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-display text-xl font-semibold text-[#0F222B] dark:text-white mt-4 mb-2">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-display text-lg font-semibold text-[#0F222B] dark:text-white mt-4 mb-1.5">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-display text-base font-semibold text-[#0F222B] dark:text-white mt-3 mb-1">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-[1.72]">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1.5 my-2">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 my-2">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-[1.65]">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#0B1B22] dark:text-white">
              {children}
            </strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2.5 rounded-lg border border-[#D8E2E6] dark:border-[#243842] bg-[#F2F6F8] dark:bg-[#132229] px-4 py-2.5 text-[#314954] dark:text-[#BBD0D9]">
              {children}
            </blockquote>
          ),
          hr: () => (
            <hr className="my-4 border-t border-[#DCE5E9] dark:border-[#21353F]" />
          ),
          a: ({ href, children }) => {
            const safe = isSafeHref(href);
            if (!safe) return <span>{children}</span>;
            return (
              <a
                href={safe}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#0E6B78] dark:text-[#4ABAC8] underline underline-offset-2 hover:opacity-80"
              >
                {children}
              </a>
            );
          },
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-lg border border-[#D8E2E6] dark:border-[#243842]">
              <table className="w-full text-left text-sm border-collapse">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#EEF3F5] dark:bg-[#16272F] text-[#0F222B] dark:text-[#EDF4F7]">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold border-b border-[#D8E2E6] dark:border-[#243842] whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2 border-b border-[#E7EEF1] dark:border-[#1D2F38] tabular-nums">
              {children}
            </td>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const isBlock = Boolean(className) || String(children).includes('\n');
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <code className="rounded bg-[#E6EFF2] dark:bg-[#1B2E37] px-1.5 py-0.5 font-mono text-[13px] text-[#0E5661] dark:text-[#7CD0DB]">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
