"use client";

import React from "react";

function isSafeLinkHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3].trim();
      if (isSafeLinkHref(href)) {
        nodes.push(
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function MarkdownPreview({ markdown }: { markdown: string }) {
  if (!markdown.trim()) {
    return (
      <p className="text-xs italic text-muted-foreground">
        Nothing to preview yet. Switch to Write to compose your article in Markdown.
      </p>
    );
  }

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let idx = 0;
  let blockKey = 0;

  while (idx < lines.length) {
    const line = lines[idx] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      idx++;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      idx++;
      while (idx < lines.length && !lines[idx]!.trim().startsWith("```")) {
        codeLines.push(lines[idx]!);
        idx++;
      }
      if (idx < lines.length) idx++;
      blocks.push(
        <pre
          key={blockKey++}
          className="overflow-x-auto rounded-lg border border-border/70 bg-muted/60 p-3 text-xs font-mono leading-relaxed"
        >
          {lang && (
            <div className="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              {lang}
            </div>
          )}
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} className="my-3 border-border/70" />);
      idx++;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = renderInlineMarkdown(headingMatch[2]!);
      if (level === 1) {
        blocks.push(
          <h1 key={blockKey++} className="text-xl font-bold tracking-tight pt-1">
            {content}
          </h1>,
        );
      } else if (level === 2) {
        blocks.push(
          <h2 key={blockKey++} className="text-lg font-semibold tracking-tight pt-1">
            {content}
          </h2>,
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={blockKey++} className="text-base font-semibold pt-1">
            {content}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={blockKey++} className="text-sm font-semibold pt-1">
            {content}
          </h4>,
        );
      }
      idx++;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (idx < lines.length && lines[idx]!.trim().startsWith(">")) {
        quoteLines.push(lines[idx]!.trim().replace(/^>\s?/, ""));
        idx++;
      }
      blocks.push(
        <blockquote
          key={blockKey++}
          className="border-l-2 border-primary/50 pl-3 text-sm italic text-muted-foreground"
        >
          {renderInlineMarkdown(quoteLines.join(" "))}
        </blockquote>,
      );
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^[-*+]\s+/.test(lines[idx]!.trim())) {
        items.push(lines[idx]!.trim().replace(/^[-*+]\s+/, ""));
        idx++;
      }
      blocks.push(
        <ul key={blockKey++} className="list-disc pl-5 space-y-1 text-sm">
          {items.map((item, i) => (
            <li key={i}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^\d+\.\s+/.test(lines[idx]!.trim())) {
        items.push(lines[idx]!.trim().replace(/^\d+\.\s+/, ""));
        idx++;
      }
      blocks.push(
        <ol key={blockKey++} className="list-decimal pl-5 space-y-1 text-sm">
          {items.map((item, i) => (
            <li key={i}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      idx < lines.length &&
      lines[idx]!.trim() &&
      !lines[idx]!.trim().startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[idx]!.trim()) &&
      !lines[idx]!.trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[idx]!.trim()) &&
      !/^\d+\.\s+/.test(lines[idx]!.trim()) &&
      !/^(---|\*\*\*)+$/.test(lines[idx]!.trim())
    ) {
      paraLines.push(lines[idx]!.trim());
      idx++;
    }
    blocks.push(
      <p key={blockKey++} className="text-sm leading-relaxed text-foreground/90">
        {renderInlineMarkdown(paraLines.join(" "))}
      </p>,
    );
  }

  return <div className="space-y-3">{blocks}</div>;
}
