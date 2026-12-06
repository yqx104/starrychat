import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';
import { extractText as extractPdfText } from 'unpdf';
import { stripHiddenDomNodes, stripInvisibleUnicode } from './visibility.ts';

export class UnsupportedContentTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedContentTypeError';
  }
}

export interface ExtractedDocument {
  kind: 'html' | 'markdown' | 'text' | 'json' | 'pdf';
  contentType: string;
  title?: string;
  pages?: number;
  content: string;
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseContentType(header: string | undefined): { mime: string; charset?: string } {
  if (!header) return { mime: '' };
  const parts = header.split(';').map(part => part.trim());
  const mime = (parts[0] ?? '').toLowerCase();
  let charset: string | undefined;
  for (const param of parts.slice(1)) {
    const match = /^charset\s*=\s*"?([^";\s]+)"?$/i.exec(param);
    if (match) {
      charset = match[1].toLowerCase();
      break;
    }
  }
  return { mime, charset };
}

function decodeTextBuffer(buffer: Buffer, charset?: string): string {
  if (charset) {
    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      // Fall back to UTF-8 when an unknown charset label is returned.
    }
  }
  return new TextDecoder('utf-8').decode(buffer);
}

function isPdfMagic(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function isHtmlLikeBuffer(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html') || sample.startsWith('<head') || sample.startsWith('<body');
}

function createTurndown(): TurndownService {
  const turndown = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  });

  turndown.remove(['script', 'style', 'noscript', 'iframe', 'canvas', 'object', 'embed']);
  turndown.addRule('stripSvg', {
    filter: node => node.nodeName.toLowerCase() === 'svg',
    replacement: () => '',
  });

  // Drop huge inline base64 data-URI images that waste context tokens.
  turndown.addRule('stripDataUriImages', {
    filter: node => {
      if (node.nodeName !== 'IMG') return false;
      const src = (node as unknown as { getAttribute?(name: string): string | null }).getAttribute?.('src') ?? '';
      return src.trim().toLowerCase().startsWith('data:');
    },
    replacement: (_content, node) => {
      const alt = (node as unknown as { getAttribute?(name: string): string | null }).getAttribute?.('alt')?.trim();
      return alt ? `[image: ${alt}]` : '';
    },
  });

  return turndown;
}

function extractHtmlDocument(html: string, finalUrl: string, mime: string): ExtractedDocument {
  const { document } = parseHTML(html);

  // Inject <base> so Readability resolves relative links when available.
  try {
    const head = document.head ?? document.documentElement;
    if (head && !document.querySelector('base')) {
      const base = document.createElement('base');
      base.setAttribute('href', finalUrl);
      head.insertBefore(base, head.firstChild);
    }
  } catch {
    // Non-fatal if linkedom cannot attach base element.
  }

  stripHiddenDomNodes(document);

  const fallbackTitle = stripInvisibleUnicode(document.title ?? '').trim() || undefined;
  const fallbackBodyHtml = document.body?.innerHTML ?? '';

  let articleTitle: string | undefined = fallbackTitle;
  let contentHtml = fallbackBodyHtml;

  try {
    const reader = new Readability(document as unknown as Document);
    const article = reader.parse();
    if (article?.content && article.content.trim().length > 0) {
      contentHtml = article.content;
      const parsedTitle = stripInvisibleUnicode(article.title ?? '').trim();
      if (parsedTitle) articleTitle = parsedTitle;
    }
  } catch {
    // Fall back to sanitized body HTML if Readability fails on unconventional DOMs.
  }

  const turndown = createTurndown();
  let markdown = '';
  try {
    markdown = turndown.turndown(contentHtml);
  } catch {
    markdown = document.body?.textContent ?? '';
  }

  const cleaned = normalizeWhitespace(stripInvisibleUnicode(markdown));
  return {
    kind: 'html',
    contentType: mime || 'text/html',
    title: articleTitle,
    content: cleaned,
  };
}

