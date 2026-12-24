/**
 * 宿主侧会话读取：枚举会话目录、解析 zstd 帧与事件流，产出面板要的会话信息。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { readTrash } from './sessions-write.js';
import { runningSet, canOpenWorkspacePath, workspaceMainDirectory } from './workspace.js';
import { ASSISTANT_MESSAGE_PREFIX, LINE_START_BYTE, MAX_PENDING_BYTES, NEWLINE_BYTE, SESSION_TITLE_PREFIX, USER_MESSAGE_PREFIX, ZSTD_MAGIC } from './constants.js';
import { ENGINE_RANGE, dataDir, detectHostVersion, sessionsRoot, trashRoot } from './paths.js';
import { asRecord, assertSessionId, readRegistryState, readState, type RegistryState } from './state.js';
import { EXPORT_FORMATS, PANEL_ID, PLUGIN_VERSION } from '../shared/constants.js';
import type { Bootstrap, SettingsBootstrap } from '../types/api-types.js';
import type { SessionFormatStatus, SessionInfo } from '../types/session.js';

/** 磁盘上发现的一个会话目录（按 `session-` 前缀与目录类型筛过）。 */
export interface SessionDirEntry {
  id: string;
  dir: string;
  group?: string;
  mtimeMs?: number;
}

/** `sessionInfo()` 里不含注册表状态的那半截，缓存的就是它。 */
type SessionBase = Omit<SessionInfo, 'running' | 'archived' | 'pinned' | 'origin' | 'parentSession'>;

interface CachedSessionInfo {
  revision: DshSessionSnapshot['revision'];
  sizeBytes: number;
  dir: string | null;
  info: SessionBase;
}

interface LogSummary {
  title: string;
  messageCount: number;
  eventCount: number;
  lastTime: number;
}

/** 会话信息缓存，键为会话 id；比对 revision、sizeBytes、所在目录三项，任一变化才重算。 */
export const infoCache = new Map<string, CachedSessionInfo>();

/** 扫 `sessions/<分组>/session-*`，列出所有会话目录及其 mtime；根目录读不到时返回空表。 */
export function listSessionDirs(): SessionDirEntry[] {
  const root = sessionsRoot();
  const out: SessionDirEntry[] = [];
  let groups: string[] = [];
  try {
    groups = fs.readdirSync(root);
  } catch {
    return out;
  }
  for (const group of groups) {
    const groupPath = path.join(root, group);
    let groupStat;
    try {
      groupStat = fs.statSync(groupPath);
    } catch {
      continue;
    }
    if (!groupStat.isDirectory()) continue;
    let names: string[] = [];
    try {
      names = fs.readdirSync(groupPath);
    } catch {
      continue;
    }
    for (const entry of names) {
      if (!entry.startsWith('session-')) continue;
      const dir = path.join(groupPath, entry);
      let stat;
      try {
        stat = fs.statSync(dir);
      } catch {
        continue;
      }
      if (!stat.isDirectory()) continue;
      out.push({ id: entry, dir, group, mtimeMs: stat.mtimeMs });
    }
  }
  return out;
}

/** 在会话目录里找日志文件：优先 `.jsonl.zstd`，其次 `.jsonl`，都没有返回 null。 */
export function sessionLogFile(dir: string): string | null {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const log = names.find((n) => n.endsWith('.jsonl.zstd')) ?? names.find((n) => n.endsWith('.jsonl'));
  return log ? path.join(dir, log) : null;
}

/** 递归统计目录占用的字节数，读不出的项直接跳过。 */
export function dirSize(dir: string): number {
  let total = 0;
  let names: fs.Dirent[] = [];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of names) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) total += dirSize(full);
      else total += fs.statSync(full).size;
    } catch {
      /* 跳过读不出的条目 */
    }
  }
  return total;
}

/** 当前 Node 是否自带 zstd 解压能力（0.3 起的会话日志是拼接的 zstd 帧）。 */
export function hasZstd(): boolean {
  return typeof zlib.zstdDecompressSync === 'function';
}

