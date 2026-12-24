/**
 * 宿主侧会话写操作：移入回收站、恢复、彻底删除与空会话清理。
 */
import fs from 'node:fs';
import path from 'node:path';
import { dirSize, listSessionDirs, sessionInfo, type SessionDirEntry } from './sessions-read.js';
import { attachSession, detachSession, runningSet, workspaceContaining, workspaceMainDirectory } from './workspace.js';
import { LEGACY_META_NAME, META_NAME } from './constants.js';
import { sessionsRoot, trashRoot } from './paths.js';
import { asRecord, assertSessionId, errorCode, errorMessage, fail, readJson, readRegistryState, writeJson } from './state.js';
import type { TrashEntry } from '../types/session.js';

/** 移入回收站时写进 `meta.json` 的最小快照。 */
export interface TrashMeta {
  title: string;
  workspaceId: string | null;
  workspaceTitle: string;
  workspacePath: string;
  originalDir: string;
  wasArchived: boolean;
}

/** 批量操作成功的一条；`mode` 区分归档 / 移入回收站 / 永久删除。 */
export interface SessionOpDone {
  sessionId: string;
  mode?: 'archive' | 'trash' | 'delete';
  trashId?: string;
  /** 磁盘上没有日志、只解绑了工作区引用。 */
  detachedOnly?: boolean;
  workspaceId?: string | null;
}

/** 批量操作失败的一条，`code` 供客户端分支，`message` 直接展示。 */
export interface SessionOpError {
  sessionId: string;
  code: string;
  message: string;
}

/** 批量操作统一返回：逐条成功与逐条失败，互不影响。 */
export interface SessionOpResult {
  done: SessionOpDone[];
  errors: SessionOpError[];
}

/** 运行中的会话服务（0.3 起可能缺失，调用点一律先判方法）。 */
interface SessionsServiceLike {
  get?(sessionId: string): unknown;
  flush?(session: unknown): Promise<unknown>;
  liveEntryFor?(session: unknown): unknown;
  detachEntered?(entry: unknown): Promise<unknown>;
}

/* ------------------------------------------------------------------ trash */

/** 校验回收站目录名：只允许字母数字与 `_`/`-`、最长 160 字符，不合格直接报错，防路径穿越。 */
export function sanitizeTrashId(id: unknown): string {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(id)) {
    throw fail('BAD_TRASH_ID', `Invalid trash id: ${String(id)}`);
  }
  return id;
}

/** 回收站条目的绝对路径，目录名先过 `sanitizeTrashId`。 */
export function trashDirOf(trashId: string): string {
  return path.join(trashRoot(), sanitizeTrashId(trashId));
}

