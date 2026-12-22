/**
 * 宿主侧状态：JSON 读写、插件状态、注册表状态与输入校验。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { KeeperState } from '../types/state.js';
import { stateFile, workspaceFile } from './paths.js';
import { normalizeAutoCleanSettings, normalizeExportFormat, normalizeKeepAwake, normalizeNotificationSettings, normalizeRowPreview, STATE_VERSION } from '../shared/defaults.js';

/**
 * 把任意读入值收成对象：非对象（含 null / 数组以外的基本类型）一律当空对象。
 * 读 state.json 与 workspace.json 都从这里进，避免每处各写一遍真值判断。
 */
export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/* ------------------------------------------------------------------- json */

/** 读 JSON 文件：文件缺失或解析失败一律回落 `fallback`，不抛错。 */
export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** 原子写 JSON：先写同目录临时文件再 rename，避免宿主读到半截内容。 */
export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

/** 抛出带 code 的错误：宿主 API 靠这个 code 让客户端分辨失败原因。 */
export function fail(code: string, message: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

/**
 * `catch` 里的 error 是 unknown：这里取它的 message，`Error` 之外一律退回兜底文案。
 * 不直接写 `error.message`，那样在 strict 下拿不到类型。
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && typeof error.message === 'string' && error.message) return error.message;
  const message = asRecord(error).message;
  return typeof message === 'string' && message ? message : fallback;
}

/** 取 error 上的 `code`（Node 的 fs 错误与 `fail()` 都有），没有则用兜底码。 */
export function errorCode(error: unknown, fallback: string): string {
  const code = asRecord(error).code;
  return typeof code === 'string' && code ? code : fallback;
}
/* ------------------------------------------------------------------ state */

/** 读 `state.json` 并逐字段归一化：脏值收敛成合法设置，缺字段取默认。 */
export function readState(): KeeperState {
  const raw = asRecord(readJson<unknown>(stateFile(), null));
  const settings = asRecord(raw.settings);
  const hiddenRaw = Array.isArray(raw.hiddenPanels) ? (raw.hiddenPanels as unknown[]) : [];
  const hidden = hiddenRaw.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 200);
  // 存量设置一律以文件里的值为准（含闲置天数、大小阈值这类用户手改过的字段），
  // 默认值只在字段缺失或非法时才补上，绝不回写、改写已存的值。
  return {
    version: STATE_VERSION,
    hiddenPanels: [...new Set(hidden)],
    settings: {
      deleteMode: settings.deleteMode === 'delete' ? 'delete' : 'trash',
      confirmPurge: settings.confirmPurge !== false,
      defaultExportFormat: normalizeExportFormat(settings.defaultExportFormat),
      rowPreview: normalizeRowPreview(settings.rowPreview),
      notifications: normalizeNotificationSettings(settings.notifications),
      autoClean: normalizeAutoCleanSettings(settings.autoClean),
      keepAwake: normalizeKeepAwake(settings.keepAwake),
    },
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

/** 归一化后写回 `state.json`，刷新 `updatedAt` 并返回实际落盘的内容。 */
export function writeState(state: KeeperState): KeeperState {
  const next: KeeperState = {
    version: STATE_VERSION,
    hiddenPanels: [...new Set(state.hiddenPanels ?? [])],
    settings: {
      deleteMode: state.settings?.deleteMode === 'delete' ? 'delete' : 'trash',
      confirmPurge: state.settings?.confirmPurge !== false,
      defaultExportFormat: normalizeExportFormat(state.settings?.defaultExportFormat),
      rowPreview: normalizeRowPreview(state.settings?.rowPreview),
      notifications: normalizeNotificationSettings(state.settings?.notifications),
      autoClean: normalizeAutoCleanSettings(state.settings?.autoClean),
      keepAwake: normalizeKeepAwake(state.settings?.keepAwake),
    },
    updatedAt: Date.now(),
  };
  writeJson(stateFile(), next);
  return next;
}

/** `workspace.json` 里与本插件相关的注册表状态：归档与固定的会话 id 集合。 */
export interface RegistryState {
  archived: Set<string>;
  pinned: Set<string>;
}

/** 读注册表，只取归档与固定的会话 id；文件缺失时两个集合都为空。 */
export function readRegistryState(): RegistryState {
  const raw = asRecord(readJson<unknown>(workspaceFile(), null));
  const global = asRecord(raw.global);
  const toSet = (value: unknown): Set<string> =>
    new Set(Array.isArray(value) ? (value as unknown[]).filter((id): id is string => typeof id === 'string') : []);
  return {
    archived: toSet(global.archivedSessionIds),
    pinned: toSet(global.pinnedSessionIds),
  };
}
/* --------------------------------------------------------------- sessions */

/** 校验会话 id 的形状（`session-` 前缀），不合规直接抛 `BAD_SESSION_ID`。 */
export function assertSessionId(id: unknown): string {
  if (typeof id !== 'string' || !/^session-[A-Za-z0-9_-]{1,120}$/.test(id)) {
    throw fail('BAD_SESSION_ID', `Invalid session id: ${String(id)}`);
  }
  return id;
}