/**
* 判断当前运行时能否一次解出首尾相连的多个 zstd 帧。
*
* DSH 0.3 的会话日志由大量小帧首尾拼接而成。Electron 的 Node 会返回偏移
* 之后的所有帧，其它 Node 构建只返回第一帧。一次探测就能让两种运行时都走对：
* 否则从每个帧起点解码都会把整段尾巴重解一遍，时间和内存都是平方级
* （一个 30 MB 的日志曾把宿主撑到 10 GB 以上、占满一个核，
* 桌面窗口一直握不上手）。
*/
export let zstdMultiFrame: boolean | undefined;

/** 探测运行时能否一次解出连续多个 zstd 帧，结论缓存在 `zstdMultiFrame` 里只探一次。 */
export function zstdDecodesAllFrames(): boolean {
  if (zstdMultiFrame !== undefined) return zstdMultiFrame;
  try {
    const frames = ['1\n', '2\n'].map((text) => zlib.zstdCompressSync(Buffer.from(text, 'utf8')));
    zstdMultiFrame = zlib.zstdDecompressSync(Buffer.concat(frames)).toString('utf8') === '1\n2\n';
  } catch {
    zstdMultiFrame = false;
  }
  return zstdMultiFrame;
}

/** 按文件顺序逐个产出日志帧的解码内容，互不重叠。 */
function* zstdFrames(buffer: Buffer): Generator<Buffer> {
  const first = buffer.indexOf(ZSTD_MAGIC);
  if (first === -1) return;
  if (zstdDecodesAllFrames()) {
    try {
      yield zlib.zstdDecompressSync(buffer.subarray(first));
    } catch {
      /* 读不出的日志解出空内容 */
    }
    return;
  }
  let index = first;
  while (index !== -1) {
    try {
      yield zlib.zstdDecompressSync(buffer.subarray(index));
    } catch {
      /* 不是帧起点，跳过 */
    }
    index = buffer.indexOf(ZSTD_MAGIC, index + 4);
  }
}

/** 解整个 zstd 日志的文本：按帧拼接，跨帧截断的坏行原样保留。导出用。 */
export function readZstdText(file: string): string {
  const buffer = fs.readFileSync(file);
  const chunks: Buffer[] = [];
  for (const frame of zstdFrames(buffer)) chunks.push(frame);
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * 解整个 zstd 日志的事件：在拼接后的字节上逐行扫描，边扫边解析，不额外留一份整份文本。
 * 逐行规则与 `text.split('\n')` 完全一致（按行 trim、空行跳过、非对象丢弃）。
 */
export function readZstdEvents(file: string): Record<string, unknown>[] {
  const buffer = fs.readFileSync(file);
  const chunks: Buffer[] = [];
  for (const frame of zstdFrames(buffer)) chunks.push(frame);
  const joined = Buffer.concat(chunks);
  const events: Record<string, unknown>[] = [];
  let start = 0;
  for (;;) {
    const newline = joined.indexOf(NEWLINE_BYTE, start);
    const end = newline === -1 ? joined.length : newline;
    if (end > start) {
      const trimmed = joined.subarray(start, end).toString('utf8').trim();
      if (trimmed) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          if (parsed && typeof parsed === 'object') events.push(parsed as Record<string, unknown>);
        } catch {
          /* 帧边界上的半行，跳过 */
        }
      }
    }
    if (newline === -1) break;
    start = newline + 1;
  }
  return events;
}

/** 判断 Buffer 是否以指定字节序列开头，避免为此先把整段转成字符串。 */
export function bufferStartsWith(buffer: Buffer, prefix: Buffer): boolean {
  return buffer.length >= prefix.length && buffer.compare(prefix, 0, prefix.length, 0, prefix.length) === 0;
}

/** 摘要扫描状态：解过一次就留在内存里，下次只补文件末尾新增的字节。 */
interface LogTailState {
  /** 已消费到的压缩字节偏移，永远落在帧边界上。 */
  size: number;
  /** 跨帧还没写完的那半行。 */
  pending: Buffer;
  title: string;
  firstUser: string;
  messageCount: number;
  eventCount: number;
  /** 最后一个完整事件行的原始字节，用来取最后活动时间。 */
  lastLine: Buffer | null;
}

/** 摘要缓存上限；会话再多也只留最近的这么多个，避免长期占内存。 */
const SUMMARY_CACHE_LIMIT = 300;

const summaryCache = new Map<string, LogTailState>();

