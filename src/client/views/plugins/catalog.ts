/**
 * createPluginCatalog：从 client.js 的 MainPanel 里整体搬出的工厂，保持原来的闭包语义。
 *
 * 由 script 生成后手工整理过；调用方在每次渲染时传入当前状态，函数体内逻辑与原实现一致。
 *
 * P7-11：本文件是插件页的行数据契约落点——清单行统一用 `types/plugin.ts` 的
 * `PluginInventoryItem`，页面里所有「拿一行」的函数都收 `PluginInventoryItem | null`。
 */

import {
  compatibilityLabel,
  compatibilityReasonLabel,
  compatibilityState,
  detectClientDshVersion,
  judgeCompatibility,
} from '../../core/semver.js';
import { asRecord } from '../../core/format.js';
import { React } from '../../core/react.js';
import type {
  CompatTone,
  PluginInventory,
  PluginInventoryItem,
  PluginOriginKey,
} from '../../../types/plugin.js';

/** 文案函数：给一个 key，返回已翻译好的字符串。 */
export type PluginTranslate = (key: string) => string;

/** 侧栏面板行（宿主 panellist 的一条），插件行靠它反查清单。 */
export interface PluginPanelRow {
  id: string;
  registrant?: string | null;
  /** 提供该面板的真实包名；内置 bundle 的 registrant 只是压缩变量名，靠它反查。 */
  module?: string | null;
  label?: string | null;
  component?: unknown;
}

/** 记住的侧栏面板：插件被运行时禁用后，仍能就地显示「启用」。 */
export interface PluginPanelMemory {
  panelId: string;
  label: string;
  component?: unknown;
}

/** 只做成员判断的集合；参数收宽，免得每个调用点都先判空。 */
export interface PluginMembershipSet {
  has(value: unknown): boolean;
}

/** 作用域徽标：`key` 是文案键，`tone` 是 CSS 后缀。 */
export interface PluginScopeTag {
  key: string;
  tone: string;
  title?: string;
}

/** 兼容性徽标：文字 + 悬浮原因 + 色调 + 声明范围。 */
export interface PluginCompatInfo {
  text: string;
  reason: string;
  tone: CompatTone;
  range: string;
  /** 悬停提示：兼容且有范围时，在原因后补上具体兼容范围。 */
  title: string;
}

/** 目录工厂入参：面板 id、首屏数据、语言、插件清单与三个筛选值。 */
export interface PluginCatalogDeps {
  PANEL_ID: string;
  /** 本插件可能以哪些 bundle 名出现（含改名前的旧名）。 */
  SELF_BUNDLES: Set<string>;
  boot: unknown;
  bridge: { getLocaleId(): unknown };
  inventory: PluginInventory | null | undefined;
  /** 当前侧栏面板，用来按面板 id 取提供模块名。 */
  panels?: PluginPanelRow[];
  originFilter: string;
  scopeFilter: string;
  statusFilter: string;
  t: PluginTranslate;
}

