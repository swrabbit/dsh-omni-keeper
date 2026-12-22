/**
 * 共享默认值与归一化：设置项默认值、通知默认配置、以及各类取值收敛函数。
 */
import { EXPORT_FORMATS } from './constants.js';
import type {
  AutoCleanAction,
  AutoCleanSettings,
  ExportFormat,
  KeepAwakeSettings,
  KeeperSettings,
  KeeperState,
  NotifyLastChannels,
  NotifySettings,
  NotifySoundEntry,
  RowPreviewSettings,
  SoundKind,
} from '../types/state.js';

/**
 * 归一化函数统一收 `unknown`：入参来自磁盘上的 JSON，任何形状都可能出现。
 * 这里只做一次断言把「对象」收成可索引的记录，后续字段全部按实际类型逐项判断。
 */
function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/** 提示音分组：`normal` 是完成音，`interrupt` 是需要用户介入时的提醒音；音色文件与开关都按这个键分组。 */
export const SOUND_KINDS: SoundKind[] = ['normal', 'interrupt'];

/** 自定义音上传时按扩展名取 MIME，只接受这三种格式。 */
export const SOUND_MIME: Record<'mp3' | 'wav' | 'ogg', string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

/** 自定义音文件上限 2 MB：客户端上传前先判，宿主保存时再兜一次。 */
export const SOUND_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 通知默认值。
 * `enabled` 不是独立开关，而是横幅（`system`）与声音（`sound`）聚合出来的结果，见 `normalizeNotificationSettings`。
 */
export const NOTIFY_DEFAULTS: NotifySettings = {
  enabled: true,
  onDone: true,
  onError: true,
  onAsk: true,
  system: true,
  inApp: true,
  unfocusedOnly: true,
  // `sound` 是音频开关通道：'none' 静音，其它值都表示开启。
  // `sounds` 保存各分组的音频文件名。
  sound: 'system',
  // 总开关由两个通道推导；这里记住上一次非空组合，
  // 重新打开时恢复用户原来的设置。
  lastChannels: { banner: true, sound: true },
  volume: 100,
  sounds: { normal: { name: '' }, interrupt: { name: '' } },
  openOnClick: true,
  // 免打扰时段：在本地时间的窗口内，横幅和音效都压住不发，
  // 但通知中心仍会记录条目。
  quiet: { enabled: false, start: '22:00', end: '08:00' },
  // 只静音完成提醒；失败和待处理的提问照常放行。
  muteDone: false,
  // 这些工作区的通知会被压住（历史记录不受影响）。
  mutedWorkspaces: [],
  // 通知中心历史按浏览器分别存储，但这个设置和其它通知选项放在一起，
  // 让每个浏览器遵循同一规则。0 表示永久保留；否则超过 N 天的条目会被清理。
  recordEnabled: true,
  historyDays: 30,
};

/** 设置默认值：与 `state.json` 的 `settings` 同形，`DEFAULT_STATE` 直接展开它。 */
export const DEFAULT_SETTINGS: KeeperSettings = {
  deleteMode: 'trash',
  confirmPurge: true,
  defaultExportFormat: 'md',
  rowPreview: { enabled: true, delay: 400 },
  notifications: { ...NOTIFY_DEFAULTS },
  // 手工触发的「自动整理」建议：客户端只做预览，
  // 用户明确确认后才执行，绝不挂后台定时器。
  autoClean: { enabled: false, idleDays: 30, sizeMb: 50, includeBlank: false, action: 'archive', excludedWorkspaces: [] },
  // 防休眠：两个开关默认都开，但互不联动，
  // 生效条件是「始终」或「对话时且有任务在跑」。
  keepAwake: { dialogue: true, always: true },
};

/** 归一化防休眠设置：两个独立开关，默认都开，缺字段按默认值回落。 */
export function normalizeKeepAwake(value: unknown): KeepAwakeSettings {
  const raw = asRecord(value);
  return {
    dialogue: raw.dialogue !== false,
    always: raw.always !== false,
  };
}

/** 归一化单条自定义音：只取 `name` 并截到 120 字符，取不到就是空串（表示用内置音）。 */
export function normalizeSoundEntry(value: unknown): NotifySoundEntry {
  const raw = asRecord(value);
  return { name: typeof raw.name === 'string' ? raw.name.slice(0, 120) : '' };
}

/**
 * 归一化「上次的通道组合」：字段缺失时沿用传入的 `fallback`；
 * 两个通道都关过则视为没有可复原的组合，回到「两个都开」。
 */
export function normalizeNotifyLastChannels(value: unknown, fallback: NotifyLastChannels): NotifyLastChannels {
  const raw = value !== null && typeof value === 'object' ? asRecord(value) : null;
  const banner = raw ? raw.banner !== false : fallback.banner;
  const sound = raw ? raw.sound !== false : fallback.sound;
  if (banner || sound) return { banner, sound };
  if (fallback.banner || fallback.sound) return { banner: fallback.banner, sound: fallback.sound };
  return { banner: true, sound: true };
}

/** 归一化 `HH:mm` 时钟串：格式不合法就回落 `fallback`，不尝试纠正越界时间。 */
export function normalizeClock(value: unknown, fallback: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(typeof value === 'string' ? value.trim() : '');
  return match ? `${match[1]}:${match[2]}` : fallback;
}