/** 按事件行规则推进计数：只有以 `{` 开头的行才算一条事件。 */
function feedLogLine(state: LogTailState, line: Buffer): void {
  if (line.length === 0 || line[0] !== LINE_START_BYTE) return;
  state.eventCount += 1;
  if (bufferStartsWith(line, SESSION_TITLE_PREFIX)) {
    try {
      const data = asRecord(asRecord(JSON.parse(line.toString('utf8'))).data);
      if (typeof data.title === 'string' && data.title.trim()) state.title = data.title.trim();
    } catch {
      /* 跳过被截断的行 */
    }
    return;
  }
  if (bufferStartsWith(line, USER_MESSAGE_PREFIX)) {
    state.messageCount += 1;
    if (!state.firstUser) {
      try {
        state.firstUser = messageText(asRecord(JSON.parse(line.toString('utf8'))).data);
      } catch {
        /* 跳过被截断的行 */
      }
    }
    return;
  }
  if (bufferStartsWith(line, ASSISTANT_MESSAGE_PREFIX)) state.messageCount += 1;
}

/** 把一段解压结果接到 pending 后面逐行推进，末尾没写完的半行留到下一段。 */
function feedLogBytes(state: LogTailState, decoded: Buffer): void {
  if (decoded.length === 0) return;
  const joined = state.pending.length > 0 ? Buffer.concat([state.pending, decoded]) : decoded;
  let start = 0;
  let lastLine: Buffer | null = null;
  for (;;) {
    const newline = joined.indexOf(NEWLINE_BYTE, start);
    if (newline === -1) break;
    const line = joined.subarray(start, newline);
    if (line.length > 0 && line[0] === LINE_START_BYTE) lastLine = line;
    feedLogLine(state, line);
    start = newline + 1;
  }
  if (lastLine) state.lastLine = Buffer.from(lastLine);
  // 复制一份尾巴，缓存才不会长期持有整块解压结果。
  state.pending = Buffer.from(joined.subarray(start));
  if (state.pending.length > MAX_PENDING_BYTES) {
    feedLogLine(state, state.pending);
    state.pending = Buffer.alloc(0);
  }
}

/**
 * 消费一段压缩字节，返回真正吃掉的字节数——停在最后一个完整帧之后。
 * 尾部还没写完的帧不消费，所以偏移永远落在帧边界上，下次从这里接着解。
 */
function consumeLogBytes(state: LogTailState, buffer: Buffer): number {
  const first = buffer.indexOf(ZSTD_MAGIC);
  if (first === -1) return buffer.length;
  if (zstdDecodesAllFrames()) {
    let decoded: Buffer;
    try {
      decoded = zlib.zstdDecompressSync(buffer.subarray(first));
    } catch {
      // 末尾半帧会让一次性解压整体失败，这一批先不消费，等文件写完整再试。
      return 0;
    }
    // 有的运行时遇到不完整帧不抛错，而是解出空内容；同样按「还没写完」处理。
    if (decoded.length === 0) return 0;
    feedLogBytes(state, decoded);
    return buffer.length;
  }
  const starts: number[] = [];
  for (let at = first; at !== -1; at = buffer.indexOf(ZSTD_MAGIC, at + 4)) starts.push(at);
  let consumed = 0;
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index] as number;
    const nextStart = starts[index + 1];
    const isLast = nextStart === undefined;
    let decoded: Buffer | null = null;
    try {
      decoded = zlib.zstdDecompressSync(buffer.subarray(start));
    } catch {
      decoded = null;
    }
    if (!decoded || decoded.length === 0) {
      // 最后一帧可能正在写入：不消费，留给下次；中间的坏帧跳过，保持原行为。
      if (isLast) break;
      consumed = nextStart;
      continue;
    }
    feedLogBytes(state, decoded);
    consumed = isLast ? buffer.length : nextStart;
  }
  return consumed;
}

/** 把扫描状态转成对外摘要；末尾没写完的半行按原规则临时算一行，不改动状态本身。 */
function summaryOf(state: LogTailState): LogSummary {
  const tail = state.pending;
  const view: LogTailState =
    tail.length === 0
      ? state
      : {
          size: state.size,
          pending: Buffer.alloc(0),
          title: state.title,
          firstUser: state.firstUser,
          messageCount: state.messageCount,
          eventCount: state.eventCount,
          lastLine: state.lastLine,
        };
  if (tail.length > 0) {
    if (tail[0] === LINE_START_BYTE) view.lastLine = tail;
    feedLogLine(view, tail);
  }
  let lastTime = 0;
  if (view.lastLine) {
    try {
      const parsed = asRecord(JSON.parse(view.lastLine.toString('utf8')));
      if (typeof parsed.time === 'number') lastTime = parsed.time;
    } catch {
      /* 跳过被截断的最后一行 */
    }
  }
  return {
    title: view.title || truncate(view.firstUser, 80) || '',
    messageCount: view.messageCount,
    eventCount: view.eventCount,
    lastTime,
  };
}

