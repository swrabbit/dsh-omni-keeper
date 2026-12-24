/**
 * 宿主侧工作区协作：会话挂载/卸载、运行态判断、路径打开。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { asRecord, errorMessage, fail } from './state.js';

/** 打开路径的两种动作：直接打开目录，或在文件管理器里选中它。 */
export type OpenAction = 'open' | 'reveal';

/** 路径打开结果：`opened` 表示宿主是否确认已经交给文件管理器。 */
export interface OpenPathResult {
  opened: boolean;
  path: string;
}

/** 已确认可用的桌面文件服务（`open` 一定存在）。 */
type DesktopFilesReady = DshDesktopFiles & { open: NonNullable<DshDesktopFiles['open']> };

/* --------------------------------------------------------------- registry */

/** 归一化后比较两个目录是否相同；Windows 下路径大小写不敏感。 */
function sameDirectory(a: string, b: string): boolean {
  if (!a || !b) return false;
  try {
    const ra = path.resolve(a);
    const rb = path.resolve(b);
    return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
  } catch {
    return a === b;
  }
}

/**
 * 取工作区主目录：0.4 起目录移到默认环境的 resources 上（`path` 字段删除），
 * 旧版直接挂在 `workspace.path`。两种宿主都取不到时返回空串。
 */
export function workspaceMainDirectory(ctx: DshHostCtx, workspace: DshWorkspace | null | undefined): string {
  if (!workspace) return '';
  try {
    const environments = ctx.workspaceRegistry?.environments;
    if (
      environments &&
      typeof environments.mainDirectory === 'function' &&
      typeof workspace.defaultEnvironmentId === 'string'
    ) {
      const dir = environments.mainDirectory(workspace.defaultEnvironmentId);
      if (typeof dir === 'string' && dir) return dir;
    }
  } catch {
    /* 环境表不可用时退回旧字段 */
  }
  return typeof workspace.path === 'string' ? workspace.path : '';
}

/** 同步按主目录匹配工作区；0.4 的 resolveByPath 是异步的，通知等同步链路用这份遍历。 */
function findWorkspaceByMainDirectorySync(ctx: DshHostCtx, targetPath: string): DshWorkspace | null {
  try {
    for (const workspace of ctx.workspaceRegistry.list()) {
      if (sameDirectory(workspaceMainDirectory(ctx, workspace), targetPath)) return workspace;
    }
  } catch {
    /* 注册表不可用时按未命中处理 */
  }
  return null;
}

/** 按路径解析工作区：优先宿主 resolveByPath（await 同时兼容 0.4 Promise 与旧版同步返回），再退回本地遍历。 */
async function resolveWorkspaceByPath(ctx: DshHostCtx, targetPath: string): Promise<DshWorkspace | null> {
  const registry = ctx.workspaceRegistry;
  if (typeof registry.resolveByPath === 'function') {
    try {
      const found = await registry.resolveByPath(targetPath);
      if (found) return found;
    } catch {
      /* 目标目录不存在等宿主错误：继续用目录表兜底 */
    }
  }
  return findWorkspaceByMainDirectorySync(ctx, targetPath);
}

/** 找出包含该会话的工作区；注册表不可用时返回 null。 */
export function workspaceContaining(ctx: DshHostCtx, sessionId: string): DshWorkspace | null {
  try {
    return ctx.workspaceRegistry.list().find((workspace) => workspace.sessionIds.includes(sessionId)) ?? null;
  } catch {
    return null;
  }
}

/** 把会话从它当前的工作区摘下来，返回该工作区 id；会话没挂在工作区时返回 null。 */
export async function detachSession(ctx: DshHostCtx, sessionId: string): Promise<string | null> {
  const workspace = workspaceContaining(ctx, sessionId);
  if (!workspace) return null;
  try {
    await workspace.detachSession(sessionId);
    return workspace.id;
  } catch {
    return null;
  }
}

/**
 * 把会话挂到工作区：先按 id 取，再按路径找，都没有就用路径新建。
 * 三条路都走不通时报错。返回最终使用的工作区 id。
 */
export async function attachSession(
  ctx: DshHostCtx,
  sessionId: string,
  workspaceId: string | null | undefined,
  workspacePath: string | null | undefined,
  workspaceTitle: string | null | undefined,
): Promise<string> {
  let workspace: DshWorkspace | null = null;
  try {
    if (workspaceId) workspace = ctx.workspaceRegistry.get(workspaceId) ?? null;
  } catch {
    workspace = null;
  }
  if (!workspace && workspacePath) {
    workspace = await resolveWorkspaceByPath(ctx, workspacePath);
  }
  if (!workspace && workspacePath) {
    try {
      workspace = await ctx.workspaceRegistry.create(workspacePath, workspaceTitle || undefined);
    } catch {
      workspace = null;
    }
  }
  if (!workspace) throw fail('WORKSPACE_MISSING', '会话所属工作区已不存在，无法恢复。');
  await workspace.attachSession(sessionId);
  return workspace.id;
}
/* -------------------------------------------------------------- API 类型 */

/** 取当前运行中的会话 id 集合；控制器不可用或查询失败时返回空集（运行态只作展示用）。 */
export async function runningSet(ctx: DshHostCtx): Promise<Set<string>> {
  const set = new Set<string>();
  try {
    const controller = ctx.sessionController;
    if (!controller) return set;
    const result = await controller.list({}, new AbortController().signal);
    const items = Array.isArray(result?.items) ? result.items : [];
    for (const item of items) {
      const row = asRecord(item);
      if (row.running === true && typeof row.sessionId === 'string') set.add(row.sessionId);
    }
  } catch {
    /* 运行状态探测只作尽力处理 */
  }
  return set;
}

