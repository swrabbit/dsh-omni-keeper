/**
 * DSH Omni Keeper 宿主入口：导出插件元信息与 apply，其余逻辑按模块拆在 src/host 下。
 */
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApi, readBody, writeError, writeOk, type KeeperApi } from './api.js';
import { pendingUpdateProgress } from './plugins-update.js';
import { installNotificationWatchers } from './notify-watchers.js';
import { installKeepAwakeWatchers } from './power.js';
import { migrateLegacyData, trashRoot } from './paths.js';
import { finishRename } from './finish-rename.js';
import { sessionDetails, sessionInfo } from './sessions-read.js';
import { asRecord, errorCode, errorMessage } from './state.js';
import { API_PATH, NS, PANEL_ID, PLUGIN_VERSION } from '../shared/constants.js';

/** 插件名：宿主的注册标识，改名会让已有配置与自更新判定一起失效。 */
export const name = 'dsh-omni-keeper';

/** 本插件组合使用的宿主服务。 */
export const inject = [
  'webServer',
  'connection',
  'sessionPersistence',
  'workspaceRegistry',
  'sessionController',
];
/* ------------------------------------------------------------------- apply */

/**
 * 把插件挂载到宿主上下文上。
 * @param ctx 宿主上下文，携带 web 服务、连接围栏，以及会话持久化和
 *   工作区服务。
 */
export function apply(ctx: DshHostCtx): void {
  // 分发层按方法名从 `api` 上取函数，索引签名由 `KeeperApi` 补上。
  const api: KeeperApi = createApi(ctx);

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PATH,
        handler: async (req: IncomingMessage, res: ServerResponse) => {
          // DSH 0.3 去掉了旧的 connection 服务。这些路由本身已要求对端通过认证，
          // 所以那里跳过旧版的围栏检查。
          let requestRejection: unknown;
          try {
            requestRejection =
              typeof ctx.connection?.requestRejection === 'function'
                ? ctx.connection.requestRejection(req)
                : undefined;
          } catch {
            requestRejection = undefined;
          }
          if (requestRejection !== undefined) {
            res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
            res.end('forbidden');
            return;
          }
          if (req.method !== 'POST') {
            res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', allow: 'POST' });
            res.end('method not allowed');
            return;
          }
          const method = new URL(req.url ?? '/', 'http://dsh.internal').pathname
            .slice(API_PATH.length)
            .replace(/^\/+/, '');
          const fn = Object.hasOwn(api, method) ? api[method] : undefined;
          if (method.length === 0 || method.includes('/') || typeof fn !== 'function') {
            writeError(res, 'NOT_FOUND', `Unknown method: ${method}`);
            return;
          }
          try {
            const payload = await readBody(req);
            const value = await fn(payload);
            writeOk(res, value);
          } catch (error) {
            writeError(res, errorCode(error, 'INTERNAL'), errorMessage(error, String(error)));
          }
        },
      }),
    'dsh-omni-keeper: data API',
  );

  ctx.effect(() => {
    migrateLegacyData();
    fs.mkdirSync(trashRoot(), { recursive: true });
    // 0.6.0 首启收尾：旧包与旧覆盖由这里清掉，失败不影响启动。
    finishRename(ctx);
    return () => {};
  }, 'dsh-omni-keeper: storage directories');

  ctx.effect(() => installNotificationWatchers(ctx), 'dsh-omni-keeper: notification watchers');

  ctx.effect(() => installKeepAwakeWatchers(ctx), 'dsh-omni-keeper: keep awake');

  ctx.effect(() => {
    // DSH 0.3+ 在根上下文强制 `inject`；进度订阅按尽力处理，
    // 拿不到也不影响插件加载。
    let root: DshRootEvents | null = null;
    try {
      root = ctx.root ?? null;
    } catch {
      root = null;
    }
    const dispose = root && typeof root.on === 'function'
      ? root.on('plugin-manager/update-state', (payload: unknown) => {
          const message = asRecord(payload);
          const requestId = message.requestId;
          const step = message.step;
          if (typeof requestId !== 'string' || typeof step !== 'string') return;
          const entry = pendingUpdateProgress.get(requestId);
          if (!entry) return;
          entry.step = step;
          entry.updatedAt = Date.now();
        })
      : undefined;
    return () => {
      if (typeof dispose === 'function') dispose();
    };
  }, 'dsh-omni-keeper: plugin update progress');
}

/** 导出给测试和宿主包元数据使用。 */
export const plugin = { name, NS, PANEL_ID, version: PLUGIN_VERSION };
export { sessionInfo as _sessionInfo, sessionDetails as _sessionDetails };