/**
 * 为会话目录汇总一份 zstd 日志，但不把整份内容读进内存。
 *
 * 目录只需要标题、消息数、事件数和最后时间戳。每条事件行都以
 * `{"type":"<type>"` 开头，所以类型判断只是在 Buffer 上做字节前缀比较；
 * 真正解析的只有标题事件和第一条用户消息，文本原地扫描，不会拆成几十万个
 * 字符串。
 *
 * 会话日志只追加、不改写，所以这里按「已消费字节偏移 + 未完结的半行」缓存扫描状态：
 * 文件长度没变直接返回缓存，变长只读新增的那一段；文件变短（被替换）才整份重来。
 */
export function summarizeZstdLog(file: string): LogSummary {
  let size = 0;
  try {
    size = fs.statSync(file).size;
  } catch {
    size = 0;
  }
  const cached = summaryCache.get(file);
  if (cached && cached.size === size) {
    summaryCache.delete(file);
    summaryCache.set(file, cached);
    return summaryOf(cached);
  }
  let state: LogTailState;
  if (cached && size > cached.size) {
    state = cached;
    const length = size - cached.size;
    let read = 0;
    const chunk = Buffer.allocUnsafe(length);
    try {
      const fd = fs.openSync(file, 'r');
      try {
        read = fs.readSync(fd, chunk, 0, length, cached.size);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      read = 0;
    }
    if (read > 0) {
      state.size = cached.size + consumeLogBytes(state, chunk.subarray(0, read));
    }
  } else {
    const buffer = fs.readFileSync(file);
    state = {
      size: 0,
      pending: Buffer.alloc(0),
      title: '',
      firstUser: '',
      messageCount: 0,
      eventCount: 0,
      lastLine: null,
    };
    state.size = consumeLogBytes(state, buffer);
  }
  summaryCache.delete(file);
  summaryCache.set(file, state);
  while (summaryCache.size > SUMMARY_CACHE_LIMIT) {
    const oldest = summaryCache.keys().next();
    if (oldest.done) break;
    summaryCache.delete(oldest.value);
  }
  return summaryOf(state);
}

/** 走宿主的 sessionPersistence 打开会话读事件，打不开或读失败都返回空数组；句柄必定关闭。 */
export async function readEventsViaPersistence(ctx: DshHostCtx, id: string): Promise<unknown[]> {
  let handle: DshSessionHandle;
  try {
    handle = await ctx.sessionPersistence.open(id, 'read');
  } catch {
    return [];
  }
  try {
    const result = await handle.read();
    return Array.isArray(result?.events) ? (result.events as unknown[]) : [];
  } catch {
    return [];
  } finally {
    try {
      await handle.close();
    } catch {
      /* ignore */
    }
  }
}

/** 从一条消息里取正文：先看 `content`，再看 `message.content`，最后退到 `text` 字段。 */
export function messageText(data: unknown): string {
  const row = asRecord(data);
  const direct = contentTextOf(row.content);
  if (direct) return direct;
  // 助手事件把模型消息放在 `data.message` 里。
  const nested = contentTextOf(asRecord(row.message).content);
  if (nested) return nested;
  if (typeof row.text === 'string' && row.text.trim()) return row.text.trim();
  return '';
}

/** 压掉换行与多余空白后截到指定长度，超出时以省略号收尾。 */
export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
* 提示正文是纯文本：去掉模型写的 Markdown，
* 别让 `**粗体**`、`` `代码` `` 漏进 Windows 通知里。
*/
export function stripMarkdown(text: unknown): string {
  return String(text ?? '')
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, ' $1 ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+/gm, '')
    .replace(/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/gm, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(^|[^\w])_([^_\n]+)_(?![\w])/g, '$1$2')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\|/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

/**
 * 直接遍历事件算标题、消息数与最后时间，作为读不到 zstd 摘要时的兜底。
 * 标题按「标题事件 → 首条用户消息 → 传入的兜底标题」依次回退。
 */
export function deriveFromEvents(
  events: unknown[],
  fallbackTitle: string | null | undefined,
): { title: string; messageCount: number; lastTime: number } {
  let title = '';
  let firstUser = '';
  let messages = 0;
  let lastTime = 0;
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const row = asRecord(event);
    if (typeof row.time === 'number' && row.time > lastTime) lastTime = row.time;
    if (row.type === 'session/title') {
      const data = asRecord(row.data);
      if (typeof data.title === 'string') {
        const candidate = data.title.trim();
        if (candidate) title = candidate;
      }
    }
    if (row.type === 'user/message') {
      messages += 1;
      if (!firstUser) firstUser = messageText(row.data);
    } else if (row.type === 'assistant/message') {
      messages += 1;
    }
  }
  return {
    title: title || truncate(firstUser, 80) || truncate(fallbackTitle ?? '', 80) || '',
    messageCount: messages,
    lastTime,
  };
}

/**
 * 组装单个会话的完整信息：缓存命中就不读盘，否则用 zstd 摘要（读不到再退回事件流）重算，
 * 最后叠加注册表里的运行、归档、置顶与来源字段。
 */
export async function sessionInfo(
  ctx: DshHostCtx,
  id: string,
  snapshot: DshSessionSnapshot | null | undefined,
  dirMap: Map<string, SessionDirEntry>,
  runningSet: Set<string>,
  registry: RegistryState,
): Promise<SessionInfo> {
  const found = dirMap.get(id);
  const dir = found?.dir ?? null;
  const logFile = dir ? sessionLogFile(dir) : null;
  let sizeBytes = typeof snapshot?.sizeBytes === 'number' ? snapshot.sizeBytes : -1;
  if (sizeBytes < 0) {
    try {
      sizeBytes = logFile ? (await fs.promises.stat(logFile)).size : dirSize(dir ?? '');
    } catch {
      sizeBytes = 0;
    }
  }
  const revision = snapshot?.revision;
  const cached = infoCache.get(id);
  let base: SessionBase;
  if (cached && cached.revision === revision && cached.sizeBytes === sizeBytes && cached.dir === dir) {
    base = cached.info;
  } else {
    let events: unknown[] = [];
    let summary: LogSummary | null = null;
    if (logFile && hasZstd()) {
      try {
        summary = summarizeZstdLog(logFile);
      } catch {
        summary = null;
      }
    }
    if (!summary) {
      events = await readEventsViaPersistence(ctx, id);
    }
    const derived = summary
      ? { title: summary.title, messageCount: summary.messageCount, lastTime: summary.lastTime }
      : deriveFromEvents(events, '');
    const eventCount = summary ? summary.eventCount : events.length;
    const createdAt = snapshot?.header?.createdAt;
    /* 同一个会话的 mtime 只取一次，createAt 与 updatedAt 共用，省掉一次 stat。 */
    const fallbackMtime = await safeMtimeAsync(logFile);
    base = {
      id,
      title: derived.title || snapshot?.header?.id || id,
      sizeBytes,
      eventCount: eventCount > 0 ? eventCount : snapshot?.eventCount ?? 0,
      messageCount: derived.messageCount,
      blank: derived.messageCount === 0,
      createdAt: typeof createdAt === 'number' ? createdAt : (dir ? fallbackMtime : Date.now()),
      updatedAt: derived.lastTime || fallbackMtime || Date.now(),
      formatStatus: (snapshot?.formatStatus ?? 'current') as SessionFormatStatus,
      missingLog: !logFile,
      hasTitle: Boolean(derived.title),
    };
    infoCache.set(id, { revision, sizeBytes, dir, info: base });
  }
  return {
    ...base,
    running: runningSet.has(id),
    archived: registry.archived.has(id),
    pinned: registry.pinned.has(id),
    origin: typeof snapshot?.header?.origin === 'string' ? snapshot.header.origin : '',
    parentSession: typeof snapshot?.header?.parentSession === 'string' ? snapshot.header.parentSession : '',
  };
}

/** 取文件 mtime（毫秒取整），文件为空或读不到时返回 0。 */
export function safeMtime(file: string | null): number {
  try {
    return file ? Math.round(fs.statSync(file).mtimeMs) : 0;
  } catch {
    return 0;
  }
}

/** `safeMtime` 的异步版本：组装会话信息时用，避免同步阻塞事件循环。 */
async function safeMtimeAsync(file: string | null): Promise<number> {
  try {
    return file ? Math.round((await fs.promises.stat(file)).mtimeMs) : 0;
  } catch {
    return 0;
  }
}

/** 全量构建首屏数据：状态、注册表、运行态、快照与目录一并读入，再按工作区归类会话。 */
export async function buildBootstrap(ctx: DshHostCtx): Promise<Bootstrap> {
  const state = readState();
  const registry = readRegistryState();
  const running = await runningSet(ctx);

  let snapshots: DshSessionSnapshot[] = [];
  try {
    snapshots = await ctx.sessionPersistence.list();
  } catch {
    snapshots = [];
  }
  const snapshotMap = new Map<string, DshSessionSnapshot>();
  for (const snapshot of snapshots) {
    const headerId = snapshot?.header?.id;
    if (typeof headerId === 'string' && headerId) snapshotMap.set(headerId, snapshot);
  }

  const dirMap = new Map(listSessionDirs().map((entry): [string, SessionDirEntry] => [entry.id, entry]));

  let registryWorkspaces: DshWorkspace[] = [];
  try {
    registryWorkspaces = ctx.workspaceRegistry.list();
  } catch {
    registryWorkspaces = [];
  }
  const cache = new Map<string, SessionInfo>();
  const workspaces: Bootstrap['workspaces'] = [];
  for (const workspace of registryWorkspaces) {
    const sessions: SessionInfo[] = [];
    for (const id of workspace.sessionIds) {
      let info = cache.get(id);
      if (!info) {
        info = await sessionInfo(ctx, id, snapshotMap.get(id), dirMap, running, registry);
        cache.set(id, info);
      }
      sessions.push(info);
    }
    sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    workspaces.push({
      id: workspace.id,
      title: workspace.title ?? '',
      path: workspaceMainDirectory(ctx, workspace),
      createdAt: workspace.createdAt ?? 0,
      updatedAt: workspace.updatedAt ?? 0,
      sessions,
    });
  }

  return {
    version: PLUGIN_VERSION,
    engineRange: ENGINE_RANGE,
    dshVersion: detectHostVersion(),
    panelId: PANEL_ID,
    state,
    workspaces,
    trash: readTrash(),
    canOpenPath: canOpenWorkspacePath(ctx),
    exportFormats: EXPORT_FORMATS,
    paths: { sessionsRoot: sessionsRoot(), dataDir: dataDir(), trashDir: trashRoot() },
  };
}

/** 设置页用的小读取：不建会话目录，不解码日志。 */
export function buildSettingsBootstrap(ctx: DshHostCtx): SettingsBootstrap {
  return {
    version: PLUGIN_VERSION,
    engineRange: ENGINE_RANGE,
    dshVersion: detectHostVersion(),
    panelId: PANEL_ID,
    state: readState(),
    trash: readTrash(),
    canOpenPath: canOpenWorkspacePath(ctx),
    exportFormats: EXPORT_FORMATS,
    paths: { sessionsRoot: sessionsRoot(), dataDir: dataDir(), trashDir: trashRoot() },
  };
}

interface BootstrapMemo {
  at: number;
  value: Bootstrap | null;
  pending: Promise<Bootstrap> | null;
}

/** 首屏数据的内存缓存：`pending` 用来合并并发请求，避免同一时刻重复全量扫描。 */
export const bootstrapMemo: BootstrapMemo = { at: 0, value: null, pending: null };

/** 首屏缓存 2 秒：足以挡住同一帧内的多次请求，又不至于让界面看到明显过期的数据。 */
export const BOOTSTRAP_MEMO_TTL = 2000;

/** 让首屏缓存立刻失效，写操作之后调用。 */
export function invalidateBootstrap(): void {
  bootstrapMemo.at = 0;
}

/** 带缓存的首屏读取：缓存新鲜时直接返回，正在构建时复用同一个 Promise。 */
export async function bootstrapCached(ctx: DshHostCtx): Promise<Bootstrap> {
  const now = Date.now();
  if (bootstrapMemo.value && now - bootstrapMemo.at < BOOTSTRAP_MEMO_TTL) return bootstrapMemo.value;
  if (bootstrapMemo.pending) return bootstrapMemo.pending;
  bootstrapMemo.pending = buildBootstrap(ctx)
    .then((value) => {
      bootstrapMemo.value = value;
      bootstrapMemo.at = Date.now();
      return value;
    })
    .finally(() => {
      bootstrapMemo.pending = null;
    });
  return bootstrapMemo.pending;
}

/** 详情刷新的并发上限：宿主 stat 走 IPC，串行往返会随会话数线性变慢。 */
const STATUS_CONCURRENCY = 8;

/** 按下标并发跑一批任务，结果落回原下标；单个任务抛错记 undefined，不影响其他任务。 */
async function runByIndex<T>(total: number, limit: number, task: (index: number) => Promise<T>): Promise<(T | undefined)[]> {
  const results: (T | undefined)[] = new Array(total);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= total) return;
      try {
        results[index] = await task(index);
      } catch {
        results[index] = undefined;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, total) }, worker));
  return results;
}

