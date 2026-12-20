/**
 * 宿主侧 API 路由：请求体解析、JSON 响应，按方法名分发到各模块。
 */
import { enablePluginOverride, setPluginEnabled, uninstallPlugin } from './plugins-actions.js';
import { clearTranslationCache, translateText } from './translate.js';
import { inventoryCache, readPluginInventory, readPluginScopes, scopeCache } from './plugins-inventory.js';
import { checkPluginUpdates, planPluginUpdate, readPluginRegistries, updateCheckCache, updatePlugin, updateProgressOf } from './plugins-update.js';
import { debugLine, readNotifications } from './notify-queue.js';
import { clearNotificationSound, readNotificationSound, saveNotificationSound } from './notify-sound.js';
import { backupCreate, backupDelete, backupImport, backupInspect, backupPreview, backupRestore, installPluginForRestore, listBackupFiles } from './backup.js';
import { exportSession } from './export.js';
import { readProfileOverrides } from './patch.js';
import { dshHome } from './paths.js';
import { searchSessions } from './search.js';
import { bootstrapCached, buildSettingsBootstrap, invalidateBootstrap, sessionDetails } from './sessions-read.js';
import { cleanBlankSessions, deleteSessions, deleteSessionsPermanently, purgeSessions, readTrash, restoreSessions } from './sessions-write.js';
import { asRecord, assertSessionId, errorCode, errorMessage, fail, readState, writeState } from './state.js';
import { openWorkspacePath } from './workspace.js';
import { EXPORT_FORMATS, PLUGIN_VERSION } from '../shared/constants.js';
import { DEFAULT_SETTINGS, normalizeAutoCleanSettings, normalizeKeepAwake, normalizeNotificationSettings, normalizeRowPreview } from '../shared/defaults.js';
import { refreshKeepAwake } from './power.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DeleteMode, ExportFormat } from '../types/state.js';
import type { StatePayload } from '../types/api-types.js';

/** 批量动作里一条失败的会话。 */
export interface SessionBulkError {
  sessionId: string;
  code: string;
  message: string;
}

/** 取消归档的返回：成功条目与逐条失败原因。 */
export interface SessionBulkResult {
  done: Array<{ sessionId: string }>;
  errors: SessionBulkError[];
}

/* ------------------------------------------------------------------- http */

/** 统一 JSON 响应：显式 content-length、固定 `no-store`，状态码由调用方决定。 */
export function writeJsonResponse(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

/** 成功响应：HTTP 200 + `{ ok: true, value }`，客户端 `bridge.api` 按这个形状取值。 */
export function writeOk(res: ServerResponse, value: unknown): void {
  writeJsonResponse(res, 200, { ok: true, value });
}

/** 失败响应同为 HTTP 200，错误放在 `{ ok: false, error }` 里，`message` 直接展示给用户。 */
export function writeError(res: ServerResponse, code: string, message: string): void {
  writeJsonResponse(res, 200, { ok: false, error: { code, message } });
}

/** 读取 JSON 请求体；空体按 `{}` 处理，处理器就能把 payload 当可选。 */
export async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) throw fail('BODY_TOO_LARGE', '请求体过大。');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return asRecord(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
  } catch {
    throw fail('BAD_JSON', '请求体不是合法 JSON。');
  }
}

