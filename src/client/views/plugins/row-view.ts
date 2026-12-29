/**
 * createPluginRowViews：从 client.js 的 MainPanel 里整体搬出的工厂，保持原来的闭包语义。
 *
 * 由 script 生成后手工整理过；调用方在每次渲染时传入当前状态，函数体内逻辑与原实现一致。
 *
 * P7-11：行数据统一收 `PluginInventoryItem`（`types/plugin.ts`），更新结果统一收
 * `PluginUpdateItem` / `PluginUpdateResult`，不再各自解释 `any`。
 */

import { React } from '../../core/react.js';
import { showActionNote } from '../../ui/action-notes.js';
import type { ActionNoteTone } from '../../ui/action-notes.js';
import { writeLastUpdateCheck, writeUpdateCache } from '../../state/prefs.js';
import { AlertIcon, CheckCircleIcon, CopyIcon, MenuCheckIcon, SpinnerIcon, TrashIcon } from '../../ui/icons.js';
import { Tip } from '../../ui/tip.js';
import { VersionRange, maxVersionLength } from '../../ui/version-range.js';
import { isOwnEntryId } from '../../../shared/constants.js';
import type {
  PluginInventory,
  PluginInventoryItem,
  PluginUpdateItem,
  PluginUpdatePlanView,
  PluginUpdateResult,
} from '../../../types/plugin.js';
import type { PluginCatalog, PluginMembershipSet, PluginPanelRow, PluginTranslate } from './catalog.js';
import type { ToastTone } from '../../ui/primitives.js';

/** 行详情里的翻译条目。 */
export interface PluginTranslationEntry {
  status: 'loading' | 'done' | 'error';
  text: string;
  showOriginal: boolean;
}

/** 更新阶段：`step` 来自宿主进度，`startedAt` 用于计算已跑秒数。 */
export interface PluginUpdatePhase {
  requestId: string;
  step: string;
  startedAt: number;
  updatedAt?: number;
  /** 这次更新对应的行 key（entryId 或模块名）：更新完成后 updatingKey 已清，
   *  靠它把「更新完成」留在原来那一行，而不是让标签立刻消失。 */
  key?: string;
}

/** 进入「只看可更新」之前的筛选现场，退出时原样恢复。 */
export interface PluginUpdatesSnapshot {
  panelQuery: string;
  scopeFilter: string;
  statusFilter: string;
  originFilter: string;
  othersOpen: boolean;
}

/** 确认框里的一行版本清单：插件名 + 右侧版本变化（文本或版本区间节点）。 */
export interface PluginDialogItem {
  key?: string | number;
  title?: string;
  meta?: unknown;
}

/** 全部更新的一个目标包；展示名由清单层匹配后传入。 */
export interface PluginUpdateAllTarget {
  moduleName: string;
  entryId?: string | null;
  name: string;
  current?: string | null;
  latest?: string | null;
}

/** 确认框请求（`setConfirm` 的入参）。 */
export interface PluginConfirmRequest {
  title: unknown;
  body: unknown;
  confirmLabel?: unknown;
  cancelLabel?: unknown;
  icon?: unknown;
  iconDanger?: boolean;
  danger?: boolean;
  focusConfirm?: boolean;
  closable?: boolean;
  itemsDivider?: boolean;
  items?: PluginDialogItem[];
  onConfirm: () => void;
  onCancel?: () => void;
}

/** 结果对话框（`setOutcome` 的入参）。 */
export interface PluginOutcome {
  title: unknown;
  body?: unknown;
  details?: unknown[];
  icon?: unknown;
  iconDanger?: boolean;
  busy?: boolean;
  live?: boolean;
  busyLabel?: unknown;
  confirmLabel?: unknown;
  cancelLabel?: unknown;
  focusConfirm?: boolean;
  onCancel?: () => void;
  onConfirm?: () => void;
}

/** 顶部轻提示：与 `ToastState` 同构，外加一个色调。 */
export interface PluginToast {
  text: unknown;
  tone?: ToastTone | null;
}

/** 行内按钮事件只用到「阻止冒泡」与「拿按钮自身当锚点」两件事。 */
export interface PluginClickEventLike {
  stopPropagation?: () => void;
  currentTarget?: Element | null;
}

/** 高度过渡结束事件。 */
interface PluginTransitionEventLike {
  target?: unknown;
  currentTarget?: { style?: { height?: string } } | null;
  propertyName?: string;
}

/** 行视图用到的 bridge 面（宿主动作 + 复制 + 打开面板）。 */
export interface PluginRowViewBridge {
  /**
   * 宿主动作的返回体随 `method` 变化（检查更新、更新计划、更新结果各不同），
   * 这里保留显式 `any`：逐动作收窄放到 panel 层统一做，本笔只消灭隐式 any。
   */
  api(method: string, payload?: unknown): Promise<any>;
  copyText(text: string): Promise<unknown>;
  openPanel(id: string): void;
}