/**
* 为一小批会话刷新展示用元数据。会话目录（成员、运行中、标题）已由客户端
* 持有，这里只算需要访问存储的字段：`stat()` 只读头部和 revision，不解码
* 日志；`sessionInfo` 对安静会话复用它的单会话缓存。这样实时刷新的代价
* 大约是每个有变化的会话读一次头部，而不是整轮启动扫描。
*/
export async function sessionDetails(ctx: DshHostCtx, payload: unknown): Promise<{ sessions: SessionInfo[] }> {
  const raw = asRecord(payload).sessionIds;
  const rawIds: unknown[] = Array.isArray(raw) ? raw : [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const rawId of rawIds) {
    let id: string;
    try {
      id = assertSessionId(rawId);
    } catch {
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= 200) break;
  }
  if (ids.length === 0) return { sessions: [] };

  let registry: RegistryState;
  try {
    registry = readRegistryState();
  } catch {
    registry = { archived: new Set<string>(), pinned: new Set<string>() };
  }

  const snapshots = new Map<string, DshSessionSnapshot>();
  const dirMap = new Map<string, SessionDirEntry>();
  const missing: string[] = [];
  const statResults = await runByIndex(ids.length, STATUS_CONCURRENCY, async (index) => {
    const id = ids[index] as string;
    try {
      return await ctx.sessionPersistence.stat(id);
    } catch {
      return null;
    }
  });
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index] as string;
    const snapshot = statResults[index] ?? null;
    if (!snapshot) {
      missing.push(id);
      continue;
    }
    snapshots.set(id, snapshot);
    const location = asRecord(snapshot.location);
    const logPath = location.kind === 'jsonl' && typeof location.path === 'string' ? location.path : '';
    if (logPath) dirMap.set(id, { id, dir: path.dirname(logPath) });
  }
  if (missing.length > 0) {
    const missingIds = new Set(missing);
    try {
      for (const entry of listSessionDirs()) {
        if (missingIds.has(entry.id) && !dirMap.has(entry.id)) dirMap.set(entry.id, entry);
      }
    } catch {
      /* 目录扫描只作尽力处理 */
    }
  }

  const infos = await runByIndex(ids.length, STATUS_CONCURRENCY, (index) => {
    const id = ids[index] as string;
    return sessionInfo(ctx, id, snapshots.get(id), dirMap, new Set<string>(), registry);
  });
  const sessions: SessionInfo[] = [];
  for (const info of infos) {
    if (info) sessions.push(info);
  }
  return { sessions };
}

/** 从 content 数组里拼出所有 text 块，块间空一行。 */
export function contentTextOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const part of content) {
    const row = asRecord(part);
    if (row.type === 'text' && typeof row.text === 'string' && row.text.trim() !== '') {
      parts.push(row.text);
    }
  }
  return parts.join('\n\n').trim();
}

/** 从 content 数组里拼出所有 reasoning 块，块间空一行。 */
export function contentReasoningOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const part of content) {
    const row = asRecord(part);
    if (row.type === 'reasoning' && typeof row.text === 'string' && row.text.trim() !== '') {
      parts.push(row.text);
    }
  }
  return parts.join('\n\n').trim();
}
