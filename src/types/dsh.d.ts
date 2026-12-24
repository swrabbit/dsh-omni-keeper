/**
 * DSH Web 客户端运行时声明。
 *
 * 宿主没有官方类型包，这里的签名按实测行为描述：不确定的地方标 @unknown，
 * 允许先用宽类型承接，但不要用 @ts-ignore 掩盖真实错误（见 TODO-MIGRATION 5.3）。
 */

interface DshModuleLoader {
  /** 注册一个客户端模块；`factory` 内可通过 `require` 取宿主注入的包（如 react）。 */
  load(options: {
    id: string;
    factory(require: (name: string) => any): any;
  }): void;
}

interface Window {
  __ModuleLoader__: DshModuleLoader;
}

/**
 * File System Access API 的部分形状：只有 Chromium 提供，缺失时 download 回退到 a[download]。
 * @unknown 只声明实际用到的成员，宿主是否支持靠运行时判 typeof。
 */
interface DshWritableStream {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
}

interface DshFileHandle {
  createWritable(): Promise<DshWritableStream>;
}

interface Window {
  showSaveFilePicker?(options?: { suggestedName?: string }): Promise<DshFileHandle>;
}

/**
 * 宿主在客户端注入的全局 wire：目前只用 `release.version` 判断宿主版本。
 * @unknown 其余字段（插件清单、路径等）宿主另有 bridge 提供，这里不声明。
 */
interface DshBootWire {
  release?: { version?: unknown };
}

/** 宿主版本探测的第二个来源：全局 wire 缺失时才看 `boot.dshVersion`。 */
declare var __DSH_BOOT__: DshBootWire | undefined;

/**
 * Safari / 旧 WebKit 前缀的 AudioContext：提示音合成按 `AudioContext ?? webkitAudioContext` 取构造器，
 * 两边都不存在时静默跳过播放。
 */
interface Window {
  webkitAudioContext?: typeof AudioContext;
}

/**
 * 全局轻提示节点（`#ss-global-toast`）上挂的自动关闭定时器句柄，
 * 由 `client/ui/global-toast.ts` 统一设置与清理；DOM 类型里没有这个私有字段。
 */
interface HTMLElement {
  __ssTimer?: ReturnType<typeof setTimeout>;
}

/**
 * Electron 主进程在 process 上挂了 resourcesPath（@types/node 不声明）。
 * 宿主版本探测只读这一个字段，缺失时按「探测不到」处理。
 */
declare namespace NodeJS {
  interface Process {
    resourcesPath?: string;
  }
}

/** 宿主注入的 ctx：只声明当前用到的成员。@unknown 具体字段含义待实测补齐。 */
interface DshCtx {
  effect(fn: () => void | (() => void), label?: string): void;
  locale: {
    register(ns: string, dict: Record<string, unknown>): void;
    /** 绑定命名空间，返回该命名空间的 `t(key)`。 */
    bind(ns: string): (key: string, params?: Record<string, unknown>) => string;
    /** 语言切换订阅，返回注销函数。 */
    subscribe(listener: () => void): () => void;
    /** 当前语言快照；不同宿主版本字段名不一，逐个取。 */
    getSnapshot(): Record<string, any> | null | undefined;
    getLocale?(): unknown;
    t?(ns: string, key: string, params?: Record<string, unknown>): string;
  };
  slots: Record<string, any>;
  theme: Record<string, any>;
  layout: Record<string, any>;
  sessions: Record<string, any>;
  uiWorkspace: Record<string, any>;
  /** 依赖注入：宿主备好所列服务后回调，回调里可继续 `effect`。 */
  inject?(names: string[], callback: (scope: DshServiceScope) => void): void;
}

/** `ctx.inject` 回调里的服务作用域：按服务名挂载，另带 `effect`。 */
interface DshServiceScope {
  effect(fn: () => void | (() => void), label?: string): void;
  shortcuts?: Record<string, any>;
  [key: string]: any;
}

/* ------------------------------------------------------------------ 宿主侧 */

/**
 * 宿主 web 服务：`register` 按前缀挂路由，返回注销函数。
 * @unknown 除 prefix 外的挂载方式（精确路径、中间件）未实测，暂不声明。
 */
interface DshWebServer {
  register(options: {
    kind: 'prefix';
    path: string;
    handler(
      req: import('node:http').IncomingMessage,
      res: import('node:http').ServerResponse,
    ): Promise<void> | void;
  }): () => void;
}

/**
 * 旧版连接栅栏：返回非 undefined 即视为「拒绝」，调用方回 403。
 * @unknown 返回值类型没实测过（只做 `!== undefined` 判断），统一按 unknown 收。
 */
interface DshConnectionFence {
  requestRejection?(req: import('node:http').IncomingMessage): unknown;
}

/** 根上下文的事件总线：`on` 返回 dispose，宿主版本不回调型成员时跳过整个监听。 */
interface DshRootEvents {
  on?(event: string, listener: (payload: unknown) => unknown): (() => void) | void;
}

/**
 * 宿主插件 ctx：宿主没有官方类型包，这里只声明插件实际调用的成员。
 * @unknown 方法缺失是常态（不同 DSH 版本服务不同），调用前一律先判 `typeof`。
 */
