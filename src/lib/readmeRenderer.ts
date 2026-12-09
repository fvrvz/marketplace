import { marked } from 'marked';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import go from 'highlight.js/lib/languages/go';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('shell', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('go', go);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('rs', rust);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('yml', yaml);

marked.setOptions({
  gfm: true,
  breaks: false,
});

export interface ReadmeRenderContext {
  readonly repo?: string | null;
  readonly branch?: string;
}

function isRelativeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(trimmed);
}

function resolveRepoAssetUrl(rawPath: string, repo: string, branch: string, kind: 'raw' | 'blob'): string {
  const cleaned = rawPath.trim().replace(/^\.\//, '').replace(/^\/+/, '');
  if (kind === 'raw') {
    return `https://raw.githubusercontent.com/${repo}/${branch}/${cleaned}`;
  }
  return `https://github.com/${repo}/blob/${branch}/${cleaned}`;
}

function sanitizeAndEnhanceHtml(html: string, ctx: ReadmeRenderContext): string {
  const stripped = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');

  if (typeof document === 'undefined') return stripped;

  const tpl = document.createElement('template');
  tpl.innerHTML = stripped;

  const repo = ctx.repo?.trim();
  const branch = ctx.branch?.trim() || 'main';

  if (repo) {
    tpl.content.querySelectorAll<HTMLImageElement>('img[src]').forEach((img) => {
      const src = img.getAttribute('src') ?? '';
      if (isRelativeUrl(src)) {
        img.setAttribute('src', resolveRepoAssetUrl(src, repo, branch, 'raw'));
      }
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
    });

    tpl.content.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
      const href = a.getAttribute('href') ?? '';
      if (isRelativeUrl(href)) {
        a.setAttribute('href', resolveRepoAssetUrl(href, repo, branch, 'blob'));
      }
      if (!href.startsWith('#')) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });
  }

  tpl.content.querySelectorAll<HTMLElement>('pre code').forEach((block) => {
    const langClass = Array.from(block.classList).find((c) => c.startsWith('language-'));
    const lang = langClass ? langClass.slice('language-'.length).toLowerCase() : '';
    try {
      if (lang && hljs.getLanguage(lang)) {
        block.innerHTML = hljs.highlight(block.textContent ?? '', { language: lang }).value;
        block.classList.add('hljs');
      } else if ((block.textContent ?? '').trim().length > 0) {
        block.innerHTML = hljs.highlightAuto(block.textContent ?? '').value;
        block.classList.add('hljs');
      }
    } catch {
      // keep plain code block if highlighting fails
    }
  });

  return tpl.innerHTML;
}

export async function renderReadmeHtml(
  markdown: string,
  ctx: ReadmeRenderContext = {},
): Promise<string> {
  const raw = await marked.parse(markdown);
  return sanitizeAndEnhanceHtml(raw, ctx);
}
