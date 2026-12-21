/**
 * 插件域契约类型：插件清单行、来源/作用域标记与更新结果。
 *
 * 形状取自 `src/host/plugins-inventory.ts` 的清单行构造与 `src/host/plugins-update.ts`
 * 的更新流程；客户端 `views/plugins/*` 直接消费这些字段，改字段名要同时改两侧。
 */

/** 插件在组合平面上的作用域：全局宿主加载器或 Agent 预设会话。 */
export type PluginScope = 'global' | 'session';

/** 行内「来源」徽标的分组键，与 `views/plugins/catalog.ts` 的 `originKeyOf()` 对应。 */
export type PluginOriginKey = 'builtin' | 'official' | 'local' | 'preset' | 'thirdparty' | 'unknown';

/** 兼容性徽标色调；`reading` 表示宿主要求还在读取。 */
export type CompatTone = 'on' | 'off' | 'warn' | 'failed' | 'reading';

/**
 * 宿主可能给的本地化文本：要么已经是单一字符串，要么是 `{ zh: '…', en: '…' }` 多语言表。
 * 清单行原样透传，由客户端 `pickLocalized()` 决定取哪一路。
 */
export type LocalizedText = string | Record<string, string>;

/** 预设声明；`enabled` 为 `'conditional'` 表示按条件启用。 */
export interface PluginPresetInfo {
  id: string;
  name: string;
  default?: boolean;
  enabled?: boolean | 'conditional';
  /** `enabled: 'conditional'` 时宿主给出的条件表达式。 */
  condition?: string | null;
}

/**
 * 插件清单的一行。
 * 大量字段来自宿主的 bundle 元数据，宿主没给就是 null——所以这里保留 null 而不是可选，
 * 三态（有值 / 明确为空 / 缺失）在界面上表现不同。
 */
export interface PluginInventoryItem {
  entryId: string | null;
  moduleName: string | null;
  shortName: string | null;
  /** 归一化后的模块名（小写、去掉非字母数字），用作 Map 键。 */
  key: string;
  enabled: boolean;
  fiberPhase: string | null;
  /** 只读原因，例如 `preset-managed`；非空表示不可禁用/卸载。 */
  readOnlyReason: string | null;
  patchId: string | null;
  /** 只在补丁残留的「幽灵行」上出现。 */
  disabledByProfile?: boolean;
  version: string | null;
  /**
   * 该插件包 package.json 里 `engines.dsh` 的声明值。
   * 宿主清单接口不提供这一项，由本插件按包名回读 profile 下的包清单补上；
   * null 表示没读到或没声明，配合 `engineUnreadable` 区分两者。
   */
  engineRange?: string | null;
  /** 回读该插件包清单失败（文件缺失或解析失败）时为 true。 */
  engineUnreadable?: boolean;
  official: boolean | null;
  /** bundle 的可用性来源，例如 `installation`。 */
  availability: string | null;
  removable: boolean | null;
  source: string | null;
  bundle: string | null;
  /** 原始标题：可能是字符串，也可能是宿主的多语言表。 */
  title: LocalizedText | null;
  /** 已选中的中文标题；没有中文时由客户端回退到 `title`。 */
  titleZh: string | null;
  /** 原始描述，形态同 `title`。 */
  description: LocalizedText | null;
  icon: string | null;
  scopes?: PluginScope[];
  presets?: PluginPresetInfo[];
}

/** 清单接口的返回值。`supported:false` 表示当前宿主版本读不到清单。 */
export interface PluginInventory {
  supported: boolean;
  items: PluginInventoryItem[];
  warning?: string;
  /** `supported:false` 的原因，例如 `manager-missing`。 */
  reason?: string;
}

/**
 * 单个包的更新检查结果，与宿主 `host/plugins-update.ts` 的 `UpdateCheckItem` 同形。
 * 键是 `entryId` / `moduleName`（不是 `name`）——客户端靠它跟清单行对齐。
 */
export interface PluginUpdateItem {
  entryId: string | null;
  moduleName: string;
  current: string | null;
  latest: string | null;
  updateAvailable: boolean;
  /** 终态：可更新 / 已最新 / 未查到。老宿主可能没有这个字段，界面需容忍缺失。 */
  state?: 'outdated' | 'current' | 'unavailable';
  error?: string;
}

/** 一次「检查更新」的聚合结果（宿主返回值，同时也是本地缓存的形状）。 */
export interface PluginUpdateResult {
  supported?: boolean;
  checkedAt?: number;
  items: PluginUpdateItem[];
}

/** 「更新这个包」的计划：从哪个版本到哪个版本（`planPluginUpdate` 的返回值）。 */
export interface PluginUpdatePlanView {
  name?: string;
  from: string;
  to: string;
  hmr?: boolean;
  versions?: string[];
}

/** 更新进度阶段，客户端据此显示「检查中 / 移除中 / 安装中 / 恢复中」。 */
export type PluginUpdateStep = 'checking' | 'removing' | 'installing' | 'restoring';

/** 一次更新任务的可轮询状态。 */
export interface PluginUpdateProgress {
  requestId: string;
  step: PluginUpdateStep;
  done: boolean;
  ok?: boolean;
  message?: string;
}