/** 路由表：每个动作都收 `unknown` payload，由动作自己收窄。 */
export function createApi(ctx: DshHostCtx) {
  return {
    bootstrap: async (_payload: unknown) => bootstrapCached(ctx),
    settingsBootstrap: async (_payload: unknown) => buildSettingsBootstrap(ctx),
    sessionDetails: async (payload: unknown) => sessionDetails(ctx, payload),
    searchSessions: async (payload: unknown) => searchSessions(ctx, payload),
    backupPreview: async (_payload: unknown) => backupPreview(ctx),
    backupCreate: async (payload: unknown) => backupCreate(ctx, payload),
    backupList: async (_payload: unknown) => listBackupFiles(),
    backupDelete: async (payload: unknown) => backupDelete(payload),
    backupImport: async (payload: unknown) => backupImport(ctx, payload),
    backupInspect: async (payload: unknown) => backupInspect(ctx, payload),
    backupRestore: async (payload: unknown) => backupRestore(ctx, payload),
    installPlugin: async (payload: unknown) => installPluginForRestore(ctx, payload),
    deleteSessions: async (payload: unknown) => deleteSessions(ctx, payload),
    deleteSessionsPermanently: async (payload: unknown) => deleteSessionsPermanently(ctx, payload),
    restoreSessions: async (payload: unknown) => restoreSessions(ctx, payload),
    purgeSessions: async (payload: unknown) => purgeSessions(ctx, payload),
    archiveSessions: async (payload: unknown) =>
      deleteSessions(ctx, { ...asRecord(payload), mode: 'archive' }),
    unarchiveSessions: async (payload: unknown): Promise<SessionBulkResult> => {
      const body = asRecord(payload);
      const ids: unknown[] = Array.isArray(body.sessionIds) ? (body.sessionIds as unknown[]) : [];
      const done: Array<{ sessionId: string }> = [];
      const errors: SessionBulkError[] = [];
      for (const rawId of ids) {
        let id: string;
        try {
          id = assertSessionId(rawId);
        } catch (error) {
          errors.push({
            sessionId: String(rawId),
            code: errorCode(error, 'BAD_SESSION_ID'),
            message: errorMessage(error, '无效的会话 ID'),
          });
          continue;
        }
        try {
          const registry = ctx.workspaceRegistry;
          const unarchive = registry && typeof registry.unarchiveSession === 'function'
            ? registry.unarchiveSession
            : null;
          if (!unarchive) throw fail('UNSUPPORTED', '当前 DSH 不支持取消归档');
          await unarchive.call(registry, id);
          done.push({ sessionId: id });
        } catch (error) {
          errors.push({
            sessionId: id,
            code: 'UNARCHIVE_FAILED',
            message: errorMessage(error, '取消归档失败'),
          });
        }
      }
      return { done, errors };
    },
    cleanBlankSessions: async (_payload: unknown) => cleanBlankSessions(ctx),
    openWorkspacePath: async (payload: unknown) => openWorkspacePath(ctx, payload),
    pluginInventory: async (payload: unknown) => {
      if (asRecord(payload).refresh === true) inventoryCache.at = 0;
      return readPluginInventory(ctx);
    },
    pluginScopes: async (payload: unknown) => {
      if (asRecord(payload).refresh === true) {
        inventoryCache.at = 0;
        scopeCache.at = 0;
      }
      return readPluginScopes(ctx);
    },
    checkPluginUpdates: async (payload: unknown) => {
      const body = asRecord(payload);
      if (body.refresh === true) updateCheckCache.at = 0;
      const only = Array.isArray(body.only)
        ? (body.only as unknown[]).filter((name): name is string => typeof name === 'string' && name.trim() !== '')
        : [];
      return checkPluginUpdates(ctx, only.length > 0 ? { only } : undefined);
    },
    planPluginUpdate: async (payload: unknown) => planPluginUpdate(ctx, payload),
    updatePlugin: async (payload: unknown) => updatePlugin(ctx, payload),
    updateProgress: async (payload: unknown) => updateProgressOf(asRecord(payload).requestId),
    pluginRegistry: async (_payload: unknown) => readPluginRegistries(ctx),
    profileOverrides: async (_payload: unknown) => ({ overrides: readProfileOverrides() }),
    notifications: async (payload: unknown) => readNotifications(ctx, payload),
    debugLog: async (payload: unknown) => {
      const body = asRecord(payload);
      if (typeof body.message === 'string') {
        debugLine(ctx, `client:${body.message}`, body.data);
      }
      return true;
    },
    saveNotificationSound: async (payload: unknown) => saveNotificationSound(ctx, payload),
    readNotificationSound: async (payload: unknown) => readNotificationSound(payload),
    clearNotificationSound: async (payload: unknown) => clearNotificationSound(payload),
    setPluginEnabled: async (payload: unknown) => setPluginEnabled(ctx, payload),
    uninstallPlugin: async (payload: unknown) => uninstallPlugin(ctx, payload),
    enablePluginOverride: async (payload: unknown) => enablePluginOverride(ctx, payload),
    translateText: async (payload: unknown) => translateText(ctx, payload),
    clearTranslationCache: async (_payload: unknown) => clearTranslationCache(),
    exportSession: async (payload: unknown) => exportSession(ctx, payload),
    setHiddenPanels: async (payload: unknown): Promise<StatePayload> => {
      const body = asRecord(payload);
      const hiddenRaw: unknown[] = Array.isArray(body.hiddenPanels) ? (body.hiddenPanels as unknown[]) : [];
      const ids: string[] = hiddenRaw.filter(
        (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length < 200,
      );
      const state = readState();
      state.hiddenPanels = [...new Set(ids)];
      const saved = writeState(state);
      return { state: saved };
    },
    saveSettings: async (payload: unknown): Promise<StatePayload> => {
      const body = asRecord(payload);
      const rawPatch = body.settings;
      if (!rawPatch || typeof rawPatch !== 'object') throw fail('BAD_REQUEST', '缺少设置内容。');
      const patch = asRecord(rawPatch);
      const state = readState();
      if (patch.deleteMode === 'trash' || patch.deleteMode === 'delete') {
        state.settings.deleteMode = patch.deleteMode as DeleteMode;
      }
      if (typeof patch.confirmPurge === 'boolean') state.settings.confirmPurge = patch.confirmPurge;
      if (typeof patch.defaultExportFormat === 'string' && EXPORT_FORMATS.includes(patch.defaultExportFormat as ExportFormat)) {
        state.settings.defaultExportFormat = patch.defaultExportFormat as ExportFormat;
      }
      if (patch.rowPreview && typeof patch.rowPreview === 'object') {
        state.settings.rowPreview = normalizeRowPreview({
          ...state.settings.rowPreview,
          ...asRecord(patch.rowPreview),
        });
      }
      if (patch.notifications && typeof patch.notifications === 'object') {
        state.settings.notifications = normalizeNotificationSettings({
          ...state.settings.notifications,
          ...asRecord(patch.notifications),
        });
      }
      if (patch.autoClean && typeof patch.autoClean === 'object') {
        state.settings.autoClean = normalizeAutoCleanSettings({
          ...state.settings.autoClean,
          ...asRecord(patch.autoClean),
        });
      }
      if (patch.keepAwake && typeof patch.keepAwake === 'object') {
        state.settings.keepAwake = normalizeKeepAwake({
          ...state.settings.keepAwake,
          ...asRecord(patch.keepAwake),
        });
      }
      const saved = writeState(state);
      invalidateBootstrap();
      // 防休眠开关即时生效，不等下一次会话事件。
      if (patch.keepAwake) refreshKeepAwake(ctx);
      return { state: saved };
    },
    resetSettings: async (_payload: unknown): Promise<StatePayload> => {
      const state = readState();
      state.settings = { ...DEFAULT_SETTINGS };
      const saved = writeState(state);
      return { state: saved };
    },
    resetPanels: async (_payload: unknown): Promise<StatePayload> => {
      const state = readState();
      state.hiddenPanels = [];
      const saved = writeState(state);
      return { state: saved };
    },
    emptyTrash: async (_payload: unknown) => {
      const entries = readTrash();
      return purgeSessions(ctx, { sessionIds: entries.map((entry) => entry.sessionId) });
    },
    ping: async (_payload: unknown) => ({ pong: true, version: PLUGIN_VERSION, root: dshHome() }),
  };
}

/** 路由表类型：保留每个动作的返回值，同时允许按下发的方法名动态索引。 */
export type KeeperApi = ReturnType<typeof createApi> & Record<string, (payload: unknown) => Promise<unknown>>;