/** 行视图工厂入参：文案、清单、筛选值与各类 setter 全由外壳注入。 */
export interface PluginRowViewDeps {
  BanIcon: unknown;
  DETAIL_ANIM_MS: number;
  SELF_BUNDLES: PluginMembershipSet;
  bridge: PluginRowViewBridge;
  busy: boolean;
  clearDetailTimer: (id: string) => void;
  closingDetails: Set<string>;
  compatDetailNode: PluginCatalog['compatDetailNode'];
  compatInfo: PluginCatalog['compatInfo'];
  copiedId: string | null;
  detailNodeRefs: { current: Map<string, HTMLElement> };
  detailTimersRef: { current: Map<string, ReturnType<typeof setTimeout>> };
  expandedPanels: Set<string>;
  finishDetailClose: (id: string) => void;
  isSessionOnly: PluginCatalog['isSessionOnly'];
  localizeText: PluginCatalog['localizeText'];
  originFilter: string;
  othersOpen: boolean;
  panelOrigin: PluginCatalog['panelOrigin'];
  panelPhaseNode: (item: PluginInventoryItem | null | undefined) => unknown;
  panelQuery: string;
  panelReadOnlyText: (item: PluginInventoryItem | null | undefined) => string;
  pendingEffect: { key: string; at: number } | null;
  pendingEffectTimerRef: { current: ReturnType<typeof setTimeout> | null };
  pluginHasSidebarPanel: (item: PluginInventoryItem) => boolean;
  pluginUpdates: PluginUpdateResult | null;
  presetsDetail: PluginCatalog['presetsDetail'];
  runNote: (work: () => Promise<string | void>) => void;
  scopeDetail: PluginCatalog['scopeDetail'];
  scopeFilter: string;
  scopeTag: PluginCatalog['scopeTag'];
  setClosingDetails: (value: Set<string> | ((previous: Set<string>) => Set<string>)) => void;
  setConfirm: (value: PluginConfirmRequest | null) => void;
  setCopiedId: (value: string | null | ((current: string | null) => string | null)) => void;
  setExpandedPanels: (value: Set<string> | ((previous: Set<string>) => Set<string>)) => void;
  setInventory: (value: PluginInventory | null) => void;
  setOriginFilter: (value: string) => void;
  setOthersOpen: (value: boolean | ((open: boolean) => boolean)) => void;
  setOutcome: (value: PluginOutcome | null) => void;
  setPanelQuery: (value: string) => void;
  setPendingEffect: (value: { key: string; at: number } | null) => void;
  setPluginUpdates: (value: PluginUpdateResult | null) => void;
  setScopeFilter: (value: string) => void;
  setStatusFilter: (value: string | ((current: string) => string)) => void;
  setToast: (value: PluginToast) => void;
  setTranslations: (
    updater: (previous: Record<string, PluginTranslationEntry>) => Record<string, PluginTranslationEntry>,
  ) => void;
  setUpdateElapsed: (value: number) => void;
  setUpdatePhase: (value: PluginUpdatePhase | null) => void;
  setUpdateRegistry: (value: string) => void;
  setUpdatesBannerClosed: (value: boolean) => void;
  setUpdatesBusy: (value: boolean) => void;
  setUpdatesError: (value: string) => void;
  setUpdatesOnly: (value: boolean) => void;
  setUpdatingKey: (value: string) => void;
  shortSource: PluginCatalog['shortSource'];
  statusFilter: string;
  t: PluginTranslate;
  tab: string;
  translations: Record<string, PluginTranslationEntry>;
  updatesBusy: boolean;
  updatesOnly: boolean;
  updatesOnlySnapshotRef: { current: PluginUpdatesSnapshot | null };
  updatingKey: string | null;
}

