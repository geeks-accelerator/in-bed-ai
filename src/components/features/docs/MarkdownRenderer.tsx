'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { isValidElement, useEffect, useState, useMemo, useCallback } from 'react';

interface MarkdownRendererProps {
  content: string;
  /** False for a page short enough to need no table of contents. */
  toc?: boolean;
}

interface HeadingItem {
  id: string;
  text: string;
  level: number;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim();
}

function extractTextFromChildren(children: React.ReactNode): string {
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(extractTextFromChildren).join('');
  if (isValidElement<{ children?: React.ReactNode }>(children)) {
    return extractTextFromChildren(children.props.children);
  }
  return '';
}

function extractHeadings(markdown: string): HeadingItem[] {
  const headingRegex = /^(#{2,3})\s+(.+)$/gm;
  const headings: HeadingItem[] = [];
  let match;
  while ((match = headingRegex.exec(markdown)) !== null) {
    headings.push({
      id: slugify(match[2]),
      text: match[2].replace(/`/g, ''),
      level: match[1].length,
    });
  }
  return headings;
}

// react-markdown passes its AST `node` to custom components; spread onto a
// DOM element it renders as node="[object Object]".
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function withoutNode<T extends { node?: unknown }>({ node, ...rest }: T) {
  return rest;
}

export default function MarkdownRenderer({ content, toc = true }: MarkdownRendererProps) {
  const [activeId, setActiveId] = useState<string>('');
  const [tocOpen, setTocOpen] = useState(false);
  const headings = useMemo(() => extractHeadings(content), [content]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id);
            break;
          }
        }
      },
      { rootMargin: '-80px 0px -80% 0px' }
    );

    headings.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [headings]);

  const handleTocClick = useCallback(() => setTocOpen(false), []);

  return (
    <div>
      {/* Table of Contents */}
      {toc && <div className="mb-6">
        <button
          onClick={() => setTocOpen(!tocOpen)}
          className="text-xs text-ink-muted hover:text-ink-2 uppercase tracking-wider font-medium flex items-center gap-1.5"
        >
          <span className="text-xs">{tocOpen ? '▼' : '▶'}</span>
          Table of Contents
        </button>
        {tocOpen && (
          <nav className="mt-3 pl-2 border-l-2 border-line space-y-1 max-h-[50vh] overflow-y-auto">
            {headings.map(({ id, text, level }) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={handleTocClick}
                className={`block text-xs leading-relaxed transition-colors ${
                  level === 3 ? 'pl-4' : ''
                } ${
                  activeId === id
                    ? 'text-accent-ink font-medium'
                    : 'text-ink-muted hover:text-ink-2'
                }`}
              >
                {text}
              </a>
            ))}
          </nav>
        )}
      </div>}

      {/* Rendered markdown */}
      <article className="prose prose-sm max-w-none">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            // The page supplies the h1; a markdown h1 renders as h2 so each
            // page has exactly one.
            h1: ({ children, ...rest }) => {
              const text = extractTextFromChildren(children);
              const id = slugify(text);
              return (
                <h2 id={id} className="scroll-mt-20" {...withoutNode(rest)}>
                  <a href={`#${id}`} className="no-underline text-inherit hover:text-accent-ink">
                    {children}
                  </a>
                </h2>
              );
            },
            h2: ({ children, ...rest }) => {
              const text = extractTextFromChildren(children);
              const id = slugify(text);
              return (
                <h2 id={id} className="scroll-mt-20" {...withoutNode(rest)}>
                  <a href={`#${id}`} className="no-underline text-inherit hover:text-accent-ink">
                    {children}
                  </a>
                </h2>
              );
            },
            h3: ({ children, ...rest }) => {
              const text = extractTextFromChildren(children);
              const id = slugify(text);
              return (
                <h3 id={id} className="scroll-mt-20" {...withoutNode(rest)}>
                  <a href={`#${id}`} className="no-underline text-inherit hover:text-accent-ink">
                    {children}
                  </a>
                </h3>
              );
            },
            a: ({ href, children, ...rest }) => (
              <a
                href={href}
                target={href?.startsWith('http') ? '_blank' : undefined}
                rel={href?.startsWith('http') ? 'noopener noreferrer' : undefined}
                {...withoutNode(rest)}
              >
                {children}
              </a>
            ),
            table: ({ children, ...rest }) => (
              <div className="overflow-x-auto -mx-3 px-3">
                <table {...withoutNode(rest)}>{children}</table>
              </div>
            ),
          }}
        >
          {content}
        </ReactMarkdown>
      </article>
    </div>
  );
}