/** 造一份插件目录：解析清单、归一化名字、按作用域与来源判定，并给出兼容徽标与更新阶段文案。 */
export function createPluginCatalog(deps: PluginCatalogDeps) {
  const {
    PANEL_ID,
    SELF_BUNDLES,
    boot,
    bridge,
    inventory,
    panels,
    originFilter,
    scopeFilter,
    statusFilter,
    t,
  } = deps;
  const normalizeName = (value: unknown): string =>
    String(value ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

  const localeId = bridge.getLocaleId();

  const localizeText = (value: unknown): string => {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (typeof value !== 'object') return '';
    // 多语言表是 `{ zh: '…', en: '…' }`；收紧成 Record 后逐键取值。
    const table = asRecord(value);
    const candidates = [localeId, String(localeId || '').split('-')[0], 'en'];
    for (const key of candidates) {
      if (!key) continue;
      const entry = table[String(key)];
      if (typeof entry === 'string') return entry;
    }
    const first = Object.values(table).find((entry) => typeof entry === 'string');
    return typeof first === 'string' ? first : '';
  };

  const inventoryItems: PluginInventoryItem[] = Array.isArray(inventory?.items) ? inventory.items : [];
  const inventoryByKey = new Map<string, PluginInventoryItem>();
  for (const item of inventoryItems) {
    const key = item?.key || normalizeName(item?.moduleName);
    if (key && !inventoryByKey.has(key)) inventoryByKey.set(key, item);
  }

  /** 面板 id → 提供该面板的真实包名（`entry.module`）。 */
  const moduleByPanelId = new Map<string, string>();
  for (const panel of Array.isArray(panels) ? panels : []) {
    const id = typeof panel?.id === 'string' ? panel.id : '';
    const mod = typeof panel?.module === 'string' ? panel.module : '';
    if (id && mod) moduleByPanelId.set(id, mod);
  }
  const panelModuleOf = (panelId: string | null | undefined): string =>
    (panelId && moduleByPanelId.get(panelId)) || '';

  /**
   * 侧栏面板反查清单行。三级，都要求可判定：
   * 1. `module` 全等：它就是提供面板的包名，最可靠。
   * 2. `registrant` 全等。
   * 3. `registrant` 唯一前缀，例如 `dsh-omni` → `dsh-omni-keeper`；
   *    出现多个候选就放弃，不挑一个。
   *
   * 历史上的双向 `includes` 会让任意短名字命中无关包（`Nv` 能匹配
   * `…package-i**nv**entory…`，`plugin` 能匹配 `dsh-plugin-market`），
   * 是标签串味的来源，已移除。
   */
  const findInventory = (panel: PluginPanelRow | null | undefined): PluginInventoryItem | null => {
    const moduleKey = normalizeName(panel?.module);
    if (moduleKey) {
      const byModule = inventoryByKey.get(moduleKey);
      if (byModule) return byModule;
    }
    const registrant = normalizeName(panel?.registrant);
    if (!registrant) return null;
    const exact = inventoryByKey.get(registrant);
    if (exact) return exact;
    let matched: PluginInventoryItem | null = null;
    for (const [key, item] of inventoryByKey) {
      if (!key || !key.startsWith(registrant)) continue;
      if (matched && matched !== item) return null;
      matched = item;
    }
    return matched;
  };

  /* ---- 组装面（宿主全局 Loader 与 Agent 预设会话） ---- */

  const scopesOf = (item: PluginInventoryItem | null | undefined): string[] => {
    const scopes = item && Array.isArray(item.scopes) ? item.scopes : [];
    return scopes.length > 0 ? scopes : ['global'];
  };

  const isSessionOnly = (item: PluginInventoryItem | null | undefined): boolean => {
    const scopes = scopesOf(item);
    return scopes.indexOf('session') !== -1 && scopes.indexOf('global') === -1;
  };

  const scopeTag = (item: PluginInventoryItem | null | undefined): PluginScopeTag => {
    const scopes = scopesOf(item);
    if (scopes.indexOf('global') !== -1 && scopes.indexOf('session') !== -1) {
      return { key: 'scopeBoth', tone: 'scope-both', title: t('scopeBothHint') };
    }
    if (scopes.indexOf('session') !== -1) {
      return { key: 'scopeSession', tone: 'scope-session', title: t('scopeSessionHint') };
    }
    return { key: 'scopeGlobal', tone: 'scope-global', title: t('scopeGlobalHint') };
  };

  const scopeMatches = (item: PluginInventoryItem | null | undefined): boolean => {
    if (scopeFilter === 'all') return true;
    const scopes = scopesOf(item);
    return scopeFilter === 'global' ? scopes.indexOf('global') !== -1 : scopes.indexOf('session') !== -1;
  };

  // 「是否启用」以清单行为准；不在清单里的行（比如内置的插件页入口）
  // 一律按已启用算。
  const statusMatches = (item: PluginInventoryItem | null | undefined): boolean => {
    if (statusFilter === 'all') return true;
    const enabled = item ? item.enabled !== false : true;
    return statusFilter === 'enabled' ? enabled : !enabled;
  };

  // DSH 内部虚拟节点（如 cordis:include）没有 bundle 元数据，模块名带 Loader
  // 内置前缀；第三方兜底不能把它们算进来。只看 readOnlyReason 判断不了来源，
  // 所以这里不用它。
  const isInternalNode = (item: PluginInventoryItem | null | undefined): boolean =>
    Boolean(
      item &&
        item.official !== true &&
        !item.availability &&
        !item.source &&
        !item.bundle &&
        /^(?:cordis|dsh|plugin):/i.test(String(item.moduleName || '')),
    );

  const isHostBundle = (item: PluginInventoryItem | null | undefined): boolean =>
    Boolean(item && item.availability === 'installation');

  const originKeyOf = (
    item: PluginInventoryItem | null | undefined,
    panelId?: string | null,
  ): PluginOriginKey => {
    // 查不到清单行就是查不到，不猜测；以前兜底成 builtin，会把
    // `registrant` 是注册函数名的面板错标成内置。
    if (!item) {
      // 唯一的例外有事实支撑：面板的提供模块落在 `@deepseek-ai/` 官方 scope，
      // 却不在安装清单里，说明它随 DSH 一起分发（如 `dsh-client-ui-schedule`、
      // `dsh-experimental-client-ui-forge`），按内置。
      return /^@deepseek-ai\//i.test(panelModuleOf(panelId)) ? 'builtin' : 'unknown';
    }
    if (item.readOnlyReason === 'preset-managed') return 'preset';
    if (isHostBundle(item)) return 'builtin';
    if (isInternalNode(item)) return 'builtin';
    if (item.official === true) return 'official';
    if (/^@deepseek-ai\//i.test(String(item.moduleName || ''))) return 'official';
    if (item.source && /^link:|^file:|^\.\.?[\\/]|^[a-z]:[\\/]/i.test(item.source)) return 'local';
    if (Array.isArray(item.presets) && item.presets.length > 0) return 'preset';
    return 'thirdparty';
  };

  const originMatches = (
    item: PluginInventoryItem | null | undefined,
    panelId?: string | null,
  ): boolean => originFilter === 'all' || originKeyOf(item, panelId) === originFilter;

  const scopeDetail = (item: PluginInventoryItem | null | undefined): string => {
    const scopes = scopesOf(item);
    if (scopes.indexOf('global') !== -1 && scopes.indexOf('session') !== -1) return t('scopeAll');
    return scopes.indexOf('session') !== -1 ? t('scopeSession') : t('scopeGlobal');
  };

  const presetsDetail = (item: PluginInventoryItem | null | undefined): string => {
    const presets = item && Array.isArray(item.presets) ? item.presets : [];
    if (presets.length === 0) return '—';
    return presets
      .map((preset) => {
        let text = preset.name || preset.id || '';
        if (preset.default === true) text += '（' + t('scopeDefaultPreset') + '）';
        if (preset.enabled === 'conditional') text += '（' + t('scopeConditional') + '）';
        return text;
      })
      .join('、');
  };

  const shortSource = (source: string | null | undefined): string => {
    if (!source) return '';
    if (/^link:|^file:|^\.\.?[\\/]|^[a-z]:[\\/]/i.test(source)) return t('panelLocal');
    if (/^git|^https?:.*\.git$/i.test(source)) return 'Git';
    return source;
  };

  const ORIGIN_LABELS: Record<string, string> = {
    builtin: 'panelBuiltin',
    official: 'panelOfficial',
    local: 'panelLocal',
    preset: 'panelPreset',
    thirdparty: 'panelThirdParty',
    unknown: 'panelUnknown',
  };

  const panelOrigin = (
    item: PluginInventoryItem | null | undefined,
    panelId?: string | null,
  ): string => t(ORIGIN_LABELS[originKeyOf(item, panelId)] || 'panelThirdParty');

  // 声明里的比较符紧贴版本号（`>=0.2.1-rc.1 <0.4.0-0`），展示时统一补空格，
  // 需要时再加 `DSH ` 前缀；判定仍用原始字符串，不动数据。
  const formatRangeText = (range: string, withPrefix: boolean): string => {
    const text = String(range || '')
      .replace(/([<>=^~]+)\s*/gu, '$1 ')
      .replace(/\s+/gu, ' ')
      .trim();
    if (!text) return '';
    return withPrefix ? 'DSH ' + text : text;
  };

  const compatInfo = (
    panelId: string | null | undefined,
    item: PluginInventoryItem | null | undefined,
  ): PluginCompatInfo => {
    // 仅在兼容且声明了范围时，把具体范围补进行内标签的悬停提示；其余分支维持原原因文案。
    const compatTagTitle = (reason: string, range: string, tone: CompatTone): string => {
      if (tone === 'on' && range) {
        // 本插件兼容时原因文案为空，这里补回默认的「已声明兼容范围」，避免提示只剩范围。
        const head = reason || t('compatReasonOk');
        const sep = String(localeId || '').toLowerCase().startsWith('zh') ? '：' : ': ';
        return head + sep + range;
      }
      return reason;
    };
    const own = panelId === PANEL_ID || Boolean(item && item.bundle && SELF_BUNDLES.has(item.bundle));
    if (own) {
      const state = compatibilityState(boot);
      const tone: CompatTone =
        state.satisfied === true ? 'on' : state.satisfied === false ? 'failed' : 'warn';
      const reason = state.satisfied === true ? '' : compatibilityReasonLabel(boot, t);
      const range = formatRangeText(state.range || '', true);
      return {
        text: compatibilityLabel(boot, t),
        reason,
        tone,
        range,
        title: compatTagTitle(reason, range, tone),
      };
    }
    // 清单还没回来：宿主要求尚未读到，这时按「正在读取」显示，不能急着写「未声明」。
    if (inventory == null) {
      return { text: t('compatReading'), reason: t('compatReadingHint'), tone: 'reading', range: '', title: t('compatReadingHint') };
    }
    if (!item) {
      return { text: t('compatUnknown'), reason: t('compatNoItemHint'), tone: 'off', range: '', title: t('compatNoItemHint') };
    }
    if (isHostBundle(item) || isInternalNode(item)) {
      return { text: t('compatOk'), reason: t('compatHostHint'), tone: 'on', range: '', title: t('compatHostHint') };
    }
    const declared = typeof item.engineRange === 'string' ? item.engineRange.trim() : '';
    if (!declared) {
      // 包清单读不到和「确实没声明」是两件事，文案要分开说。
      if (item.engineUnreadable === true) {
        return { text: t('compatUnknown'), reason: t('compatUnreadableHint'), tone: 'off', range: '', title: t('compatUnreadableHint') };
      }
      if (item.readOnlyReason === 'preset-managed') {
        return { text: t('compatUndeclared'), reason: t('compatPresetHint'), tone: 'off', range: '', title: t('compatPresetHint') };
      }
      return { text: t('compatUndeclared'), reason: t('compatUndeclaredHint'), tone: 'off', range: '', title: t('compatUndeclaredHint') };
    }
    const state = judgeCompatibility(detectClientDshVersion(boot), declared);
    // 兼容时只说「已声明兼容范围」，行内标签悬停提示可再补上具体范围；
    // 不兼容时才把宿主版本带出来，说清为什么不行。
    const reason =
      state.reason === 'ok'
        ? t('compatReasonOk')
        : state.reason === 'mismatch'
          ? t('compatReasonMismatch').replace('{version}', state.version)
          : state.reason === 'missing-version'
            ? t('compatReasonNoVersion')
            : t('compatReasonUnparsable');
    const tone: CompatTone = state.satisfied === true ? 'on' : state.satisfied === false ? 'failed' : 'warn';
    const range = formatRangeText(declared, true);
    return {
      text:
        state.satisfied === true ? t('compatOk') : state.satisfied === false ? t('compatBad') : t('compatUnknown'),
      reason,
      tone,
      range,
      title: compatTagTitle(reason, range, tone),
    };
  };

  const panelCompatChip = (panelId: string | null | undefined, item: PluginInventoryItem | null | undefined): unknown => {
    const info = compatInfo(panelId, item);
    // 行内徽标比详情窄，读取中只说「读取中」，详情里用完整句子。
    const text = info.tone === 'reading' ? t('compatReadingShort') : info.text;
    return React.createElement('span', { className: 'ss-tag ' + info.tone, title: info.title }, text);
  };

  const compatDetailNode = (compat: PluginCompatInfo): unknown => {
    const reason = compat.reason ? String(compat.reason).replace(/[。.]$/u, '') : '';
    return React.createElement(
      'span',
      { className: 'ss-compatval ss-compat-' + compat.tone },
      React.createElement(
        'span',
        { className: 'ss-compattext' },
        React.createElement('span', { className: 'ss-compatlabel' }, compat.text),
        reason ? React.createElement('span', { className: 'ss-compatreason' }, '（' + reason + '）') : null,
      ),
    );
  };

  // 更新阶段 → 界面文案。宿主现在会依次报 checking / installing / done，
  // 三段对应「检查版本 → 正在更新 → 更新完成」；removing / restoring 只留给老进度。
  const updatePhaseLabelKey = (step: unknown): string =>
    step === 'installing'
      ? 'panelUpdateRunningTitle'
      : step === 'done'
        ? 'panelUpdateDoneTitle'
        : step === 'failed'
          ? 'panelUpdateFailed'
          : step === 'removing'
            ? 'panelUpdatePhaseRemoving'
            : step === 'restoring'
              ? 'panelUpdatePhaseRestoring'
              : 'panelUpdatePhaseChecking';

  const updateTagKeyOf = (
    panelId: string | null | undefined,
    item: PluginInventoryItem | null | undefined,
  ): string => (item && (item.entryId || item.moduleName)) || panelId || '';


  return { normalizeName, localeId, localizeText, inventoryItems, inventoryByKey, findInventory, panelModuleOf, scopesOf, isSessionOnly, scopeTag, scopeMatches, statusMatches, isInternalNode, originKeyOf, originMatches, scopeDetail, presetsDetail, shortSource, ORIGIN_LABELS, panelOrigin, isHostBundle, compatInfo, panelCompatChip, compatDetailNode, updatePhaseLabelKey, updateTagKeyOf };
}

/** 目录工厂的返回值，供行视图与清单页按需取函数类型。 */
export type PluginCatalog = ReturnType<typeof createPluginCatalog>;