/** 列回收站条目：读每一项的元数据（兼容旧文件名）并统计体积，按删除时间倒序。 */
export function readTrash(): TrashEntry[] {
  const root = trashRoot();
  let names: string[] = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  const entries: TrashEntry[] = [];
  for (const name of names) {
    const dir = path.join(root, name);
    let stat;
    try {
      stat = fs.statSync(dir);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    const meta = asRecord(
      readJson<unknown>(path.join(dir, META_NAME), null) ?? readJson<unknown>(path.join(dir, LEGACY_META_NAME), null),
    );
    if (typeof meta.sessionId !== 'string') continue;
    entries.push({
      trashId: name,
      sessionId: meta.sessionId,
      title: typeof meta.title === 'string' && meta.title ? meta.title : meta.sessionId,
      workspaceId: typeof meta.workspaceId === 'string' ? meta.workspaceId : null,
      workspaceTitle: typeof meta.workspaceTitle === 'string' ? meta.workspaceTitle : '',
      workspacePath: typeof meta.workspacePath === 'string' ? meta.workspacePath : '',
      deletedAt: typeof meta.deletedAt === 'number' ? meta.deletedAt : Math.round(stat.mtimeMs),
      sizeBytes: dirSize(dir),
      wasArchived: meta.wasArchived === true,
    });
  }
  entries.sort((a, b) => b.deletedAt - a.deletedAt);
  return entries;
}
/* --------------------------------------------------------------- mutations */

/**
 * 把一个会话目录整体挪进回收站：目录名由时间戳加会话 id 组成，撞名即报错。
 * 遇到 EBUSY / EPERM / EACCES 这类瞬时占用最多重试 4 次，仍失败则回滚元数据写入。
 */
export function moveToTrash(sessionId: string, dir: string, meta: TrashMeta): { trashId: string; target: string } {
  const trashId = `${Date.now().toString(36)}-${sessionId.replace(/^session-/, '')}`;
  const target = path.join(trashRoot(), trashId);
  fs.mkdirSync(trashRoot(), { recursive: true });
  if (fs.existsSync(target)) throw fail('TRASH_CONFLICT', '回收站条目重名，请重试。');
  let moved = false;
  let lastCode = 'UNKNOWN';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      fs.renameSync(dir, target);
      moved = true;
      break;
    } catch (error) {
      lastCode = errorCode(error, 'UNKNOWN');
      const transient = lastCode === 'EBUSY' || lastCode === 'EPERM' || lastCode === 'EACCES';
      if (!transient) break;
      const until = Date.now() + 200 * (attempt + 1);
      while (Date.now() < until) {
        /* 短暂同步退避；该接口本身是短请求 */
      }
    }
  }
  if (!moved) {
    throw fail(
      'SESSION_BUSY',
      `无法移动会话日志（${lastCode}），它可能仍被当前进程占用，请稍后重试。`,
    );
  }
  try {
    writeJson(path.join(target, META_NAME), { ...meta, sessionId, deletedAt: Date.now(), trashId });
  } catch (error) {
    try {
      fs.renameSync(target, dir);
    } catch {
      /* 尽力回滚 */
    }
    throw fail('TRASH_WRITE_FAILED', `无法写入回收站元数据：${errorMessage(error, String(error))}`);
  }
  return { trashId, target };
}

/**
 * 批量归档或移入回收站，逐条独立成败。归档运行中的会话由宿主先停掉它的工作
 * （`stopActivity`），所以只有移入回收站拒绝运行中的会话；磁盘上没有目录的会话
 * 只解绑工作区引用（`detachedOnly`），避免留下悬空条目。
 */
export async function deleteSessions(ctx: DshHostCtx, payload: unknown): Promise<SessionOpResult> {
  const body = asRecord(payload);
  const mode: 'archive' | 'trash' = body.mode === 'archive' ? 'archive' : 'trash';
  const sessionIds: unknown[] = Array.isArray(body.sessionIds) ? body.sessionIds : [];
  if (sessionIds.length === 0) throw fail('BAD_REQUEST', '没有选择会话。');
  if (sessionIds.length > 100) throw fail('BAD_REQUEST', '一次最多处理 100 个会话。');
  const running = await runningSet(ctx);
  const registry = readRegistryState();
  const dirMap = new Map(listSessionDirs().map((entry): [string, SessionDirEntry] => [entry.id, entry]));

  const done: SessionOpDone[] = [];
  const errors: SessionOpError[] = [];
  for (const rawId of sessionIds) {
    let id: string;
    try {
      id = assertSessionId(rawId);
    } catch (error) {
      errors.push({ sessionId: String(rawId), code: errorCode(error, 'BAD_SESSION_ID'), message: errorMessage(error, String(error)) });
      continue;
    }
    if (mode === 'archive') {
      try {
        const archive = ctx.workspaceRegistry.archiveSession;
        if (typeof archive !== 'function') throw fail('UNSUPPORTED', '当前环境不支持归档。');
        await archive.call(ctx.workspaceRegistry, id, { stopActivity: true });
        done.push({ sessionId: id, mode: 'archive' });
      } catch (error) {
        errors.push({ sessionId: id, code: errorCode(error, 'ARCHIVE_FAILED'), message: errorMessage(error, '归档失败') });
      }
      continue;
    }
    if (running.has(id)) {
      errors.push({ sessionId: id, code: 'SESSION_RUNNING', message: '会话正在运行，无法删除。' });
      continue;
    }

    const found = dirMap.get(id);
    if (!found) {
      /* 磁盘上没有日志：只把悬空引用摘掉。 */
      const workspaceId = await detachSession(ctx, id);
      done.push({ sessionId: id, mode: 'trash', detachedOnly: true, workspaceId });
      continue;
    }
    let info: { title: string; sizeBytes: number };
    try {
      info = await sessionInfo(
        ctx,
        id,
        undefined,
        dirMap,
        running,
        registry,
      );
    } catch {
      info = { title: id, sizeBytes: dirSize(found.dir) };
    }
    const workspace = workspaceContaining(ctx, id);
    try {
      const moved = moveToTrash(id, found.dir, {
        title: info.title,
        workspaceId: workspace?.id ?? null,
        workspaceTitle: workspace?.title ?? '',
        workspacePath: workspaceMainDirectory(ctx, workspace),
        originalDir: found.dir,
        wasArchived: registry.archived.has(id),
      });
      await detachSession(ctx, id);
      done.push({ sessionId: id, mode: 'trash', trashId: moved.trashId });
    } catch (error) {
      errors.push({ sessionId: id, code: errorCode(error, 'DELETE_FAILED'), message: errorMessage(error, '删除失败') });
    }
  }
  return { done, errors };
}

