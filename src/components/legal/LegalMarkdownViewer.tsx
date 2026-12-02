import React from 'react';

interface LegalMarkdownViewerProps {
  markdown: string;
  className?: string;
}

function isSafeLinkHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInlineNodes(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const tokenKey = `${keyPrefix}-${idx++}`;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={tokenKey} className="font-semibold text-[#211B2B]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={tokenKey} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={tokenKey}
          className="px-1.5 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] font-mono text-[0.9em] text-[#5B37B7]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (isSafeLinkHref(href)) {
          const isExternal = href.startsWith('http');
          nodes.push(
            <a
              key={tokenKey}
              href={href.trim()}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              className="font-medium text-[#5B37B7] underline hover:text-[#A981FF]"
            >
              {label}
            </a>
          );
        } else {
          nodes.push(<span key={tokenKey}>{label}</span>);
        }
      } else {
        nodes.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export const LegalMarkdownViewer: React.FC<LegalMarkdownViewerProps> = ({
  markdown,
  className = '',
}) => {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed === '---' || trimmed === '***') {
      elements.push(<hr key={`hr-${blockIdx++}`} className="my-4 border-[#EAE6F0]" />);
      i += 1;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      elements.push(
        <h3
          key={`h3-${blockIdx++}`}
          className="text-sm font-semibold text-[#211B2B] mt-4 mb-1.5"
        >
          {renderInlineNodes(trimmed.slice(4).trim(), `h3-${blockIdx}`)}
        </h3>
      );
      i += 1;
      continue;
    }

    if (trimmed.startsWith('## ')) {
      elements.push(
        <h2
          key={`h2-${blockIdx++}`}
          className="text-base font-bold text-[#211B2B] mt-5 mb-2 pb-1 border-b border-[#EAE6F0]"
        >
          {renderInlineNodes(trimmed.slice(3).trim(), `h2-${blockIdx}`)}
        </h2>
      );
      i += 1;
      continue;
    }

    if (trimmed.startsWith('# ')) {
      elements.push(
        <h1
          key={`h1-${blockIdx++}`}
          className="text-lg font-bold text-[#211B2B] mb-2"
        >
          {renderInlineNodes(trimmed.slice(2).trim(), `h1-${blockIdx}`)}
        </h1>
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      elements.push(
        <ul
          key={`ul-${blockIdx++}`}
          className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#4A4356] my-2"
        >
          {items.map((item, idx) => (
            <li key={`li-${blockIdx}-${idx}`} className="leading-relaxed">
              {renderInlineNodes(item, `li-${blockIdx}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      elements.push(
        <ol
          key={`ol-${blockIdx++}`}
          className="list-decimal pl-5 space-y-1.5 text-xs sm:text-sm text-[#4A4356] my-2"
        >
          {items.map((item, idx) => (
            <li key={`oli-${blockIdx}-${idx}`} className="leading-relaxed">
              {renderInlineNodes(item, `oli-${blockIdx}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`bq-${blockIdx++}`}
          className="my-3 rounded-r-xl border-l-4 border-[#D97706] bg-[#FFFBEB] px-3.5 py-2.5 text-xs sm:text-sm text-[#78350F] space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={`bq-line-${blockIdx}-${idx}`} className="leading-relaxed">
              {renderInlineNodes(ql, `bq-${blockIdx}-${idx}`)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      lines[i].trim() !== '---' &&
      lines[i].trim() !== '***' &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^>\s?/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    elements.push(
      <p
        key={`p-${blockIdx++}`}
        className="text-xs sm:text-sm text-[#4A4356] leading-relaxed my-2"
      >
        {renderInlineNodes(paraLines.join(' '), `p-${blockIdx}`)}
      </p>
    );
  }

  return <div className={`space-y-1 ${className}`}>{elements}</div>;
};

export default LegalMarkdownViewer;
