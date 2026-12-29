/**
 * 宿主侧导出：把事件流转成 Markdown / 纯文本 / HTML。
 */
import fs from 'node:fs';
import { contentReasoningOf, contentTextOf, hasZstd, listSessionDirs, readEventsViaPersistence, readZstdText, sessionLogFile } from './sessions-read.js';
import { asRecord, assertSessionId, fail } from './state.js';
import { EXPORT_MIME, HTML_EXPORT_STYLE } from '../shared/constants.js';
import { normalizeExportFormat } from '../shared/defaults.js';
import type { ExportFormat } from '../types/state.js';

/** 导出文件里的一段消息：用户或助手，带该段的思考与工具调用。 */
export interface TranscriptBlock {
  kind: 'user' | 'assistant';
  text: string;
  reasoning: string;
  tools: string[];
}

/** 导出文件头部的元信息。 */
export interface ExportMeta {
  title: string;
  sessionId: string;
  cwd: string;
  updatedAt: number;
}

/** 一次导出的结果：内容与落盘信息，客户端据此保存文件。 */
export interface ExportResult {
  sessionId: string;
  format: ExportFormat;
  mime: string;
  encoding: 'base64' | 'utf8';
  fileName: string;
  content: string;
  bytes: number;
}

/** HTML 转义：五个特殊字符全覆盖，导出 HTML 时所有用户内容都要过它。 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 时间戳格式化成 `YYYY-MM-DD HH:mm:ss UTC`，拿不到合法值就用当前时间。 */
export function formatExportTime(value: unknown): string {
  const ms = typeof value === 'number' && Number.isFinite(value) ? value : Date.now();
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

/** 事件流折成「用户 / 助手」块：连续的助手消息合并成一段，思考与工具调用按序累积。 */
export function transcriptBlocks(events: unknown[]): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  let pending: TranscriptBlock | null = null;
  const flush = (): void => {
    if (!pending) return;
    blocks.push(pending);
    pending = null;
  };
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const row = asRecord(event);
    const data = asRecord(row.data);
    if (row.type === 'user/message') {
      flush();
      const text = contentTextOf(data.content);
      if (text) blocks.push({ kind: 'user', text, reasoning: '', tools: [] });
      continue;
    }
    if (row.type !== 'assistant/message') continue;
    const message = asRecord(data.message);
    const content: unknown[] = Array.isArray(message.content) ? message.content : [];
    const tools: string[] = [];
    for (const part of content) {
      const chunk = asRecord(part);
      if (chunk.type !== 'tool-call') continue;
      const toolName = typeof chunk.name === 'string'
        ? chunk.name
        : typeof chunk.toolName === 'string' ? chunk.toolName : 'tool';
      tools.push(toolName);
    }
    const text = contentTextOf(content);
    const reasoning = contentReasoningOf(content);
    if (!text && !reasoning && tools.length === 0) continue;
    if (!pending) pending = { kind: 'assistant', text: '', reasoning: '', tools: [] };
    if (text) pending.text = pending.text ? `${pending.text}\n\n${text}` : text;
    if (reasoning) pending.reasoning = pending.reasoning ? `${pending.reasoning}\n\n${reasoning}` : reasoning;
    for (const toolName of tools) pending.tools.push(toolName);
  }
  flush();
  return blocks;
}

/** 与面板一致的消息条数：用户消息与助手消息事件之和。 */
export function countMessages(events: unknown[]): number {
  let total = 0;
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const type = asRecord(event).type;
    if (type === 'user/message' || type === 'assistant/message') total += 1;
  }
  return total;
}

/** 导出文件头部的五行元信息：会话 id、工作区、最后活动、对话轮次与消息总数。 */
export function exportMetaLines(meta: ExportMeta, rounds: number, messages: number): string[] {
  return [
    `会话 ID：${meta.sessionId}`,
    `工作区：${meta.cwd || '—'}`,
    `最后活动：${formatExportTime(meta.updatedAt)}`,
    `对话轮次：${rounds}`,
    `消息总数：${messages}`,
  ];
}