/**
* 把宿主路径交给原生桌面的服务。
*
* DSH 0.3 把它从会话控制器上独立成 `desktopFiles` 服务
* （`canOpen`/`open`/`applications`）；0.2 则以
* `sessionController.openWorkspacePath` 暴露同样的操作。按名字查找，
* 一份构建就能同时适配两个版本。
*/
export function desktopFilesService(ctx: DshHostCtx): DesktopFilesReady | null {
  if (typeof ctx.get !== 'function') return null;
  for (const serviceName of ['desktopFiles', 'workspaceFiles']) {
    let service: unknown;
    try {
      service = ctx.get(serviceName);
    } catch {
      service = undefined;
    }
    if (service && typeof (service as { open?: unknown }).open === 'function') return service as DesktopFilesReady;
  }
  return null;
}

/**
* 平台自带文件管理器的绝对路径。
*
* 绝不要在这里直接 spawn 裸命令名：Windows 上 `spawn` 走 PATH，而宿主进程
* 常由某个启动器拉起，它的 PATH 里可能根本没有 `C:\Windows`（更没有
* `C:\Windows\System32`），于是 `explorer.exe` 明明存在却报 ENOENT。
* `SystemRoot` 是系统级变量，也是唯一可靠的锚点。
*/
function systemFileManagerPath(): string {
  if (process.platform === 'win32') {
    const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    const explorer = path.join(root, 'explorer.exe');
    try {
      if (fs.existsSync(explorer)) return explorer;
    } catch {
      /* 下面退回裸命令名 */
    }
    return 'explorer.exe';
  }
  if (process.platform === 'darwin') {
    try {
      if (fs.existsSync('/usr/bin/open')) return '/usr/bin/open';
    } catch {
      /* 下面退回裸命令名 */
    }
    return 'open';
  }
  return 'xdg-open';
}

/** 兜底做法：直接从宿主进程调平台自己的文件管理器。 */
export function openWithSystemFileManager(target: string, action: OpenAction): Promise<void> {
  const command = systemFileManagerPath();
  const args =
    process.platform === 'win32' && action === 'reveal'
      ? [`/select,${target}`]
      : process.platform === 'darwin' && action === 'reveal'
        ? ['-R', target]
        : [target];
  return new Promise<void>((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { detached: true, stdio: 'ignore' });
    } catch (error) {
      reject(error);
      return;
    }
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** 当前部署能否把工作区目录交给原生桌面打开。 */
export function canOpenWorkspacePath(ctx: DshHostCtx): boolean {
  const files = desktopFilesService(ctx);
  if (files) {
    const canOpen = files.canOpen;
    if (typeof canOpen !== 'function') return true;
    try {
      return canOpen.call(files) === true;
    } catch {
      return false;
    }
  }
  const controller = ctx.sessionController;
  if (controller && typeof controller.openWorkspacePath === 'function') {
    const canOpen = controller.canOpenWorkspacePath;
    if (typeof canOpen !== 'function') return true;
    try {
      return canOpen.call(controller) === true;
    } catch {
      return false;
    }
  }
  /* 没有宿主服务：只有 exe 真实存在，这个按钮才有意义。 */
  try {
    return fs.existsSync(systemFileManagerPath());
  } catch {
    return false;
  }
}

/** 在宿主桌面的文件管理器里打开一个工作区目录。 */
export async function openWorkspacePath(ctx: DshHostCtx, payload: unknown): Promise<OpenPathResult> {
  const body = asRecord(payload);
  const raw = typeof body.path === 'string' ? body.path.trim() : '';
  if (!raw) throw fail('BAD_PATH', '缺少工作区路径。');
  const action: OpenAction = body.action === 'reveal' ? 'reveal' : 'open';
  let serviceError = '';
  const files = desktopFilesService(ctx);
  if (files) {
    try {
      const value = await files.open({ path: raw, action }, AbortSignal.timeout(15000));
      return { opened: value?.opened !== false, path: raw };
    } catch (error) {
      /* 服务在但拒绝了这个路径；落到文件管理器 */
      serviceError = errorMessage(error, '未知错误');
    }
  }
  const controller = ctx.sessionController;
  const opener = controller?.openWorkspacePath;
  if (controller && typeof opener === 'function') {
    const value = await opener.call(controller, { path: raw }, AbortSignal.timeout(15000));
    return { opened: value?.opened === true, path: raw };
  }
  try {
    await openWithSystemFileManager(raw, action);
    return { opened: true, path: raw };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw fail('OPEN_FAILED', serviceError ? `打开本地路径失败：${detail}（桌面服务返回：${serviceError}）` : `打开本地路径失败：${detail}`);
  }
}

/** 把工作目录翻成显示名：优先用注册表里的工作区标题，取不到就退回目录名。 */
export function workspaceLabelFor(ctx: DshHostCtx, cwd: string | null | undefined): string {
  if (!cwd) return '';
  // 旧版 resolveByPath 是同步方法；0.4 起返回 Promise，而通知元信息是同步组装的，
  // 不能在这里 await。识别到 thenable 时跳过宿主查询，改走下面的主目录遍历。
  try {
    const registry = ctx.workspaceRegistry;
    if (registry && typeof registry.resolveByPath === 'function') {
      const maybe = registry.resolveByPath(cwd) as unknown;
      const isThenable = !!maybe && typeof (maybe as Promise<unknown>).then === 'function';
      if (!isThenable) {
        const workspace = maybe as DshWorkspace | null | undefined;
        if (workspace && typeof workspace.title === 'string' && workspace.title) return workspace.title;
      }
    }
  } catch {
    /* 退回主目录遍历 */
  }
  const matched = findWorkspaceByMainDirectorySync(ctx, cwd);
  if (matched?.title) return matched.title;
  try {
    return path.basename(cwd);
  } catch {
    return '';
  }
}