async function extractPdfDocument(buffer: Buffer, mime: string): Promise<ExtractedDocument> {
  const result = await extractPdfText(new Uint8Array(buffer), { mergePages: false });
  const pages = result.totalPages;
  const pageTexts = result.text.map(page => normalizeWhitespace(stripInvisibleUnicode(page)));
  const nonEmptyPages = pageTexts.filter(Boolean);

  let content: string;
  if (nonEmptyPages.length === 0) {
    content = '(PDF 中未提取到可选中文本，可能是纯扫描图片型 PDF)';
  } else if (pages <= 1) {
    content = nonEmptyPages.join('\n\n');
  } else {
    content = pageTexts
      .map((text, index) => (text ? `--- Page ${index + 1} ---\n${text}` : ''))
      .filter(Boolean)
      .join('\n\n');
  }

  return {
    kind: 'pdf',
    contentType: mime || 'application/pdf',
    pages,
    content,
  };
}

function extractJsonDocument(rawText: string, mime: string): ExtractedDocument {
  const cleanedRaw = stripInvisibleUnicode(rawText).trim();
  try {
    const parsed = JSON.parse(cleanedRaw);
    return {
      kind: 'json',
      contentType: mime || 'application/json',
      content: JSON.stringify(parsed, null, 2),
    };
  } catch {
    return {
      kind: 'json',
      contentType: mime || 'application/json',
      content: normalizeWhitespace(cleanedRaw),
    };
  }
}

export function isPdfContentType(contentTypeHeader: string | undefined, urlPath: string): boolean {
  const { mime } = parseContentType(contentTypeHeader);
  if (mime === 'application/pdf') return true;
  if ((!mime || mime === 'application/octet-stream') && urlPath.toLowerCase().endsWith('.pdf')) return true;
  return false;
}

export async function extractDocument(
  buffer: Buffer,
  contentTypeHeader: string | undefined,
  finalUrl: string,
): Promise<ExtractedDocument> {
  const { mime, charset } = parseContentType(contentTypeHeader);
  let pathname = '';
  try {
    pathname = new URL(finalUrl).pathname.toLowerCase();
  } catch {
    pathname = '';
  }

  if (mime === 'application/pdf' || isPdfMagic(buffer)) {
    return extractPdfDocument(buffer, mime || 'application/pdf');
  }

  if (mime === 'application/json' || mime.endsWith('+json')) {
    return extractJsonDocument(decodeTextBuffer(buffer, charset), mime);
  }

  if (mime === 'text/markdown' || mime === 'text/x-markdown') {
    return {
      kind: 'markdown',
      contentType: mime,
      content: normalizeWhitespace(stripInvisibleUnicode(decodeTextBuffer(buffer, charset))),
    };
  }

  if (mime === 'text/html' || mime === 'application/xhtml+xml') {
    return extractHtmlDocument(decodeTextBuffer(buffer, charset), finalUrl, mime);
  }

  if (
    mime.startsWith('text/') ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/x-yaml' ||
    mime === 'application/yaml' ||
    mime.endsWith('+xml')
  ) {
    return {
      kind: pathname.endsWith('.md') || pathname.endsWith('.markdown') ? 'markdown' : 'text',
      contentType: mime,
      content: normalizeWhitespace(stripInvisibleUnicode(decodeTextBuffer(buffer, charset))),
    };
  }

  if (!mime) {
    if (pathname.endsWith('.json')) {
      return extractJsonDocument(decodeTextBuffer(buffer, charset), 'application/json');
    }
    if (pathname.endsWith('.md') || pathname.endsWith('.markdown')) {
      return {
        kind: 'markdown',
        contentType: 'text/markdown',
        content: normalizeWhitespace(stripInvisibleUnicode(decodeTextBuffer(buffer, charset))),
      };
    }
    if (isHtmlLikeBuffer(buffer)) {
      return extractHtmlDocument(decodeTextBuffer(buffer, charset), finalUrl, 'text/html');
    }
    if (pathname.endsWith('.txt')) {
      return {
        kind: 'text',
        contentType: 'text/plain',
        content: normalizeWhitespace(stripInvisibleUnicode(decodeTextBuffer(buffer, charset))),
      };
    }
  }

  throw new UnsupportedContentTypeError(
    `不支持的内容类型 "${mime || 'unknown'}"，目前仅支持 HTML、Markdown、纯文本、JSON 和 PDF`,
  );
}
