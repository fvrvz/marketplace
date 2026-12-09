import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: false,
});

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

export async function renderReadmeHtml(markdown: string): Promise<string> {
  const raw = await marked.parse(markdown);
  return sanitizeHtml(raw);
}