/**
 * 归一化通知设置：入参是磁盘上的任意 JSON，缺字段按默认、脏字段逐项回落。
 * 总开关 `enabled` 由两个通道聚合，不会出现「开着但通道全关」的状态；
 * 音量夹在 0–100，历史保留天数只认 0/7/30/90，`custom` 已并入内置音。
 */
export function normalizeNotificationSettings(value: unknown): NotifySettings {
  const raw = asRecord(value);
  // 旧版本用 'custom' 表示合成音色；那种合成音现在就是内置默认，
  // 因此只有 'none' 还表示静音。
  const sound = raw.sound === 'none' ? 'none' : 'system';
  const rawBanner = raw.system !== false;
  const rawSoundOn = sound !== 'none';
  const lastChannels = normalizeNotifyLastChannels(raw.lastChannels, {
    banner: rawBanner,
    sound: rawSoundOn,
  });
  // 总开关是两个通道的聚合：关掉它清空两者，最后一个通道关掉也会把它带关，
  // 持久化状态不会在所有通道都静音时还写着「已开启」。
  const enabled = raw.enabled !== false;
  const banner = enabled && rawBanner;
  const soundOn = enabled && rawSoundOn;
  const volume = Number(raw.volume);
  const rawSounds = asRecord(raw.sounds);
  const quiet = asRecord(raw.quiet);
  // 新增 SoundKind 时这里要同步补一行，否则该组会退回默认音。
  const sounds: Record<SoundKind, NotifySoundEntry> = {
    normal: normalizeSoundEntry(rawSounds.normal),
    interrupt: normalizeSoundEntry(rawSounds.interrupt),
  };
  return {
    enabled: banner || soundOn,
    onDone: raw.onDone !== false,
    onError: raw.onError !== false,
    onAsk: raw.onAsk !== false,
    system: banner,
    // 「提醒方式」卡片已并入横幅开关：应用内提示只是兜底，
    // 横幅也只在后台出现，所以两者都固定为开。
    inApp: true,
    unfocusedOnly: true,
    sound: soundOn ? 'system' : 'none',
    lastChannels,
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : 100,
    sounds,
    quiet: {
      enabled: quiet.enabled === true,
      start: normalizeClock(quiet.start, '22:00'),
      end: normalizeClock(quiet.end, '08:00'),
    },
    muteDone: raw.muteDone === true,
    mutedWorkspaces: Array.isArray(raw.mutedWorkspaces)
      ? raw.mutedWorkspaces.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, 100)
      : [],
    recordEnabled: raw.recordEnabled !== false,
    historyDays: [0, 7, 30, 90].includes(Number(raw.historyDays)) ? Number(raw.historyDays) : 30,
    openOnClick: raw.openOnClick !== false,
  };
}

/**
 * `state.json` 的结构版本，只用于标记，不参与改写存量数据：文件里存着的设置一律优先，
 * 默认值只在字段缺失或非法时补位。
 */
export const STATE_VERSION = 2;

/** `state.json` 的初始值：无隐藏面板、`updatedAt` 为 0（首次写入时由宿主刷新）。 */
export const DEFAULT_STATE: KeeperState = {
  version: STATE_VERSION,
  hiddenPanels: [],
  settings: { ...DEFAULT_SETTINGS },
  updatedAt: 0,
};

/** 归一化导出格式：不在 `EXPORT_FORMATS` 里的值统一回落 `md`。 */
export function normalizeExportFormat(value: unknown): ExportFormat {
  return EXPORT_FORMATS.find((item) => item === value) ?? 'md';
}

/** 悬停预览的延迟候选（毫秒），设置页下拉只列这四档。 */
export const ROW_PREVIEW_DELAYS: number[] = [300, 400, 600, 800];

/** 归一化行预览设置：`delay` 只接受 `ROW_PREVIEW_DELAYS` 里的档位，其余回落 400 ms。 */
export function normalizeRowPreview(value: unknown): RowPreviewSettings {
  const raw = asRecord(value);
  const delay = typeof raw.delay === 'number' && ROW_PREVIEW_DELAYS.includes(raw.delay) ? raw.delay : 400;
  return { enabled: raw.enabled !== false, delay };
}

/** 自动整理只有两种动作，默认 `archive`（进回收站的是 `trash`）。 */
export const AUTO_CLEAN_ACTIONS: AutoCleanAction[] = ['archive', 'trash'];

/**
 * 归一化自动整理设置：数值项各自按区间取整收敛（闲置天数 ≤3650、体积 ≤100 MB），
 * 动作不在枚举内回落 `archive`，排除列表只留 1–199 字符的字符串并去重。
 */
export function normalizeAutoCleanSettings(value: unknown): AutoCleanSettings {
  const raw = asRecord(value);
  const clampInt = (input: unknown, min: number, max: number, fallback: number): number => {
    const number = Number(input);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.round(number)));
  };
  const action = AUTO_CLEAN_ACTIONS.find((item) => item === raw.action) ?? 'archive';
  return {
    enabled: raw.enabled === true,
    idleDays: clampInt(raw.idleDays, 0, 3650, 30),
    sizeMb: clampInt(raw.sizeMb, 0, 102400, 50),
    includeBlank: raw.includeBlank === true,
    action,
    excludedWorkspaces: Array.isArray(raw.excludedWorkspaces)
      ? [
          ...new Set(
            raw.excludedWorkspaces.filter(
              (id): id is string => typeof id === 'string' && id.length > 0 && id.length < 200,
            ),
          ),
        ]
      : [],
  };
}