/**
 * 从回收站恢复：先把目录搬回原始路径（必须落在 sessions 根目录下、目标不得已存在），
 * 再挂回原工作区。挂不回去就把目录退回回收站，保证还能重试，不留半恢复状态。
 */
export async function restoreSessions(ctx: DshHostCtx, payload: unknown): Promise<SessionOpResult> {
  const sessionIds: unknown[] = Array.isArray(asRecord(payload).sessionIds) ? (asRecord(payload).sessionIds as unknown[]) : [];
  if (sessionIds.length === 0) throw fail('BAD_REQUEST', '没有选择回收站条目。');
  const trash = readTrash();
  const bySession = new Map(trash.map((entry): [string, TrashEntry] => [entry.sessionId, entry]));
  const done: SessionOpDone[] = [];
  const errors: SessionOpError[] = [];
  for (const rawId of sessionIds) {
    let id: string;
    try {
      id = assertSessionId(rawId);
    } catch (error) {
      errors.push({ sessionId: String(rawId), code: errorCode(error, 'BAD_SESSION_ID'), message: errorMessage(error, String(error)) });
      continue;
    }
    const entry = bySession.get(id);
    if (!entry) {
      errors.push({ sessionId: id, code: 'NOT_IN_TRASH', message: '回收站中没有这个会话。' });
      continue;
    }
    const trashDir = path.join(trashRoot(), entry.trashId);
    const meta = asRecord(
      readJson<unknown>(path.join(trashDir, META_NAME), null) ?? readJson<unknown>(path.join(trashDir, LEGACY_META_NAME), null),
    );
    const originalDir = typeof meta.originalDir === 'string' ? meta.originalDir : '';
    const root = sessionsRoot();
    if (!originalDir || !path.resolve(originalDir).startsWith(path.resolve(root) + path.sep)) {
      errors.push({ sessionId: id, code: 'BAD_ORIGINAL_DIR', message: '回收站元数据的原始路径无效。' });
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(originalDir), { recursive: true });
      if (fs.existsSync(originalDir)) {
        errors.push({ sessionId: id, code: 'TARGET_EXISTS', message: '原路径已存在同名会话目录。' });
        continue;
      }
      fs.renameSync(trashDir, originalDir);
    } catch (error) {
      errors.push({ sessionId: id, code: 'RESTORE_FAILED', message: errorMessage(error, '恢复失败') });
      continue;
    }
    let attached = false;
    try {
      await attachSession(ctx, id, entry.workspaceId, entry.workspacePath, entry.workspaceTitle);
      attached = true;
      done.push({ sessionId: id });
    } catch (error) {
      /*
      * 目录在挂接前已经挪回来了。若宿主挂接不上（工作区不存在、挂接被拒等），
      * 就再挪回收站，让条目保持可恢复，而不是留下一个用户在界面上没法重试的
      * 半恢复目录。
      */
      let rolledBack = false;
      try {
        if (!fs.existsSync(trashDir)) {
          fs.mkdirSync(path.dirname(trashDir), { recursive: true });
          fs.renameSync(originalDir, trashDir);
          rolledBack = true;
        }
      } catch {
        rolledBack = false;
      }
      const reason = errorMessage(error, '恢复后无法挂回工作区');
      errors.push({
        sessionId: id,
        code: 'ATTACH_FAILED',
        message: rolledBack ? `${reason}（已放回回收站，可稍后重试）` : `${reason}（文件已回到原路径，但未能挂回工作区）`,
      });
    }
    /* `attached` 只用于留痕：失败分支已写入 errors，成功分支已进 done。 */
    void attached;
  }
  return { done, errors };
}

