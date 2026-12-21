/**
 * 防休眠：按设置向系统申请「不要因空闲进入睡眠」。
 *
 * 三平台各起一个常驻子进程，进程退出即自动释放：
 * - Windows：PowerShell 调 `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)`，
 *   循环里盯着父进程，DSH 被强杀后 20 秒内自己退掉，不会留下「永不睡眠」的孤儿进程；
 * - macOS：`caffeinate -i -w <父 pid>`，父进程结束即退出；
 * - Linux：`systemd-inhibit --what=idle:sleep --mode=block`。
 *
 * 这里只处理「空闲睡眠」这一件事：手动睡眠、合盖、按电源键、组策略强制睡眠
 * 都优先于本机制，`SetThreadExecutionState` 本身也拦不住这些动作。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import type { KeepAwakeSettings } from '../types/state.js';
import { normalizeKeepAwake } from '../shared/defaults.js';
import { asRecord, readState } from './state.js';

/** 防休眠的两种生效模式；`null` 表示不阻止。 */
export type KeepAwakeMode = 'dialogue' | 'always';

/** `turn/end` 之后等这么久再释放，避免连续追问时反复起停子进程。 */
const RELEASE_GRACE_MS = 30_000;

/** 运行状态兜底探测的间隔。 */
const POLL_MS = 30_000;

/** Windows 的 `ES_CONTINUOUS | ES_SYSTEM_REQUIRED`：持续保持系统工作状态，允许屏幕关闭。 */
const WIN_EXECUTION_FLAGS = 0x80000001;

/** 当前持有的阻断进程；同一时刻最多一个。 */
let blocker: { mode: KeepAwakeMode; child: ChildProcess } | null = null;

/** 正在跑任务的会话 id 集合（含子代理会话）。 */
const busySessions = new Set<string>();

/** 释放宽限计时器。 */
let releaseTimer: NodeJS.Timeout | null = null;

/** 兜底探测计时器。 */
let pollTimer: NodeJS.Timeout | null = null;

/** 最近一次读到的设置，事件触发时用它重新判定。 */
let currentSettings: KeepAwakeSettings = normalizeKeepAwake(null);

/**
 * 纯判定：给定设置与「有没有任务在跑」，返回应生效的模式。
 * 「始终」优先，两个开关互不影响，是逻辑或的关系。
 */
export function decideKeepAwake(settings: KeepAwakeSettings, busy: boolean): KeepAwakeMode | null {
  if (settings.always === true) return 'always';
  if (settings.dialogue === true && busy) return 'dialogue';
  return null;
}

/** 纯构造：按平台给出阻断命令；不支持的平台返回 `null`。 */
export function buildKeepAwakeCommand(
  platform: NodeJS.Platform,
  parentPid: number,
): { command: string; args: string[] } | null {
  if (platform === 'win32') {
    const script = [
      "Add-Type -Namespace DshPower -Name Native -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint esFlags);'",
      `[void][DshPower.Native]::SetThreadExecutionState(${WIN_EXECUTION_FLAGS})`,
      `while (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 20 }`,
    ].join('; ');
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
    };
  }
  if (platform === 'darwin') {
    return { command: '/usr/bin/caffeinate', args: ['-i', '-w', String(parentPid)] };
  }
  if (platform === 'linux') {
    return {
      command: 'systemd-inhibit',
      args: ['--what=idle:sleep', '--mode=block', '--who=dsh-omni-keeper', '--why=DSH task running', 'sleep', 'infinity'],
    };
  }
  return null;
}

/** 读设置里的防休眠配置。 */
export function readKeepAwakeSettings(ctx: DshHostCtx): KeepAwakeSettings {
  try {
    const state = readState();
    const settings = asRecord(asRecord(state).settings);
    return normalizeKeepAwake(settings.keepAwake);
  } catch {
    return normalizeKeepAwake(null);
  }
}

/** 当前是否持有阻断，供状态展示与测试使用。 */
export function keepAwakeStatus(): { active: boolean; mode: KeepAwakeMode | null } {
  return { active: blocker !== null, mode: blocker ? blocker.mode : null };
}

function stopBlocker(): void {
  if (!blocker) return;
  const current = blocker;
  blocker = null;
  try {
    current.child.kill();
  } catch {
    /* 进程可能已经自己退出 */
  }
}