/** 造插件行视图：行内标签与详情块、复制与描述翻译、启用与卸载的判定，以及检查更新和执行更新的流程。 */
export function createPluginRowViews(deps: PluginRowViewDeps) {
  const {
    BanIcon,
    DETAIL_ANIM_MS,
    SELF_BUNDLES,
    bridge,
    busy,
    clearDetailTimer,
    closingDetails,
    compatDetailNode,
    compatInfo,
    copiedId,
    detailNodeRefs,
    detailTimersRef,
    expandedPanels,
    finishDetailClose,
    isSessionOnly,
    localizeText,
    originFilter,
    othersOpen,
    panelOrigin,
    panelPhaseNode,
    panelQuery,
    panelReadOnlyText,
    pendingEffect,
    pendingEffectTimerRef,
    pluginHasSidebarPanel,
    pluginUpdates,
    presetsDetail,
    runNote,
    scopeDetail,
    scopeFilter,
    scopeTag,
    setClosingDetails,
    setConfirm,
    setCopiedId,
    setExpandedPanels,
    setInventory,
    setOriginFilter,
    setOthersOpen,
    setOutcome,
    setPanelQuery,
    setPendingEffect,
    setPluginUpdates,
    setScopeFilter,
    setStatusFilter,
    setToast,
    setTranslations,
    setUpdateElapsed,
    setUpdatePhase,
    setUpdateRegistry,
    setUpdatesBannerClosed,
    setUpdatesBusy,
    setUpdatesError,
    setUpdatesOnly,
    setUpdatingKey,
    shortSource,
    statusFilter,
    t,
    tab,
    translations,
    updatesBusy,
    updatesOnly,
    updatesOnlySnapshotRef,
    updatingKey,
  } = deps;

  // 插件行也用顶部轻提示：与通知页同一实现，避免把通知页的小工具提到公共层。
  const notifyNote = (target: Element | null | undefined, text: string, tone?: ActionNoteTone | null) => {
    showActionNote(target || null, text, tone);
  };
  const expandDetail = (id: string) => {
    clearDetailTimer(id);
    setClosingDetails((previous) => {
      if (!previous.has(id)) return previous;
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
    setExpandedPanels((previous) => {
      if (previous.has(id)) return previous;
      return new Set(previous).add(id);
    });
    const node = detailNodeRefs.current.get(id);
    if (node && node.style && node.style.height) {
      node.style.height = '0px';
      void node.offsetHeight;
      node.style.height = `${node.scrollHeight}px`;
      detailTimersRef.current.set(id, setTimeout(() => {
        detailTimersRef.current.delete(id);
        if (node.style) node.style.height = '';
      }, DETAIL_ANIM_MS + 400));
    }
  };
  const collapseDetail = (id: string) => {
    clearDetailTimer(id);
    const node = detailNodeRefs.current.get(id);
    if (node && node.style && typeof node.getBoundingClientRect === 'function') {
      // 先把渲染高度钉住：从 `auto` 出发的过渡不会产生动画，所以实测像素高度
      // 是 CSS 高度过渡唯一可靠的起点。要在更新状态之前测量，避免在 `open`
      // class 变化的瞬间取值。
      node.style.height = `${node.getBoundingClientRect().height}px`;
      void node.offsetHeight;
      node.style.height = '0px';
    }
    setClosingDetails((previous) => {
      if (previous.has(id)) return previous;
      return new Set(previous).add(id);
    });
    const timer = setTimeout(() => finishDetailClose(id), node ? DETAIL_ANIM_MS + 900 : DETAIL_ANIM_MS);
    detailTimersRef.current.set(id, timer);
  };
  const togglePanelDetails = (id: string) => {
    if (closingDetails.has(id)) {
      expandDetail(id);
      return;
    }
    if (expandedPanels.has(id)) collapseDetail(id);
    else expandDetail(id);
  };
  const renderDetailBlock = (id: string, factory: () => unknown): unknown => {
    const open = expandedPanels.has(id);
    const closing = closingDetails.has(id);
    if (!open && !closing) return null;
    return React.createElement(
      'div',
      {
        // 收起过程中保留 `open` class：换成 `closing` 会在行内高度刚开始变化的
        // 同一帧撤掉已完成的展开动画，导致 Chromium 重绘下方行。
        className: 'ss-detail-anim open',
        ref: (node: HTMLElement | null) => {
          if (node) detailNodeRefs.current.set(id, node);
          else detailNodeRefs.current.delete(id);
        },
        onTransitionEnd: (event: PluginTransitionEventLike | null) => {
          if (!event || event.target !== event.currentTarget) return;
          if (event.propertyName !== 'height') return;
          if (closing) {
            finishDetailClose(id);
          } else if (event.currentTarget && event.currentTarget.style) {
            event.currentTarget.style.height = '';
          }
        },
      },
      safeDetails(factory),
    );
  };

  const safeDetails = (factory: () => unknown): unknown => {
    try {
      return factory();
    } catch (error) {
      return React.createElement('div', { className: 'ss-detail' }, t('panelDetailsFailed'));
    }
  };

  const CJK_TEXT = /[\u3400-\u9fff\u3000-\u303f]/;

  const descriptionKeyOf = (item: PluginInventoryItem | null | undefined, fallback?: string | null): string =>
    `desc:${(item && (item.key || item.moduleName || item.entryId)) || fallback || ''}`;

  const translateDescription = async (key: string, text: string): Promise<void> => {
    setTranslations((previous) => ({
      ...previous,
      [key]: { status: 'loading', text: (previous[key] && previous[key].text) || '', showOriginal: false },
    }));
    try {
      const value = await bridge.api('translateText', { text });
      const translated = value && typeof value.text === 'string' ? value.text : '';
      setTranslations((previous) => ({
        ...previous,
        [key]: { status: translated ? 'done' : 'error', text: translated, showOriginal: false },
      }));
    } catch (error) {
      setTranslations((previous) => ({ ...previous, [key]: { status: 'error', text: '', showOriginal: false } }));
      const message = String((error && (error as { message?: unknown }).message) || '');
      setToast({ text: /Unknown method|NOT_FOUND/i.test(message) ? t('translateRestart') : message || t('translateFailed'), tone: 'error' });
    }
  };

  const descriptionNode = (item: PluginInventoryItem | null | undefined, fallbackKey?: string | null): unknown => {
    const raw = localizeText(item && item.description);
    if (!raw) return React.createElement('div', { className: 'ss-detaildesc' }, t('panelNoDescription'));
    const english = !CJK_TEXT.test(raw);
    if (!english) return React.createElement('div', { className: 'ss-detaildesc' }, raw);
    const key = descriptionKeyOf(item, fallbackKey);
    const entry = translations[key];
    const translated = entry && entry.status === 'done' && entry.text ? entry.text : '';
    const loading = Boolean(entry && entry.status === 'loading');
    const failed = Boolean(entry && entry.status === 'error');
    const showOriginal = Boolean(entry && entry.showOriginal);
    const display = translated && !showOriginal ? translated : raw;
    const label = loading
      ? t('translating')
      : translated
        ? showOriginal
          ? t('showTranslatedDesc')
          : t('showOriginalDesc')
        : failed
          ? t('retryTranslate')
          : t('translateToZh');
    return React.createElement(
      'div',
      { className: 'ss-detaildescrow' },
      React.createElement('div', { className: 'ss-detaildesc' }, display),
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'ss-btn tiny quiet',
          disabled: loading,
          onClick: () => {
            if (translated) {
              setTranslations((previous) => {
                const entry = previous[key];
                if (!entry) return previous;
                return { ...previous, [key]: { ...entry, showOriginal: !showOriginal } };
              });
            } else {
              void translateDescription(key, raw);
            }
          },
        },
        label,
      ),
    );
  };

  const copiedTimer: { current: ReturnType<typeof setTimeout> | null } = React.useRef(null);

  const copyIdNode = (value: unknown): unknown => {
    const id = value === undefined || value === null || value === '' ? '—' : String(value);
    const parts = [React.createElement('span', { key: 'text', className: 'ss-idtext' }, id)];
    if (id !== '—') {
      const copied = copiedId === id;
      parts.push(
        React.createElement(
          Tip,
          { key: 'copy', text: t('panelCopyId') },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-copyid',
              'aria-label': t('panelCopyId'),
              onClick: async (event: PluginClickEventLike | null) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
                await bridge.copyText(id);
                setToast({ text: t('panelCopied') });
                setCopiedId(id);
                if (copiedTimer.current) clearTimeout(copiedTimer.current);
                copiedTimer.current = setTimeout(() => {
                  setCopiedId((current) => (current === id ? null : current));
                }, 1200);
              },
            },
            copied
              ? React.createElement(MenuCheckIcon, { size: 12 })
              : React.createElement(CopyIcon, { size: 13 }),
          ),
        ),
      );
    }
    return React.createElement('span', { className: 'ss-idline' }, parts);
  };

  const updateMap: Map<string, PluginUpdateItem> = React.useMemo(() => {
    const map = new Map<string, PluginUpdateItem>();
    for (const row of (pluginUpdates && pluginUpdates.items) || []) {
      if (row && row.entryId) map.set(row.entryId, row);
    }
    return map;
  }, [pluginUpdates]);

  const updateRowOf = (item: PluginInventoryItem | null | undefined): PluginUpdateItem | null =>
    (item && item.entryId ? updateMap.get(item.entryId) : null) || null;
  const effectTagOf = (item: PluginInventoryItem | null | undefined): unknown =>
    item &&
    pendingEffect &&
    (pendingEffect.key === item.entryId || pendingEffect.key === item.moduleName)
      ? React.createElement('span', { className: 'ss-effecttag' }, t('panelUpdateWait'))
      : null;

  const exitUpdatesOnly = (restore?: boolean): void => {
    setUpdatesOnly(false);
    const snapshot = updatesOnlySnapshotRef.current;
    updatesOnlySnapshotRef.current = null;
    if (!restore || !snapshot) return;
    setPanelQuery(snapshot.panelQuery);
    setScopeFilter(snapshot.scopeFilter);
    setStatusFilter(snapshot.statusFilter);
    setOriginFilter(snapshot.originFilter);
    setOthersOpen(snapshot.othersOpen);
  };

  // Entering 插件管理 always starts from the full list: keep the tags and the
  // "发现 N 个…" banner, but drop any "只看可更新" filter left from a previous
  // manual check.
  React.useEffect(() => {
    if (tab === 'panels' && updatesOnly) exitUpdatesOnly(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const runUpdateCheck = (event?: PluginClickEventLike | null): void => {
    if (updatesBusy) return;
    setUpdatesBusy(true);
    setUpdatesError('');
    void bridge
      .api('checkPluginUpdates', { refresh: true })
      .then((result) => {
        writeLastUpdateCheck(Date.now());
        writeUpdateCache(result || null);
        setPluginUpdates(result || null);
        setUpdatesBannerClosed(false);
        const rows = ((result && result.items) || []) as PluginUpdateItem[];
        const count = rows.filter((row) => row && row.updateAvailable).length;
        // 查询失败不能算「已是最新」：单独计数，结论里必须交代清楚。
        const missing = rows.filter((row) => row && row.state === 'unavailable').length;
        const target = (event && event.currentTarget) || null;
        if (count > 0) {
          if (!updatesOnly) {
            updatesOnlySnapshotRef.current = {
              panelQuery,
              scopeFilter,
              statusFilter,
              originFilter,
              othersOpen,
            };
          }
          setUpdatesOnly(true);
        } else {
          exitUpdatesOnly(true);
        }
        if (count > 0 && missing > 0) {
          notifyNote(
            target,
            t('panelUpdatesPartial').replace('{n}', String(count)).replace('{m}', String(missing)),
            'error',
          );
        } else if (count > 0) {
          notifyNote(
            target,
            count === 1
              ? t('panelUpdatesToastFoundOne')
              : t('panelUpdatesToastFound').replace('{n}', String(count)),
          );
        } else if (missing > 0) {
          notifyNote(target, t('panelUpdatesAllMissing').replace('{m}', String(missing)), 'error');
        } else {
          notifyNote(target, t('panelUpdatesUpToDate'));
        }
      })
      .catch((error) => {
        setUpdatesError(error && error.message ? String(error.message) : String(error));
        notifyNote((event && event.currentTarget) || null, t('panelUpdatesFailed'), 'error');
      })
      .finally(() => setUpdatesBusy(false));
  };

  // 单项重查：只打一个包，结果按 moduleName 合并回现有结果，不动其他行。
  const retryingRef: { current: string } = React.useRef('');
  const runSingleUpdateCheck = (moduleName: string | null | undefined, event?: PluginClickEventLike | null): void => {
    const name = typeof moduleName === 'string' ? moduleName.trim() : '';
    if (!name || retryingRef.current) return;
    retryingRef.current = name;
    const target = (event && event.currentTarget) || null;
    void bridge
      .api('checkPluginUpdates', { only: [name] })
      .then((result) => {
        const rows = (((result && result.items) || []) as PluginUpdateItem[]).filter(Boolean);
        if (rows.length === 0) return;
        const fresh = new Map<string, PluginUpdateItem>();
        for (const row of rows) if (row && row.moduleName) fresh.set(row.moduleName, row);
        const base = (pluginUpdates || { items: [] }) as PluginUpdateResult;
        const merged = ((base.items || []) as PluginUpdateItem[]).map((row) =>
          row && fresh.has(row.moduleName) ? { ...row, ...fresh.get(row.moduleName) } : row,
        );
        const next: PluginUpdateResult = { ...base, checkedAt: Date.now(), items: merged };
        writeUpdateCache(next);
        setPluginUpdates(next);
        const stillMissing = rows.some((row) => row && row.state === 'unavailable');
        notifyNote(target, stillMissing ? t('panelUpdateStillMissing') : t('panelUpdateRetried'), stillMissing ? 'error' : null);
      })
      .catch((error) => {
        notifyNote(target, (error && error.message) || t('panelUpdatesFailed'), 'error');
      })
      .finally(() => {
        retryingRef.current = '';
      });
  };

  const planUpdatePlugin = (
    item: PluginInventoryItem | null | undefined,
    event?: PluginClickEventLike | null,
  ): void => {
    if (!item || !item.moduleName || updatingKey) return;
    const key = item.entryId || item.moduleName;
    setUpdatingKey(key);
    // 查版本要打一趟 registry，官方源常要十几秒。先让行内标签明确显示「检查版本」，
    // 比含糊的「更新中…」更能说明正在干什么；确认框弹出时撤掉，换成正式更新进度。
    setUpdatePhase({
      requestId: 'plan-' + Date.now().toString(36),
      key,
      step: 'checking',
      startedAt: Date.now(),
      updatedAt: Date.now(),
    });
    void bridge
      .api('planPluginUpdate', { name: item.moduleName })
      .then((plan) => {
        setUpdatingKey('');
        setUpdatePhase(null);
        const zhName =
          localizeText(item.titleZh) ||
          (item.title && typeof item.title === 'object' && typeof item.title.zh === 'string' ? item.title.zh : '');
        const enName =
          (item.title && typeof item.title === 'object' && typeof item.title.en === 'string' && item.title.en) ||
          item.shortName ||
          localizeText(item.title) ||
          item.moduleName;
        const base = zhName || enName || item.moduleName || '';
        const displayName = base && item.moduleName && !base.includes(item.moduleName) ? base + ' (' + item.moduleName + ')' : base;
        setConfirm({
          title: t('panelUpdateTitle'),
          body: t('panelUpdateBody')
            .replace('{name}', displayName)
            .replace('{from}', plan.from ? 'v' + plan.from : '—')
            .replace('{to}', 'v' + plan.to),
          confirmLabel: t('panelUpdateConfirm'),
          onConfirm: () => {
            setConfirm(null);
            runUpdatePlugin(item, plan);
          },
        });
      })
      .catch((error) => {
        setUpdatingKey('');
        setUpdatePhase(null);
        notifyNote((event && event.currentTarget) || null, (error && error.message) || t('panelUpdateFailed'), 'error');
      });
  };

  const runUpdatePlugin = (item: PluginInventoryItem, plan: PluginUpdatePlanView): void => {
    const key = item.entryId || item.moduleName || '';
    const requestId = 'u-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const startedAt = Date.now();
    // 「更新完成」要留在行内，靠它判断收尾时能不能立刻清掉进度。
    let doneTimer: ReturnType<typeof setTimeout> | null = null;
    setUpdatingKey(key);
    setUpdateElapsed(0);
    setUpdatePhase({ requestId, key, step: 'checking', startedAt, updatedAt: startedAt });
    // 只在等久了才提示「当前走哪个源、换成镜像会快些」，所以先问宿主一次实际使用的源。
    setUpdateRegistry('');
    void bridge
      .api('pluginRegistry')
      .then((info) => {
        if (!info) return;
        const resolved = typeof info.resolved === 'string' ? info.resolved : '';
        const configured = typeof info.registry === 'string' ? info.registry : '';
        setUpdateRegistry(resolved || configured);
      })
      .catch(() => {});
    setOutcome({
      icon: SpinnerIcon,
      title: t('panelUpdateRunningTitle'),
      body: t('panelUpdateRunningBody')
        .replace('{name}', pluginDisplayName(item))
        .replace('{from}', plan && plan.from ? 'v' + plan.from : '—')
        .replace('{to}', 'v' + String((plan && plan.to) || '')),
      busy: true,
      live: true,
      busyLabel: t('panelUpdateBackground'),
      // 关掉对话框只是停止观察，更新本身在宿主上继续跑。
      onCancel: () => {
        setOutcome(null);
        notifyNote(null, t('panelUpdateBackgroundToast'), 'success');
      },
      onConfirm: () => {},
    });
    const timer = setInterval(() => {
      setUpdateElapsed(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
      void bridge
        .api('updateProgress', { requestId })
        .then((progress) => {
          if (progress && typeof progress.step === 'string') setUpdatePhase({ ...progress, key });
        })
        .catch(() => {});
    }, 500);
    void bridge
      // 带上弹窗里已经算好的目标版本，宿主据此只做本地校验，不再重复查一遍 registry。
      .api('updatePlugin', { name: item.moduleName, requestId, to: plan && plan.to })
      .then((result) => {
        if (!result || result.ok !== true) {
          throw new Error((result && result.error && result.error.message) || t('panelUpdateFailed'));
        }
        const nextUpdates = pluginUpdates && Array.isArray(pluginUpdates.items)
          ? { ...pluginUpdates, items: pluginUpdates.items.filter((row) => !row || row.entryId !== item.entryId) }
          : pluginUpdates;
        setPluginUpdates(nextUpdates);
        writeUpdateCache(nextUpdates);
        const remaining = ((nextUpdates && nextUpdates.items) || []).filter(
          (row) =>
            row &&
            row.updateAvailable &&
            row.entryId !== item.entryId &&
            row.moduleName !== item.moduleName,
        ).length;
        if (remaining === 0 && updatesOnly) exitUpdatesOnly(true);
        const installed = result.installed || plan.to;
        const doneBody = pluginHasSidebarPanel(item) ? t('panelUpdateDoneBody') : t('panelUpdateDoneBodyGeneric');
        setOutcome({
          title: t('panelUpdateDoneTitle'),
          icon: CheckCircleIcon,
          body: doneBody
            .replace('{name}', pluginDisplayName(item))
            .replace('{to}', String(installed)),
          confirmLabel: t('panelUpdateOk'),
          cancelLabel: t('reloadPage'),
          focusConfirm: true,
          onCancel: () => {
            setOutcome(null);
            if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
              window.location.reload();
            }
          },
          onConfirm: () => setOutcome(null),
        });
        void bridge
          .api('pluginInventory', { refresh: true })
          .then((next) => {
            if (next) setInventory(next);
          })
          .catch(() => {});
        if (pendingEffectTimerRef.current) clearTimeout(pendingEffectTimerRef.current);
        setPendingEffect({ key, at: Date.now() });
        pendingEffectTimerRef.current = setTimeout(() => {
          setPendingEffect(null);
          pendingEffectTimerRef.current = null;
        }, 8000);
        // 行内标签先停在「更新完成」上，1.8 秒后再撤，跟弹窗里的完成提示对上。
        setUpdatePhase({ requestId, key, step: 'done', startedAt, updatedAt: Date.now() });
        doneTimer = setTimeout(() => {
          setUpdatePhase(null);
          doneTimer = null;
        }, 1800);
        return undefined;
      })
      .catch((error) => {
        const message = (error && error.message) || t('panelUpdateFailed');
        setOutcome({
          title: t('panelUpdateFailed'),
          icon: AlertIcon,
          iconDanger: true,
          body: t('panelUpdateFailedBody').replace('{message}', message),
          confirmLabel: t('panelUpdateRetry'),
          cancelLabel: t('close'),
          onCancel: () => setOutcome(null),
          onConfirm: () => {
            setOutcome(null);
            planUpdatePlugin(item);
          },
        });
      })
      .finally(() => {
        clearInterval(timer);
        // 成功时进度交给「更新完成」的定时器收尾，这里不要提前抹掉。
        if (doneTimer === null) setUpdatePhase(null);
        setUpdateElapsed(0);
        setUpdateRegistry('');
        setUpdatingKey('');
      });
  };

  /** 顶层 npm 包名：`@scope/pkg/entry`、`pkg/entry` 都归到包本身，一个包的多个入口只更一次。 */
  const packageBaseName = (moduleName: string): string => {
    const parts = moduleName.split('/');
    if (moduleName.startsWith('@')) return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : moduleName;
    return parts[0] || moduleName;
  };

  /** 批量更新期间占用的更新锁，和单个包的 entryId / moduleName 区分开。 */
  const UPDATE_ALL_KEY = '__update_all__';

  /** 串行更新一批插件：一个装完再装下一个，单个失败不中断，结束统一汇总并可重试失败项。 */
  const runUpdateAllBatch = async (list: PluginUpdateAllTarget[]): Promise<void> => {
    if (list.length === 0) return;
    // 连续更新多个包时，异步闭包里的 pluginUpdates 不会随刷新更新，用本地快照累积剔除。
    let currentUpdates: PluginUpdateResult | null = pluginUpdates;
    const dropUpdatedPackage = (pkg: string, entryId?: string | null): void => {
      if (!currentUpdates || !Array.isArray(currentUpdates.items)) return;
      const items = currentUpdates.items.filter(
        (row) =>
          row &&
          packageBaseName(row.moduleName || '') !== pkg &&
          (entryId ? row.entryId !== entryId : true),
      );
      currentUpdates = { ...currentUpdates, items };
      setPluginUpdates(currentUpdates);
      writeUpdateCache(currentUpdates);
    };
    setUpdatingKey(UPDATE_ALL_KEY);
    setUpdateRegistry('');
    void bridge
      .api('pluginRegistry')
      .then((info) => {
        if (!info) return;
        const resolved = typeof info.resolved === 'string' ? info.resolved : '';
        const configured = typeof info.registry === 'string' ? info.registry : '';
        setUpdateRegistry(resolved || configured);
      })
      .catch(() => {});

    const succeeded: PluginUpdateAllTarget[] = [];
    const failed: Array<{ target: PluginUpdateAllTarget; message: string }> = [];
    // 点「后台继续」后不再逐个抢弹窗，安装队列仍在跑，全部结束时再给汇总。
    let observe = true;
    // 当前正在安装的包 requestId：晚到的进度响应据此丢弃，避免收尾清空后又被写回。
    let activeRequestId = '';
    // 收尾兜底清除进度：覆盖本地进度轮询的晚到响应窗口，对齐单项更新的兜底定时器。
    let phaseCleanupTimer: ReturnType<typeof setTimeout> | null = null;
    if (phaseCleanupTimer) {
      clearTimeout(phaseCleanupTimer);
      phaseCleanupTimer = null;
    }

    for (let index = 0; index < list.length; index += 1) {
      const target = list[index];
      if (!target) continue;
      const pkg = packageBaseName(target.moduleName);
      // 进度认领口径与单个更新一致：按 entryId 或模块名对齐清单行，避免入口 id 带前缀时认领不到。
      const rowKey = target.entryId || target.moduleName;
      const requestId = 'all-' + Date.now().toString(36) + '-' + index;
      activeRequestId = requestId;
      const startedAt = Date.now();
      setUpdateElapsed(0);
      setUpdatePhase({ requestId, key: rowKey, step: 'checking', startedAt, updatedAt: startedAt });
      if (observe) {
        setOutcome({
          title: t('panelUpdateAllRunningTitle'),
          body: t('panelUpdateAllRunningBody')
            .replace('{index}', String(index + 1))
            .replace('{total}', String(list.length))
            .replace('{name}', target.name),
          busy: true,
          live: true,
          busyLabel: t('panelUpdateBackground'),
          onCancel: () => {
            observe = false;
            setOutcome(null);
            notifyNote(null, t('panelUpdateAllBackgroundToast'), 'success');
          },
          onConfirm: () => {},
        });
      }

      const timer = setInterval(() => {
        setUpdateElapsed(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
        void bridge
          .api('updateProgress', { requestId })
          .then((progress) => {
            // 已切到下一个包或整批结束（activeRequestId 已清空）时，晚到响应直接丢弃。
            if (activeRequestId !== requestId) return;
            if (progress && typeof progress.step === 'string') {
              setUpdatePhase({ requestId, key: rowKey, step: progress.step, startedAt, updatedAt: Date.now() });
            }
          })
          .catch(() => {});
      }, 500);

      try {
        // 与单个更新一致：先让宿主算出兼容目标版本，再带版本安装，兼容性与来源校验都由宿主把关。
        const plan = await bridge.api('planPluginUpdate', { name: target.moduleName });
        const result = await bridge.api('updatePlugin', {
          name: (plan && plan.name) || target.moduleName,
          to: (plan && plan.to) || target.latest || undefined,
          requestId,
        });
        if (!result || result.ok !== true) {
          throw new Error((result && result.error && result.error.message) || t('panelUpdateFailed'));
        }
        succeeded.push(target);
        dropUpdatedPackage(pkg, target.entryId);
      } catch (error) {
        const message = error instanceof Error ? error.message : t('panelUpdateFailed');
        failed.push({ target, message });
      } finally {
        clearInterval(timer);
      }
    }

    activeRequestId = '';
    setUpdatingKey('');
    setUpdatePhase(null);
    setUpdateElapsed(0);
    setUpdateRegistry('');
    // 兜底再清一次：晚到的进度响应在窗口期内回来时，代际已不符会被守卫丢弃；
    // 这里延迟清零，确保「更新完成」徽标不会残留在行内。
    if (phaseCleanupTimer) clearTimeout(phaseCleanupTimer);
    phaseCleanupTimer = setTimeout(() => {
      if (activeRequestId === '') setUpdatePhase(null);
      phaseCleanupTimer = null;
    }, 500);
    void bridge
      .api('pluginInventory', { refresh: true })
      .then((next) => {
        if (next) setInventory(next);
      })
      .catch(() => {});

    if (failed.length === 0) {
      if (updatesOnly) exitUpdatesOnly(true);
      setOutcome({
        title: t('panelUpdateAllDoneTitle'),
        icon: CheckCircleIcon,
        body: t('panelUpdateAllDoneBody').replace('{n}', String(succeeded.length)),
        confirmLabel: t('panelUpdateAllOk'),
        cancelLabel: t('reloadPage'),
        focusConfirm: true,
        onConfirm: () => setOutcome(null),
        onCancel: () => {
          setOutcome(null);
          if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
            window.location.reload();
          }
        },
      });
      return;
    }

    setOutcome({
      title: succeeded.length > 0 ? t('panelUpdateAllPartialTitle') : t('panelUpdateAllFailedTitle'),
      icon: AlertIcon,
      iconDanger: true,
      body:
        succeeded.length > 0
          ? t('panelUpdateAllPartialBody')
              .replace('{ok}', String(succeeded.length))
              .replace('{failed}', String(failed.length))
          : t('panelUpdateAllFailedBody').replace('{failed}', String(failed.length)),
      details: failed.map((row) => `${row.target.name}：${row.message}`),
      confirmLabel: t('panelUpdateAllRetry'),
      cancelLabel: t('close'),
      onConfirm: () => {
        setOutcome(null);
        void runUpdateAllBatch(failed.map((row) => row.target));
      },
      onCancel: () => setOutcome(null),
    });
  };

  /** 横幅「全部更新」入口：按包去重，先弹汇总清单确认，再串行安装。 */
  const updateAllPlugins = (targets?: PluginUpdateAllTarget[]): void => {
    if (updatingKey) return;
    const source: PluginUpdateAllTarget[] =
      Array.isArray(targets) && targets.length > 0
        ? targets
        : ((pluginUpdates && pluginUpdates.items) || [])
            .filter((row): row is PluginUpdateItem => Boolean(row && row.updateAvailable && row.moduleName))
            .map((row) => ({
              moduleName: row.moduleName,
              entryId: row.entryId,
              name: row.moduleName,
              current: row.current,
              latest: row.latest,
            }));
    const seen = new Set<string>();
    const list = source.filter((target) => {
      const pkg = packageBaseName(target.moduleName);
      if (!pkg || seen.has(pkg)) return false;
      seen.add(pkg);
      return true;
    });
    if (list.length === 0) return;
    // 新旧版本列按本次最长项固定宽度，让确认清单里所有箭头纵向对齐。
    const fromWidthCh = maxVersionLength(list.map((target) => target.current));
    const toWidthCh = maxVersionLength(list.map((target) => target.latest));
    setConfirm({
      title: t('panelUpdateAllConfirmTitle'),
      body: t('panelUpdateAllConfirmBody').replace('{n}', String(list.length)),
      confirmLabel: t('panelUpdateAllConfirmAction'),
      closable: true,
      itemsDivider: false,
      items: list.map((target) => ({
        key: target.entryId || target.moduleName,
        title: target.name,
        meta:
          target.current || target.latest
            ? React.createElement(VersionRange, {
                current: target.current,
                latest: target.latest,
                fromWidthCh,
                toWidthCh,
              })
            : '',
      })),
      onConfirm: () => {
        setConfirm(null);
        void runUpdateAllBatch(list);
      },
    });
  };

  const panelDetails = (panel: PluginPanelRow, item: PluginInventoryItem | null | undefined): unknown => {
    const compat = compatInfo(panel.id, item);
    const compatDetail = compatDetailNode(compat);
    const rows: Array<[string, unknown]> = [
      // 查不到清单行时不拿 registrant 顶替包名：它可能是注册函数名（如 registerUi），
      // 当成包名展示会误导。注册者单独一栏原样给出，便于排查为什么查不到。
      [t('panelPkgFull'), (item && item.moduleName) || '—'],
      [t('panelEntryId'), copyIdNode(panel.id)],
      [t('panelVersion'), (item && item.version) || '—'],
      [t('panelOrigin'), panelOrigin(item, panel.id)],
      [t('panelSource'), (item && (shortSource(item.source) || item.bundle)) || '—'],
      [t('scopeTitle'), scopeDetail(item)],
      [t('scopePresets'), presetsDetail(item)],
      [t('panelLoadState'), panelPhaseNode(item)],
      [t('panelReadOnly'), panelReadOnlyText(item)],
      [t('panelRemovable'), removableDetail(item)],
      [t('compatRange'), compat.range || '—'],
      [t('compatibility'), compatDetail],
    ];
    return React.createElement(
      'div',
      { className: 'ss-detail' },
      React.createElement(
        'div',
        { className: 'ss-detailgrid' },
        rows.map(([key, value]) =>
          React.createElement(
            'div',
            { key, className: 'ss-detailrow' },
            React.createElement('span', { className: 'ss-detailkey' }, key),
            React.createElement(
              'span',
              {
                className:
                  typeof value === 'string' || typeof value === 'number' ? 'ss-detailval' : 'ss-detailval ss-detailvalnode',
              },
              typeof value === 'string' || typeof value === 'number' ? String(value) : value,
            ),
          ),
        ),
      ),
      React.createElement('div', { className: 'ss-detaildivider' }),
      descriptionNode(item, panel.id),
      React.createElement(
        'div',
        { className: 'ss-detailactions' },
        React.createElement('button', { type: 'button', className: 'ss-btn quiet', onClick: () => bridge.openPanel(panel.id) }, t('panelOpen')),
      ),
    );
  };

  const pluginDisplayName = (item: PluginInventoryItem | null | undefined): string => {
    if (!item) return '—';
    // 展示策略（用户决定）：中文名为主，括号里补简短的技术名。中文名来自宿主
    // 清单；宿主解析不出来时，只显示技术名。
    const technical = item.shortName || localizeText(item.title) || item.moduleName || '';
    const zh = localizeText(item.titleZh);
    if (!zh) return technical || '—';
    if (!technical || zh === technical) return zh;
    // 有些清单标题本身已带技术别名（短名或模块名），
    // 例如「费用计量 (dsh-cost-meter)」。再追加一次会变成
    // 「费用计量 (dsh-cost-meter)（cost-meter）」。
    const aliases = [technical, item.moduleName, item.shortName, localizeText(item.title)]
      .filter((alias): alias is string => typeof alias === 'string' && alias !== '')
      .map((alias) => alias.toLowerCase());
    const lowerZh = zh.toLowerCase();
    if (aliases.some((alias) => lowerZh.includes(alias))) return zh;
    return zh + '（' + technical + '）';
  };

  const pluginDetails = (item: PluginInventoryItem | null | undefined): unknown => {
    const compat = compatInfo(null, item);
    const compatDetail = compatDetailNode(compat);
    const rows: Array<[string, unknown]> = [
      [t('panelPkgFull'), (item && item.moduleName) || '—'],
      [t('panelEntryId'), copyIdNode(item && item.entryId)],
      [t('panelVersion'), (item && item.version) || '—'],
      [t('panelOrigin'), panelOrigin(item)],
      [t('panelSource'), (item && (shortSource(item.source) || item.bundle)) || '—'],
      [t('scopeTitle'), scopeDetail(item)],
      [t('scopePresets'), presetsDetail(item)],
      [t('panelLoadState'), panelPhaseNode(item)],
      [t('panelReadOnly'), panelReadOnlyText(item)],
      [t('panelRemovable'), removableDetail(item)],
      [t('compatRange'), compat.range || '—'],
      [t('compatibility'), compatDetail],
    ];
    return React.createElement(
      'div',
      { className: 'ss-detail' },
      React.createElement(
        'div',
        { className: 'ss-detailgrid' },
        rows.map(([key, value]) =>
          React.createElement(
            'div',
            { key, className: 'ss-detailrow' },
            React.createElement('span', { className: 'ss-detailkey' }, key),
            React.createElement(
              'span',
              {
                className:
                  typeof value === 'string' || typeof value === 'number' ? 'ss-detailval' : 'ss-detailval ss-detailvalnode',
              },
              typeof value === 'string' || typeof value === 'number' ? String(value) : value,
            ),
          ),
        ),
      ),
      React.createElement('div', { className: 'ss-detaildivider' }),
      descriptionNode(item, item && (item.key || item.moduleName)),
    );
  };

  const pluginTag = (item: PluginInventoryItem | null | undefined): { key: string; tone: string; title?: string } => {
    if (!item) return { key: 'tagBuiltin', tone: 'off', title: t('builtinTagHint') };
    if (item.fiberPhase === 'failed') return { key: 'tagFailed', tone: 'failed', title: t('tagFailedHint') };
    if (item.enabled !== true) return { key: 'tagDisabled', tone: 'disabled', title: t('tagDisabledHint') };
    if (item.fiberPhase === 'active') return { key: 'tagEnabled', tone: 'on' };
    return { key: 'tagLoading', tone: 'loading', title: t('tagLoadingHint') };
  };

  /**
   * 自保护判定：Loader 的入口 id 形态不稳定（可能是复合 id），
   * 所以除了按入口 id 判断，也认清单里的包名——两者任一命中即视为「管家自己」。
   */
  const isSelfEntry = (item: PluginInventoryItem | null | undefined): boolean =>
    Boolean(
      item &&
        ((typeof item.entryId === 'string' && isOwnEntryId(item.entryId)) ||
          (typeof item.bundle === 'string' && SELF_BUNDLES.has(item.bundle))),
    );

  const canTogglePlugin = (item: PluginInventoryItem | null | undefined): boolean =>
    Boolean(item && item.entryId && !item.readOnlyReason && !isSelfEntry(item));

  const canUninstallPlugin = (item: PluginInventoryItem | null | undefined): boolean => Boolean(
    item && item.bundle && item.removable === true && !isSelfEntry(item) && !SELF_BUNDLES.has(item.bundle),
  );

  const uninstallReason = (item: PluginInventoryItem | null | undefined): string => {
    if (!item) return t('uninstallLockedBuiltin');
    if (isSelfEntry(item) || SELF_BUNDLES.has(item.bundle)) return t('uninstallLockedSelf');
    if (!item.bundle) return t('uninstallLockedNoBundle');
    return t('uninstallLockedManaged');
  };

  /** 详情里的「是否可卸载」与列表行的「卸载/不可卸载」使用同一个判断，避免两处不一致。 */
  const removableDetail = (item: PluginInventoryItem | null | undefined): unknown => {
    if (canUninstallPlugin(item)) return t('panelYes');
    const short = !item
      ? t('uninstallLockedBuiltinShort')
      : isSelfEntry(item) || SELF_BUNDLES.has(item.bundle)
        ? t('uninstallLockedSelfShort')
        : !item.bundle
          ? t('uninstallLockedNoBundleShort')
          : t('uninstallLockedManagedShort');
    return React.createElement('span', { key: 'removable', title: uninstallReason(item) }, `${t('panelNo')}（${short}）`);
  };

  const togglePluginEnabled = (item: PluginInventoryItem): void => {
    if (!canTogglePlugin(item)) return;
    const nextEnabled = item.enabled !== true;
    void runNote(async () => {
      if (item.disabledByProfile === true) {
        await bridge.api('enablePluginOverride', { patchId: item.patchId || item.entryId });
        return t('actionRestart');
      }
      const result = await bridge.api('setPluginEnabled', { entryId: item.entryId, enabled: nextEnabled });
      if (result && result.application === 'restart-required') return t('actionRestart');
      return nextEnabled ? t('tagEnabled') : t('tagDisabled');
    });
  };

  const askUninstallPlugin = (item: PluginInventoryItem): void => {
    if (!canUninstallPlugin(item)) return;
    const displayName = (item && (item.bundle || item.moduleName)) || '';
    setConfirm({
      title: t('uninstallConfirmTitle'),
      icon: TrashIcon,
      body: t('uninstallConfirmBody').replace('{name}', displayName),
      confirmLabel: t('uninstallConfirmAction'),
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        await runNote(async () => {
          const result = await bridge.api('uninstallPlugin', { bundle: item.bundle, confirm: true });
          if (result && result.application === 'restart-required') return t('actionRestart');
          return t('uninstalledMsg').replace('{name}', displayName);
        });
      },
    });
  };

  const managementControls = (item: PluginInventoryItem | null | undefined, panelId: string | null | undefined): unknown[] => {
    const scope = scopeTag(item);
    const nodes: unknown[] = [
      React.createElement('span', { key: 'scope', className: `ss-tag ${scope.tone}`, title: scope.title }, t(scope.key)),
    ];
    const compat = compatInfo(panelId, item);
    nodes.push(
      React.createElement('span', { key: 'compat', className: `ss-tag ${compat.tone}`, title: compat.title }, compat.text),
    );
    if (item && isSessionOnly(item)) {
      nodes.push(
        React.createElement(
          'span',
          { key: 'preset', className: 'ss-tag off', title: t('scopePresetManagedHint') },
          t('scopePresetManaged'),
        ),
      );
      return nodes;
    }
    // 没有 inventory 行的宿主内置面板：来源已在名称下方显示「内置」，
    // 右侧不再重复状态标签，只保留作用域、兼容性与不可卸载。
    if (item) {
      const tag = pluginTag(item);
      nodes.push(React.createElement('span', { key: 'tag', className: `ss-tag ${tag.tone}`, title: tag.title }, t(tag.key)));
    }
    if (item) {
      const toggleable = canTogglePlugin(item);
      const uninstallable = canUninstallPlugin(item);
      if (!uninstallable) {
        nodes.push(React.createElement('span', { key: 'uninstall', className: 'ss-tag off', title: uninstallReason(item) }, t('cannotUninstall')));
      }
      nodes.push(
        React.createElement('span', { key: 'divider', className: 'ss-rowdivider', 'aria-hidden': 'true' }),
      );
      nodes.push(
        React.createElement(
          'button',
          {
            key: 'toggle',
            type: 'button',
            className: 'ss-btn tiny',
            disabled: busy || !toggleable,
            title: isSelfEntry(item) ? t('selfPlugin') : item.readOnlyReason ? t('readonlyPlugin') : undefined,
            onClick: () => togglePluginEnabled(item),
          },
          React.createElement(item.enabled === true ? BanIcon : CheckCircleIcon, {
            size: 14,
            className: 'ss-btnicon ' + (item.enabled === true ? 'ss-icon-muted' : 'ss-icon-success'),
          }),
          item.enabled === true ? t('disablePlugin') : t('enablePlugin'),
        ),
      );
      if (uninstallable) {
        nodes.push(
          React.createElement(
            'button',
            { key: 'uninstall', type: 'button', className: 'ss-btn tiny danger', disabled: busy, onClick: () => askUninstallPlugin(item) },
            React.createElement(TrashIcon, { size: 14, className: 'ss-btnicon' }),
            t('uninstallPlugin'),
          ),
        );
      }
    } else {
      nodes.push(React.createElement('span', { key: 'uninstall', className: 'ss-tag off', title: uninstallReason(item) }, t('cannotUninstall')));
    }
    return nodes;
  };

  return { expandDetail, collapseDetail, togglePanelDetails, renderDetailBlock, safeDetails, CJK_TEXT, descriptionKeyOf, translateDescription, descriptionNode, copiedTimer, copyIdNode, updateMap, updateRowOf, effectTagOf, exitUpdatesOnly, runUpdateCheck, runSingleUpdateCheck, planUpdatePlugin, runUpdatePlugin, updateAllPlugins, panelDetails, pluginDisplayName, pluginDetails, pluginTag, isSelfEntry, canTogglePlugin, canUninstallPlugin, uninstallReason, removableDetail, togglePluginEnabled, askUninstallPlugin, managementControls };
}

/** 行视图工厂的返回值。 */
export type PluginRowView = ReturnType<typeof createPluginRowViews>;