interface DshHostCtx {
  /** 生命周期钩子：入参返回卸载函数，插件卸载时调用。 */
  effect(fn: () => void | (() => void), label?: string): void;
  /** 宿主 web 服务：按前缀挂一条路由（`apply` 的 API 入口就挂在这里）。 */
  webServer: DshWebServer;
  /** 旧版连接栅栏（DSH 0.3 已移除该服务），成员缺失是常态。 */
  connection?: DshConnectionFence;
  /** 根上下文：插件间事件总线。取用可能抛错，调用方一律 try 包裹。 */
  root?: DshRootEvents;
  get?(name: string): unknown;
  workspaceRegistry: DshWorkspaceRegistry;
  sessionController?: DshSessionController;
  /** 会话持久层：列快照、读单个快照、按 id 打开事件流。 */
  sessionPersistence: DshSessionPersistence;
  /** 运行中的会话服务（0.3 起可能缺失）。 */
  sessions?: unknown;
  emit?(event: string, payload: unknown): void;
  /** 事件总线（cordis `on`）；返回 dispose，宿主不支持时整段监听跳过。 */
  on?(event: string, listener: (this: unknown, ...args: unknown[]) => unknown): (() => void) | void;
  /** 宿主日志；不可用时调用方一律 try 包裹。 */
  logger?: { warn?(...args: unknown[]): unknown };
}

/** `workspaceRegistry` 里的一条工作区：会话清单 + 挂载/卸载。 */
interface DshWorkspace {
  id: string;
  title?: string;
  /** 工作区目录（0.3 字段；0.4 起删除，改由默认环境的 resources 提供）。 */
  path?: string;
  /** 0.4 起的默认环境 id，配合 environments.mainDirectory 取主目录。 */
  defaultEnvironmentId?: string;
  createdAt?: number;
  updatedAt?: number;
  sessionIds: string[];
  detachSession(sessionId: string): Promise<unknown>;
  attachSession(sessionId: string): Promise<unknown>;
}

/** 工作区环境表：0.4 起保存一个工作区的本地目录等资源。 */
interface DshWorkspaceEnvironments {
  mainDirectory(environmentId: string): string | undefined;
}

/** 工作区注册表：按 id / 路径查，缺路径时可新建；会话的归档与固定也挂在这里。 */
interface DshWorkspaceRegistry {
  list(): DshWorkspace[];
  get(id: string): DshWorkspace | null | undefined;
  /** 0.4 起为异步 Promise；旧版同步返回，调用处统一 await。 */
  resolveByPath(cwd: string): DshWorkspace | null | undefined | Promise<DshWorkspace | null | undefined>;
  /** 0.4 起为异步 Promise；旧版同步返回，调用处统一 await。 */
  create(cwd: string, title?: string): DshWorkspace | Promise<DshWorkspace>;
  /** 0.4 起存在；旧版宿主没有该字段。 */
  environments?: DshWorkspaceEnvironments;
  archiveSession?(sessionId: string, options?: { stopActivity?: boolean }): Promise<unknown>;
  unarchiveSession?(sessionId: string): Promise<unknown>;
  unpinSession?(sessionId: string): Promise<unknown>;
}

/** 会话持久层的快照：头部元信息与日志位置，`stat()` 不解码日志。 */
interface DshSessionSnapshot {
  sizeBytes?: number;
  revision?: string | number;
  eventCount?: number;
  formatStatus?: string;
  header?: {
    id?: string;
    createdAt?: number;
    origin?: string;
    parentSession?: string;
  };
  location?: {
    kind?: string;
    path?: string;
  };
}

/** 打开后的事件流句柄。 */
interface DshSessionHandle {
  read(): Promise<{ events?: unknown[] }>;
  close(): Promise<void>;
}

/** 会话持久层服务。 */
interface DshSessionPersistence {
  list(): Promise<DshSessionSnapshot[]>;
  stat(sessionId: string): Promise<DshSessionSnapshot | null>;
  open(sessionId: string, mode: string): Promise<DshSessionHandle>;
}

/** 会话控制器：列运行态会话；0.2 时代还兼管「打开工作区路径」。 */
interface DshSessionController {
  list(options: Record<string, unknown>, signal: AbortSignal): Promise<{ items?: unknown[] }>;
  openWorkspacePath?(options: { path: string }, signal: AbortSignal): Promise<{ opened?: boolean }>;
  canOpenWorkspacePath?(): boolean;
}

/** DSH 0.3 起的桌面文件服务：把宿主路径交给系统文件管理器。 */
interface DshDesktopFiles {
  open?(options: { path: string; action: 'open' | 'reveal' }, signal: AbortSignal): Promise<{ opened?: boolean }>;
  canOpen?(): boolean;
}

/** Agent 预设服务：预设注册表与组合清单。 */
interface DshAgentPresets {
  compositionInventory?(): Promise<unknown>;
  list?(): Promise<unknown>;
}

/** 宿主 llm 服务：列出 provider / model，并以流式方式执行一次补全。 */
interface DshLlmService {
  listProviders?(): unknown;
  listModels(providerId: string): Promise<unknown>;
  stream(options: DshLlmStreamOptions): AsyncIterable<unknown>;
}

/** 一次流式补全的入参：模型选择、提示词、消息序列与取消信号；消息内的 content 段由宿主解释。 */
interface DshLlmStreamOptions {
  provider: string;
  model: string;
  system: string;
  messages: Array<{ role: string; content: Array<{ type: string; text: string }> }>;
  temperature: number;
  maxTokens: number;
  signal: AbortSignal;
}