function startBlocker(ctx: DshHostCtx, mode: KeepAwakeMode): void {
  const spec = buildKeepAwakeCommand(process.platform, process.pid);
  if (!spec) return;
  let child: ChildProcess;
  try {
    child = spawn(spec.command, spec.args, { windowsHide: true, stdio: 'ignore' });
  } catch (error) {
    try {
      ctx.logger?.warn?.('[dsh-omni-keeper] keep-awake spawn failed', error);
    } catch {
      /* 忽略日志失败 */
    }
    return;
  }
  blocker = { mode, child };
  // 子进程不拖住事件循环：宿主本来就常驻，退出后子进程会按父 pid 探测自己在 20 秒内退掉。
  // 少了这一句，任何 import 插件入口的测试（建了 ctx、跑完就结束）都会被它挂住不退出。
  child.unref();
  child.once('error', (error) => {
    if (blocker && blocker.child === child) blocker = null;
    try {
      ctx.logger?.warn?.('[dsh-omni-keeper] keep-awake process error', error);
    } catch {
      /* 忽略日志失败 */
    }
  });
  child.once('exit', () => {
    if (blocker && blocker.child === child) blocker = null;
  });
}

function cancelRelease(): void {
  if (!releaseTimer) return;
  clearTimeout(releaseTimer);
  releaseTimer = null;
}

/** 会话全空时安排一次延迟释放，避免追问间隙反复起停。 */
function scheduleRelease(ctx: DshHostCtx): void {
  if (releaseTimer || busySessions.size > 0) return;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    applyKeepAwake(ctx, currentSettings);
  }, RELEASE_GRACE_MS);
  // 计时器不拖住宿主退出：宿主本来就有常驻句柄，unref 不影响生效时机。
  releaseTimer.unref?.();
}

/** 按「设置 + 当前忙碌状态」收敛到应生效的模式；模式没变就不动进程。 */
export function applyKeepAwake(ctx: DshHostCtx, settings: KeepAwakeSettings): void {
  currentSettings = settings;
  const wanted = decideKeepAwake(settings, busySessions.size > 0);
  if ((blocker ? blocker.mode : null) === wanted) return;
  if (blocker) stopBlocker();
  if (wanted) startBlocker(ctx, wanted);
}

/** 重新读设置并应用；设置变更后调用。 */
export function refreshKeepAwake(ctx: DshHostCtx): void {
  applyKeepAwake(ctx, readKeepAwakeSettings(ctx));
}

/** 宿主会话控制器里的运行中集合；探测失败返回 `null`（区别于「确实没有任务」。 */
async function probeRunningSessions(ctx: DshHostCtx): Promise<Set<string> | null> {
  try {
    const controller = ctx.sessionController;
    if (!controller || typeof controller.list !== 'function') return null;
    const result = await controller.list({}, new AbortController().signal);
    const items = Array.isArray(result?.items) ? result.items : null;
    if (!items) return null;
    const set = new Set<string>();
    for (const item of items) {
      const row = asRecord(item);
      if (row.running === true && typeof row.sessionId === 'string') set.add(row.sessionId);
    }
    return set;
  } catch {
    return null;
  }
}

/**
 * 挂上防休眠：启动时按当前设置生效，订阅会话事件判断任务忙闲，
 * 并用运行状态探测兜底（插件启用时任务可能已经在跑）。
 * 返回的解绑函数会关掉子进程与所有计时器。
 */
export function installKeepAwakeWatchers(ctx: DshHostCtx): () => void {
  currentSettings = readKeepAwakeSettings(ctx);
  applyKeepAwake(ctx, currentSettings);

  const disposers: Array<() => void> = [];
  if (typeof ctx.on === 'function') {
    const dispose = ctx.on('session/event', function (this: unknown, session: unknown, event: unknown) {
      try {
        const live = session as { id?: unknown } | null | undefined;
        const sessionId = live && typeof live.id === 'string' ? live.id : '';
        const row = asRecord(event);
        if (row.type === 'turn/end') {
          if (sessionId) busySessions.delete(sessionId);
          scheduleRelease(ctx);
          return;
        }
        if (sessionId) busySessions.add(sessionId);
        cancelRelease();
        applyKeepAwake(ctx, currentSettings);
      } catch {
        /* 单个事件解析失败不影响其它会话 */
      }
    });
    if (typeof dispose === 'function') disposers.push(dispose);
  }

  pollTimer = setInterval(() => {
    void probeRunningSessions(ctx).then((running) => {
      if (!running) return;
      if (running.size > 0) {
        busySessions.clear();
        for (const id of running) busySessions.add(id);
        cancelRelease();
      } else {
        busySessions.clear();
      }
      applyKeepAwake(ctx, currentSettings);
    });
  }, POLL_MS);
  // 同上：兜底探测只是定时校对，不该让进程迟迟不退出
  // （测试直接调用 apply 后丢弃 disposer 时尤其明显）。
  pollTimer.unref?.();

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* 忽略解绑失败 */
      }
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    cancelRelease();
    busySessions.clear();
    stopBlocker();
  };
}