/** 生成 Markdown：思考与工具调用收进 `<details>` 折叠，块之间用分隔线。 */
export function buildMarkdownExport(meta: ExportMeta, blocks: TranscriptBlock[], messages: number): string {
  const lines = [
    `# ${meta.title}`,
    '',
    ...exportMetaLines(meta, blocks.length, messages).map((line) => `> ${line}`),
    '',
    '---',
    '',
  ];
  blocks.forEach((block, index) => {
    const role = block.kind === 'user' ? '用户' : '助手';
    lines.push(`**${role}**`, '');
    if (block.text) lines.push(block.text, '');
    if (block.reasoning) {
      lines.push('<details>', '<summary>思考过程</summary>', '', block.reasoning, '', '</details>', '');
    }
    if (block.tools.length > 0) {
      lines.push('<details>', `<summary>工具调用（${block.tools.length} 次）</summary>`, '');
      for (const toolName of block.tools) lines.push(`- ${toolName}`);
      lines.push('', '</details>', '');
    }
    if (index < blocks.length - 1) lines.push('---', '');
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** 生成纯文本：思考缩进两格、工具调用压成一行，最后压缩连续空行。 */
export function buildTextExport(meta: ExportMeta, blocks: TranscriptBlock[], messages: number): string {
  const lines = [meta.title, '', ...exportMetaLines(meta, blocks.length, messages), '', '----------', ''];
  for (const block of blocks) {
    lines.push(`[${block.kind === 'user' ? '用户' : '助手'}]`, '');
    if (block.text) lines.push(block.text, '');
    if (block.reasoning) {
      lines.push('〔思考〕');
      for (const line of block.reasoning.split('\n')) lines.push(`  ${line}`);
      lines.push('');
    }
    if (block.tools.length > 0) lines.push(`（工具调用：${block.tools.join('、')}）`, '');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** 生成自带样式、无外部依赖的单文件 HTML，跟随系统深浅色。 */
export function buildHtmlExport(meta: ExportMeta, blocks: TranscriptBlock[], messages: number): string {
  const sections = blocks.map((block) => {
    const reasoning = block.reasoning
      ? `\n      <details class="reasoning"><summary>思考过程</summary><pre>${escapeHtml(block.reasoning)}</pre></details>`
      : '';
    const tools = block.tools.length > 0
      ? `\n      <details class="tools"><summary>工具调用（${block.tools.length} 次）</summary><ul>${block.tools.map((toolName) => `<li>${escapeHtml(toolName)}</li>`).join('')}</ul></details>`
      : '';
    return `    <section class="msg ${block.kind}">
      <div class="role">${block.kind === 'user' ? '用户' : '助手'}</div>
      <div class="text">${escapeHtml(block.text)}</div>${reasoning}${tools}
    </section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.title)}</title>
<style>${HTML_EXPORT_STYLE}</style>
</head>
<body>
<main>
  <h1>${escapeHtml(meta.title)}</h1>
  <p class="meta">${escapeHtml(exportMetaLines(meta, blocks.length, messages).join('\n'))}</p>
${sections}
</main>
</body>
</html>
`;
}

/**
 * 导出会话：zstd / jsonl 直接回原始日志字节，md / txt / html 由事件流重新排版。
 * 拿不到原始日志时退回 persistence 读事件；两者都空则报错。
 */
export async function exportSession(ctx: DshHostCtx, payload: unknown): Promise<ExportResult> {
  const body = asRecord(payload);
  const id = assertSessionId(body.sessionId);
  const format = normalizeExportFormat(body.format);
  const dir = listSessionDirs().find((entry) => entry.id === id);
  const logFile = dir ? sessionLogFile(dir.dir) : null;

  if (format === 'zstd') {
    if (!logFile) throw fail('EXPORT_UNAVAILABLE', '找不到这个会话的原始日志文件。');
    const buffer = fs.readFileSync(logFile);
    return {
      sessionId: id,
      format,
      mime: EXPORT_MIME[format],
      encoding: 'base64',
      fileName: `${id}.jsonl.zstd`,
      content: buffer.toString('base64'),
      bytes: buffer.length,
    };
  }

  let text = '';
  if (logFile && hasZstd()) {
    try {
      text = readZstdText(logFile);
    } catch {
      text = '';
    }
  }
  if (!text) {
    const events = await readEventsViaPersistence(ctx, id);
    text = events.map((event) => JSON.stringify(event)).join('\n');
  }
  if (!text) throw fail('EXPORT_EMPTY', '这个会话没有可导出的日志。');

  if (format === 'jsonl') {
    return {
      sessionId: id,
      format,
      mime: EXPORT_MIME[format],
      encoding: 'utf8',
      fileName: `${id}.jsonl`,
      content: text,
      bytes: Buffer.byteLength(text, 'utf8'),
    };
  }

  const events: unknown[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as unknown);
    } catch {
      /* 跳过格式坏掉的行，不让整次导出失败 */
    }
  }
  const header = events.find((event) => asRecord(event).type === 'session') ?? {};
  let derivedTitle = '';
  for (const event of events) {
    const row = asRecord(event);
    const data = asRecord(row.data);
    if (row.type === 'session/title' && typeof data.title === 'string') {
      derivedTitle = data.title;
    }
  }
  const blocks = transcriptBlocks(events);
  const messages = countMessages(events);
  const title = String(body.title ?? '').trim();
  const updatedAt = typeof body.updatedAt === 'number' ? body.updatedAt : Date.now();
  const meta: ExportMeta = {
    title: title || derivedTitle || `会话 ${id}`,
    sessionId: id,
    cwd: typeof asRecord(header).cwd === 'string' ? (asRecord(header).cwd as string) : '',
    updatedAt,
  };
  const bodyText = format === 'md'
    ? buildMarkdownExport(meta, blocks, messages)
    : format === 'txt'
      ? buildTextExport(meta, blocks, messages)
      : buildHtmlExport(meta, blocks, messages);
  return {
    sessionId: id,
    format,
    mime: EXPORT_MIME[format],
    encoding: 'utf8',
    fileName: `${id}.${format}`,
    content: bodyText,
    bytes: Buffer.byteLength(bodyText, 'utf8'),
  };
}