/**
 * 彻底删除回收站条目：删目录后顺带清掉归档/置顶标记、投影缓存、溢写目录，并广播移除事件。
 * 路径越界一律拒绝，防止误删回收站以外的内容。
 */
export async function purgeSessions(ctx: DshHostCtx, payload: unknown): Promise<SessionOpResult> {
  const sessionIds: unknown[] = Array.isArray(asRecord(payload).sessionIds) ? (asRecord(payload).sessionIds as unknown[]) : [];
  if (sessionIds.length === 0) throw fail('BAD_REQUEST', '没有选择回收站条目。');
  const trash = readTrash();
  const bySession = new Map(trash.map((entry): [string, TrashEntry] => [entry.sessionId, entry]));
  const done: SessionOpDone[] = [];
  const errors: SessionOpError[] = [];
  for (const rawId of sessionIds) {
    let id: string;
    try {
      id = assertSessionId(rawId);
    } catch (error) {
      errors.push({ sessionId: String(rawId), code: errorCode(error, 'BAD_SESSION_ID'), message: errorMessage(error, String(error)) });
      continue;
    }
    const entry = bySession.get(id);
    if (!entry) {
      errors.push({ sessionId: id, code: 'NOT_IN_TRASH', message: '回收站中没有这个会话。' });
      continue;
    }
    const trashDir = path.join(trashRoot(), entry.trashId);
    if (!path.resolve(trashDir).startsWith(path.resolve(trashRoot()) + path.sep)) {
      errors.push({ sessionId: id, code: 'BAD_TRASH_PATH', message: '回收站路径无效。' });
      continue;
    }
    try {
      fs.rmSync(trashDir, { recursive: true, force: true });
    } catch (error) {
      errors.push({ sessionId: id, code: 'PURGE_FAILED', message: errorMessage(error, '彻底删除失败') });
      continue;
    }
    try {
      await ctx.workspaceRegistry.unarchiveSession?.(id);
    } catch {
      /* 过期的归档标记无害 */
    }
    try {
      await ctx.workspaceRegistry.unpinSession?.(id);
    } catch {
      /* ignore */
    }
    await forgetSessionProjection(ctx, id);
    await cleanSessionSpill(ctx, id);
    emitSessionRemoved(ctx, id);
    done.push({ sessionId: id });
  }
  return { done, errors };
}
/* ---------------------------------------------------------- 永久删除 */

/** 取运行中的会话服务：优先 `ctx.get('sessions')`，退回 `ctx.sessions`，都拿不到返回 undefined。 */
export function sessionService(ctx: DshHostCtx): unknown {
  try {
    if (ctx && typeof ctx.get === 'function') {
      const service = ctx.get('sessions');
      if (service !== undefined) return service;
    }
  } catch {
    /* 服务查找只作尽力处理 */
  }
  try {
    return ctx ? ctx.sessions : undefined;
  } catch {
    return undefined;
  }
}

