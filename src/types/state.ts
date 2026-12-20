/**
 * 持久化状态契约类型：`state.json` 的结构与全部设置项。
 *
 * 字段顺序与默认值以 `src/shared/defaults.ts` 的 `DEFAULT_STATE` / `DEFAULT_SETTINGS` 为准，
 * 归一化函数的返回值必须满足这里的形状。改动会同时影响 `state.json` 的读写，
 * 属于 5.1 第 8 条「存储结构零改动」的范围，动之前先确认兼容。
 */

/** 删除会话的行为：进回收站还是直接删除。 */
export type DeleteMode = 'trash' | 'delete';

/** 导出格式；与 `shared/constants.ts` 的 `EXPORT_FORMATS` 一一对应。 */
export type ExportFormat = 'jsonl' | 'md' | 'txt' | 'html' | 'zstd';

/** 自动整理建议的默认动作。 */
export type AutoCleanAction = 'archive' | 'trash';

/** 提示音分组：普通完成音与需要用户介入时的提醒音。 */
export type SoundKind = 'normal' | 'interrupt';

/** 行悬停预览：开关与延迟毫秒数（只允许 300/400/600/800）。 */
export interface RowPreviewSettings {
  enabled: boolean;
  delay: number;
}

/** 自定义提示音条目；`name` 为空表示使用内置音。 */
export interface NotifySoundEntry {
  name: string;
}

/** 两个提醒通道（桌面横幅与声音）的上次组合，用于总开关重新打开时复原。 */
export interface NotifyLastChannels {
  banner: boolean;
  sound: boolean;
}

/** 免打扰时段，`start` / `end` 为 `HH:mm` 本地时间。 */
export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}

/**
 * 通知设置。
 * `enabled` 是聚合出来的总开关：横幅与声音都关时为 false，任一通道打开才为 true。
 */
export interface NotifySettings {
  enabled: boolean;
  onDone: boolean;
  onError: boolean;
  onAsk: boolean;
  /** 桌面横幅通道。 */
  system: boolean;
  /** 应用内轻提示，当前固定为 true（仅作横幅的兜底）。 */
  inApp: boolean;
  /** 仅在窗口失焦时提醒，当前固定为 true。 */
  unfocusedOnly: boolean;
  /** 声音通道开关；历史值 `custom` 已归一为 `system`。 */
  sound: 'system' | 'none';
  lastChannels: NotifyLastChannels;
  /** 0–100。 */
  volume: number;
  sounds: Record<SoundKind, NotifySoundEntry>;
  openOnClick: boolean;
  quiet: QuietHours;
  muteDone: boolean;
  mutedWorkspaces: string[];
  recordEnabled: boolean;
  /** 通知历史保留天数，0 表示永久保留。 */
  historyDays: number;
}

/** 自动整理：只出建议，执行前必须由用户确认，从不后台自行执行。 */
export interface AutoCleanSettings {
  enabled: boolean;
  idleDays: number;
  sizeMb: number;
  includeBlank: boolean;
  action: AutoCleanAction;
  excludedWorkspaces: string[];
}

/** 防休眠：两个开关各自独立，生效条件是「始终」或「对话时且有任务在跑」。 */
export interface KeepAwakeSettings {
  /** 对话时防止休眠：DSH 生成或恢复期间阻止系统进入睡眠。 */
  dialogue: boolean;
  /** 始终防止休眠：应用未关闭就一直阻止系统进入睡眠。 */
  always: boolean;
}

/** 插件设置全集。 */
export interface KeeperSettings {
  deleteMode: DeleteMode;
  confirmPurge: boolean;
  defaultExportFormat: ExportFormat;
  rowPreview: RowPreviewSettings;
  notifications: NotifySettings;
  autoClean: AutoCleanSettings;
  keepAwake: KeepAwakeSettings;
}

/** `state.json` 的根结构。 */
export interface KeeperState {
  version: number;
  /** 被用户隐藏的侧栏面板 id。 */
  hiddenPanels: string[];
  settings: KeeperSettings;
  updatedAt: number;
}
