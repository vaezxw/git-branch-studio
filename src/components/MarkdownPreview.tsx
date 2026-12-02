import type { ReactNode } from "react";
import { openExternalUrl } from "../api/tauri";

interface MarkdownPreviewProps {
  content: string;
  className?: string;
}

/** 行内 Markdown 安全渲染（加粗、斜体、行内代码、安全外链，支持嵌套反引号与斜体） */
function renderInline(
  text: string,
  keyPrefix: string,
  depth = 0
): ReactNode[] {
  const nodes: ReactNode[] = [];
  // 依次匹配：`code` | [label](url) | **bold** | __bold__ | *italic*
  const tokenRegex =
    /(`[^`]+`)|(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(\*([^*]+)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const tokenKey = `${keyPrefix}-${idx++}`;
    if (match[1]) {
      const codeText = match[1].slice(1, -1);
      nodes.push(
        <code
          key={tokenKey}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-[#141A26] border border-[#232D42] font-mono-code text-[10.5px] text-cyan-300"
        >
          {codeText}
        </code>
      );
    } else if (match[2] && match[3] && match[4]) {
      const label = match[3];
      const href = match[4];
      nodes.push(
        <button
          key={tokenKey}
          type="button"
          onClick={() => void openExternalUrl(href)}
          className="text-cyan-300 hover:underline font-medium cursor-pointer inline"
          title={href}
        >
          {label}
        </button>
      );
    } else if (match[5] && match[6]) {
      nodes.push(
        <strong key={tokenKey} className="font-semibold text-slate-100">
          {depth < 2 ? renderInline(match[6], `${tokenKey}-b`, depth + 1) : match[6]}
        </strong>
      );
    } else if (match[7] && match[8]) {
      nodes.push(
        <strong key={tokenKey} className="font-semibold text-slate-100">
          {depth < 2 ? renderInline(match[8], `${tokenKey}-b2`, depth + 1) : match[8]}
        </strong>
      );
    } else if (match[9] && match[10]) {
      nodes.push(
        <em key={tokenKey} className="italic text-slate-200">
          {depth < 2 ? renderInline(match[10], `${tokenKey}-i`, depth + 1) : match[10]}
        </em>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/** 轻量安全 Markdown 富文本渲染器（不依赖 dangerouslySetInnerHTML） */
export function MarkdownPreview({
  content,
  className = "",
}: MarkdownPreviewProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Fenced 代码块
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={`code-${i}`}
          className="rounded-lg border border-[#1E2636] bg-[#141A26] px-3 py-2 font-mono-code text-[11px] text-slate-200 overflow-x-auto leading-relaxed"
        >
          {codeLines.join("\n")}
        </pre>
      );
      continue;
    }

    // 2. 分割线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="border-t border-[#1E2636] my-2" />);
      i++;
      continue;
    }

    // 3. 标题 (# ~ ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const headingClass =
        level === 1
          ? "text-sm font-bold text-slate-100 pb-1 border-b border-[#1E2636]"
          : level === 2
          ? "text-[13px] font-bold text-slate-100 pt-0.5"
          : level === 3
          ? "text-xs font-semibold text-cyan-300 pt-0.5"
          : "text-[11px] font-semibold text-slate-200";
      blocks.push(
        <div key={`h-${i}`} className={headingClass}>
          {renderInline(text, `h-${i}`)}
        </div>
      );
      i++;
      continue;
    }

    // 4. 引用块 (>)
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="border-l-2 border-cyan-500/60 bg-[#141A26]/70 pl-3 pr-2 py-1.5 rounded-r-lg text-[11px] text-slate-300 space-y-1 leading-relaxed"
        >
          {quoteLines.map((ql, idx) => (
            <div key={idx}>{renderInline(ql, `q-${i}-${idx}`)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // 5. 无序列表 (- / * / +)
    if (/^\s*[-*+]\s+/.test(raw)) {
      const items: { indent: number; text: string }[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const m = /^(\s*)[-*+]\s+(.+)$/.exec(lines[i]);
        if (m) {
          items.push({ indent: m[1].length, text: m[2].trim() });
        }
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 text-[11.5px] text-slate-300">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 leading-relaxed"
              style={{
                paddingLeft: item.indent >= 2 ? "14px" : undefined,
              }}
            >
              <span
                className={`mt-1.5 shrink-0 rounded-full ${
                  item.indent >= 2
                    ? "w-1 h-1 border border-cyan-400"
                    : "w-1.5 h-1.5 bg-cyan-400/80"
                }`}
              />
              <span className="min-w-0 flex-1">
                {renderInline(item.text, `ul-${i}-${idx}`)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // 6. 有序列表 (1. 2. ...)
    if (/^\s*\d+\.\s+/.test(raw)) {
      const items: { num: string; text: string }[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const m = /^\s*(\d+)\.\s+(.+)$/.exec(lines[i]);
        if (m) {
          items.push({ num: m[1], text: m[2].trim() });
        }
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1.5 text-[11.5px] text-slate-300">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 leading-relaxed">
              <span className="font-mono-code text-[10.5px] text-cyan-400 font-semibold shrink-0 mt-0.5">
                {item.num}.
              </span>
              <span className="min-w-0 flex-1">
                {renderInline(item.text, `ol-${i}-${idx}`)}
              </span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // 7. 普通段落（合并连续非特殊语法行）
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith("```") ||
        curTrim.startsWith(">") ||
        /^#{1,4}\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        /^\s*[-*+]\s+/.test(cur) ||
        /^\s*\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(curTrim);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${i}`} className="text-[11.5px] text-slate-300 leading-relaxed">
          {renderInline(paraLines.join(" "), `p-${i}`)}
        </p>
      );
    }
  }

  return <div className={`space-y-2.5 ${className}`}>{blocks}</div>;
}