/** 目标路径是否等于根目录或落在其下；删除前用它挡住越界路径。 */
export function insideDirectory(root: string, target: string): boolean {
  const base = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === base || resolved.startsWith(base + path.sep);
}

/** 从会话投影缓存里删掉这条记录，避免删除后仍被索引到；服务缺失时静默跳过。 */
export async function forgetSessionProjection(ctx: DshHostCtx, sessionId: string): Promise<void> {
  try {
    if (!ctx || typeof ctx.get !== 'function') return;
    const cache = asRecord(ctx.get('sessionProjectionCache'));
    const requireTable = cache.requireTable;
    if (typeof requireTable !== 'function') return;
    const table = (requireTable as () => { delete(id: string): Promise<unknown> }).call(cache);
    await table.delete(sessionId);
  } catch {
    /* 投影缓存清理只作尽力处理 */
  }
}

/** 清掉该会话的溢写（spill）目录；只删落在 spill 根目录内的路径，失败静默。 */
export async function cleanSessionSpill(ctx: DshHostCtx, sessionId: string): Promise<void> {
  try {
    if (!ctx || typeof ctx.get !== 'function') return;
    const store = asRecord(ctx.get('spillStore'));
    const root = typeof store.root === 'string' ? store.root : '';
    if (!root) return;
    const target = path.join(root, sessionId);
    if (!insideDirectory(root, target) || !fs.existsSync(target)) return;
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    /* 溢出文件清理只作尽力处理 */
  }
}

/** 删掉会话转录目录；不在 sessions 根目录下时抛 `BAD_SESSION_DIR`。 */
export function removeSessionTranscriptDir(dir: string): void {
  if (!insideDirectory(sessionsRoot(), dir)) {
    throw fail('BAD_SESSION_DIR', '会话目录不在 sessions 根目录下，拒绝删除。');
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

/** 找出所有直接挂在指定会话下的子代理会话 id；只回收一层父子关系，查询失败返回空数组。 */
export async function subagentDescendantIds(ctx: DshHostCtx, parentId: string): Promise<string[]> {
  const ids: string[] = [];
  try {
    const snapshots = await ctx.sessionPersistence.list();
    for (const snapshot of snapshots) {
      const header = asRecord(snapshot?.header);
      if (typeof header.id !== 'string' || header.id === parentId) continue;
      if (header.origin === 'subagent' && header.parentSession === parentId) ids.push(header.id);
    }
  } catch {
    /* 子项查找只作尽力处理 */
  }
  return ids;
}

/** 广播 `api-session/removed`，让客户端把这条会话从列表里摘掉；监听方异常不影响主流程。 */
export function emitSessionRemoved(ctx: DshHostCtx, sessionId: string): void {
  try {
    if (ctx && typeof ctx.emit === 'function') ctx.emit('api-session/removed', sessionId);
  } catch {
    /* 监听器只作尽力处理 */
  }
}

/** 先把运行中的会话 flush 落盘再摘掉，避免删除时还有内存态写入；各步失败都只记录。 */
export async function detachLiveSession(ctx: DshHostCtx, sessionId: string): Promise<void> {
  const sessions = sessionService(ctx) as SessionsServiceLike | undefined;
  if (!sessions || typeof sessions.get !== 'function') return;
  let live: unknown;
  try {
    live = sessions.get(sessionId);
  } catch {
    live = undefined;
  }
  if (!live) return;
  try {
    if (typeof sessions.flush === 'function') await sessions.flush(live);
  } catch {
    /* 刷盘只作尽力处理 */
  }
  try {
    if (typeof sessions.liveEntryFor === 'function' && typeof sessions.detachEntered === 'function') {
      await sessions.detachEntered(sessions.liveEntryFor(live));
    }
  } catch {
    /* 摘除只作尽力处理 */
  }
}

/**
 * 永久删除会话：不经过回收站。按「摘运行态 → 解绑工作区 → 清投影与溢写 → 清标记 → 删目录」
 * 的顺序做，随后把子代理会话也排进队列一并删除；运行中的会话跳过并记一条错误。
 */
export async function deleteSessionsPermanently(ctx: DshHostCtx, payload: unknown): Promise<SessionOpResult> {
  const sessionIds: unknown[] = Array.isArray(asRecord(payload).sessionIds) ? (asRecord(payload).sessionIds as unknown[]) : [];
  if (sessionIds.length === 0) throw fail('BAD_REQUEST', '没有选择会话。');
  if (sessionIds.length > 100) throw fail('BAD_REQUEST', '一次最多处理 100 个会话。');
  const running = await runningSet(ctx);
  const done: SessionOpDone[] = [];
  const errors: SessionOpError[] = [];
  const pending: unknown[] = [...sessionIds];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const rawId = pending.shift();
    let id: string;
    try {
      id = assertSessionId(rawId);
    } catch (error) {
      errors.push({ sessionId: String(rawId), code: errorCode(error, 'BAD_SESSION_ID'), message: errorMessage(error, String(error)) });
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    if (running.has(id)) {
      errors.push({ sessionId: id, code: 'SESSION_RUNNING', message: '会话正在运行，无法删除。' });
      continue;
    }
    try {
      const found = listSessionDirs().find((entry) => entry.id === id);
      await detachLiveSession(ctx, id);
      await detachSession(ctx, id);
      await forgetSessionProjection(ctx, id);
      await cleanSessionSpill(ctx, id);
      try {
        await ctx.workspaceRegistry.unarchiveSession?.(id);
      } catch {
        /* 过期的归档标记无害 */
      }
      try {
        await ctx.workspaceRegistry.unpinSession?.(id);
      } catch {
        /* 过期的固定标记无害 */
      }
      if (found) removeSessionTranscriptDir(found.dir);
      emitSessionRemoved(ctx, id);
      done.push({ sessionId: id, mode: 'delete' });
      for (const childId of await subagentDescendantIds(ctx, id)) {
        if (!seen.has(childId) && !running.has(childId)) pending.push(childId);
      }
    } catch (error) {
      errors.push({ sessionId: id, code: errorCode(error, 'DELETE_FAILED'), message: errorMessage(error, '删除失败') });
    }
  }
  return { done, errors };
}

/**
 * 清理空会话：扫所有工作区里没有消息、但有日志的会话，统一按「移入回收站」处理，
 * 于是误清也能恢复；运行中的会话不动。
 */
export async function cleanBlankSessions(ctx: DshHostCtx): Promise<SessionOpResult> {
  const running = await runningSet(ctx);
  const registry = readRegistryState();
  const dirMap = new Map(listSessionDirs().map((entry): [string, SessionDirEntry] => [entry.id, entry]));
  const snapshotMap = new Map<string, DshSessionSnapshot>();
  try {
    for (const snapshot of await ctx.sessionPersistence.list()) {
      const headerId = snapshot?.header?.id;
      if (typeof headerId === 'string' && headerId) snapshotMap.set(headerId, snapshot);
    }
  } catch {
    /* ignore */
  }
  const blank: string[] = [];
  for (const workspace of ctx.workspaceRegistry.list()) {
    for (const id of workspace.sessionIds) {
      if (running.has(id)) continue;
      try {
        const info = await sessionInfo(ctx, id, snapshotMap.get(id), dirMap, running, registry);
        if (info.blank && !info.missingLog) blank.push(id);
      } catch {
        /* skip */
      }
    }
  }
  if (blank.length === 0) return { done: [], errors: [] };
  return deleteSessions(ctx, { sessionIds: blank, mode: 'trash' });
}
