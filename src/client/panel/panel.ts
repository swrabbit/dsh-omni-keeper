/**
 * MainPanel：面板外壳（头部、标签调度、Chat/子标签装配）。
 *
 * 外壳例外：必须持有全部 state 与 props 装配，因此行数上限放宽到 1200。
 * 具体视图、动作、副作用都已在 panel/ 与 views/ 下的独立模块里，这里只负责拼装。
 */
import { MORE_PANEL_ID, MORE_ROW_BROWSE, MORE_ROW_CREATE, PANEL_ID, PLUGINS_PANEL_ID, SELF_BUNDLES } from '../../shared/constants.js';

import { normalizeKeepAwake } from '../../shared/defaults.js';
import { normalizeNotifySettings, notifyUnreadCount } from '../views/notify/notify-policy.js';

import { TrashTab } from '../views/trash/trash-tab.js';

import { createExportActions, EXPORT_FORMATS } from './export-actions.js';

import { SessionsTab, GROUP_ANIM_MS } from '../views/sessions/sessions-tab.js';
import type { SessionGroup, SessionListRow } from '../views/sessions/sessions-tab.js';
import { NotifyTab } from '../views/notify/notify-tab.js';
import { createPluginsTab } from '../views/plugins/plugins-tab.js';
import { buildTabs } from './panel-tabs.js';
import { createPanelActions } from './panel-actions.js';
import { createNotifyActions } from './notify-actions.js';
import { createPluginPanelHelpers, DETAIL_ANIM_MS } from './plugin-helpers.js';
import { PanelHead } from './panel-head.js';
import { PanelFooter } from './panel-footer.js';
import { useNotifyEffects } from './use-notify-effects.js';
import { usePanelsTick, usePanelWindowEvents, useSettingsPatch, useToastAutoHide } from './use-panel-events.js';
import { useUiPrefsSync } from './use-ui-prefs.js';
import { useLiveSync } from './use-live-sync.js';
import { PanelDialogs } from './panel-overlays.js';
import { useBackToTop } from './panel-scroll.js';
import { createDrawerActions } from './drawer-actions.js';
import { createGroupCollapse } from './group-collapse.js';
import { createAutoCleanActions } from './auto-clean-actions.js';
import { createNotifyScroll } from './notify-scroll.js';
import { createPanelNav } from './panel-nav.js';
import { createPanelInlineMeta } from '../views/plugins/panel-inline-meta.js';
import {
  filterVisibleSessions,
  groupSessionsByWorkspace,
  sortSessionsBySize,
  pickBlankSessions,
  toggleSelectedId,
  addSelectedIds,
  removeSelectedIds,
  isGroupFullySelected,
} from './session-model.js';
import { useKeeperStore } from '../state/keeper-store.js';
import { createPluginRowViews } from '../views/plugins/row-view.js';
import { createPluginCatalog } from '../views/plugins/catalog.js';
import { normalizeAutoCleanSettings, buildAutoCleanCandidates, summarizeAutoCleanScope } from '../views/auto-clean-policy.js';

import { UPDATE_CHECK_INTERVAL, readLastUpdateCheck, writeLastUpdateCheck, writeUpdateCache, writeUiPrefs } from '../state/prefs.js';
import { BootstrapSkeleton } from '../ui/skeleton.js';

import { showActionNote } from '../ui/action-notes.js';

import { computeSessionStats } from '../core/stats.js';
import { asRecord, workspaceName } from '../core/format.js';
import { SEARCH_DEBOUNCE_MS } from '../core/timing.js';
import type { BootstrapWorkspace } from '../../types/api-types.js';
import type { TrashEntry } from '../../types/session.js';
import type { UpdateCacheValue } from '../state/prefs.js';
import type { ActionNoteTone } from '../ui/action-notes.js';
import { React } from '../core/react.js';
import { BanIcon, CloseIcon } from '../ui/icons.js';
import { BackupCard } from '../views/backup-card.js';
import { scheduleRowPreview, moveRowPreview, hideRowPreview } from '../views/sessions/session-row-preview.js';
import { PanelGlyph } from './sidebar-launcher.js';

/* --- 快速跳转面板（原生 DOM；插件包内拿不到 react-dom） --- */

/**
 * 宿主注入的面板属性。`bridge` 是宿主给的面板句柄：它带一整套可选的面板/插件/导出方法，
 * 各工厂用自己的 `XxxBridge` 只约束各自用到的那几个，这里不重复声明整张方法表，
 * 否则宿主加一个方法就要来改这一处、且容易与工厂契约漂移。
 */
export interface MainPanelProps {
  t: (key: string) => string;
  bridge: any;
  getSessions?: (() => any) | null;
  pickDirectory?: (() => Promise<unknown>) | null;
}

/** 管家面板外壳：持全部状态，装配头部、标签调度与各子视图；具体逻辑都在 panel/ 与 views/ 里。 */
export function MainPanel(props: MainPanelProps) {
  const { t, bridge, getSessions, pickDirectory } = props;
  // 面板壳层共享状态收在 keeper-store：首帧先画上次的快照（stale-while-revalidate），
  // 因为 bootstrap 会在宿主首轮调用时解码全部会话日志。
  const {
    boot,
    setBoot,
    loadError,
    setLoadError,
    busy,
    setBusy,
    tab,
    setTab,
    selected,
    setSelected,
    toast,
    setToast,
    toastHovered,
    setToastHovered,
    confirm,
    setConfirm,
    outcome,
    setOutcome,
    tick,
    setTick,
    reloadKey,
    setReloadKey,
    query,
    setQuery,
    sort,
    setSort,
    sortOpen,
    setSortOpen,
    visiblePaths,
    setVisiblePaths,
    collapsedGroups,
    setCollapsedGroups,
    closingGroups,
    setClosingGroups,
    groupTimersRef,
    groupNodeRefs,
    openingGroupsRef,
    sessionStatusFilter,
    setSessionStatusFilter,
    panelQuery,
    setPanelQuery,
    scopeFilter,
    setScopeFilter,
    statusFilter,
    setStatusFilter,
    originFilter,
    setOriginFilter,
    copiedId,
    setCopiedId,
    othersOpen,
    setOthersOpen,
    hidden,
    setHidden,
    inventory,
    setInventory,
    pluginUpdates,
    setPluginUpdates,
    updatesBannerClosed,
    setUpdatesBannerClosed,
    updatesOnly,
    setUpdatesOnly,
    updatesOnlySnapshotRef,
    updatesBusy,
    setUpdatesBusy,
    updatesError,
    setUpdatesError,
    updatingKey,
    setUpdatingKey,
    updateTagHoverKey,
    setUpdateTagHoverKey,
    pendingEffect,
    setPendingEffect,
    updatePhase,
    setUpdatePhase,
    updateElapsed,
    setUpdateElapsed,
    updateRegistry,
    setUpdateRegistry,
    profileOverrides,
    setProfileOverrides,
    expandedPanels,
    setExpandedPanels,
    closingDetails,
    setClosingDetails,
    translations,
    setTranslations,
    drawerWidth,
    setDrawerWidth,
    drawerTip,
    setDrawerTip,
    notifyPermission,
    setNotifyPermission,
    notifyHelpOpen,
    setNotifyHelpOpen,
    notifyBusy,
    setNotifyBusy,
    notifyLog,
    setNotifyLog,
    notifyVisible,
    setNotifyVisible,
    notifyCollapsed,
    setNotifyCollapsed,
    notifyHint,
    setNotifyHint,
    qjKeys,
    setQjKeys,
    exportTarget,
    setExportTarget,
    exportMerge,
    setExportMerge,
    exportFormat,
    setExportFormat,
    autoCleanOpen,
    setAutoCleanOpen,
    autoCleanDraft,
    setAutoCleanDraft,
    autoCleanSelected,
    setAutoCleanSelected,
    autoCleanBusy,
    setAutoCleanBusy,
    autoCleanResult,
    setAutoCleanResult,
    statsRange,
    setStatsRange,
    statsWorkspace,
    setStatsWorkspace,
    statsMetric,
    setStatsMetric,
    statsOpen,
    setStatsOpen,
    statsClosing,
    setStatsClosing,
    statsRect,
    setStatsRect,
    searchOpen,
    setSearchOpen,
    searchClosing,
    setSearchClosing,
    searchRect,
    setSearchRect,
    searchQuery,
    setSearchQuery,
    searchWorkspace,
    setSearchWorkspace,
    searchDays,
    setSearchDays,
    searchRoles,
    setSearchRoles,
    searchBusy,
    setSearchBusy,
    searchTouched,
    setSearchTouched,
    searchMatches,
    setSearchMatches,
    searchScanned,
    setSearchScanned,
    searchTruncated,
    setSearchTruncated,
    searchAbortRef,
    searchSigRef,
  } = useKeeperStore(bridge);
  const statsBtnRef = React.useRef(null);
  const statsCloseTimerRef = React.useRef(null);
  const drawerTipTimerRef = React.useRef(null);
  const drawerTipPosRef = React.useRef({ x: 0, y: 0 });
  const searchBtnRef = React.useRef(null);
  const searchCloseTimerRef = React.useRef(null);
  // 快捷键键位、切标签/刷新广播、待切标签三组订阅收在 use-panel-events。
  usePanelWindowEvents({ bridge, setQjKeys, setTab, setQuery, setPanelQuery, setReloadKey });
  const {
    show: showBackTop,
    handleScroll: handleRootScroll,
    backToTop,
    reset: resetBackTop,
  } = useBackToTop(() => {
    if (tab === 'panels') return panelsListRef.current;
    // 通知等标签的滚动发生在 .ss-tabscroll；若它没在滚，说明实际滚动在外层，退到外层。
    const pane = paneRef.current;
    if (pane && pane.scrollTop > 0) return pane;
    const root = rootRef.current;
    if (root && root.scrollTop > 0) return root;
    return pane || root;
  });
  const rootRef = React.useRef(null);
  const exportAnchorRef = React.useRef(null);
  const panelsListRef = React.useRef(null);
  const paneRef = React.useRef(null);
  const bootJsonRef = React.useRef('');
  const pendingEffectTimerRef = React.useRef(null);
  React.useEffect(
    () => () => {
      if (pendingEffectTimerRef.current) clearTimeout(pendingEffectTimerRef.current);
      pendingEffectTimerRef.current = null;
    },
    [],
  );
  const detailTimersRef = React.useRef(new Map());
  const detailNodeRefs = React.useRef(new Map());
  // 记录启用时见过的侧栏面板：插件在运行时被禁用后，它的侧栏注册会消失，
  // 记住这一行就能在原位置继续提供「启用」按钮。
  const panelMemoryRef = React.useRef(
    new Map(Object.entries((bridge && bridge.panelMemory) || {})),
  );
  const panelMemoryJsonRef = React.useRef('');
  const toastTimer = React.useRef(null);
  const notifyHelpAnchorRef = React.useRef(null);
  const notifyFileRef = React.useRef(null);
  const pendingSoundGroupRef = React.useRef('normal');
  const notifySaveTimerRef = React.useRef(null);
  const notifyLogRef = React.useRef(null);
  const notifyActionsRef = React.useRef(null);
  const notifyLogLayoutRef = React.useRef({ firstId: null, scrollHeight: 0 });
  const notifyShown = Math.min(notifyVisible, notifyLog.length);
  const notifyHintTimerRef = React.useRef(null);
  const notifyHintKeyRef = React.useRef(0);
  const notifyLoadAtRef = React.useRef(0);

  // 通知域副作用（日志订阅、权限刷新、帮助卡片、列表布局与提示清理）收在 use-notify-effects。
  useNotifyEffects({
    t,
    notifyNote: (target: unknown, text: unknown, tone?: ActionNoteTone | null) => notifyNote(target, text, tone),
    setNotifyLog,
    setNotifyCollapsed,
    setNotifyPermission,
    notifyHelpOpen,
    setNotifyHelpOpen,
    notifyPermission,
    notifyHelpAnchorRef,
    notifyLog,
    notifyVisible,
    tab,
    notifyCollapsed,
    notifyLogRef,
    notifyActionsRef,
    notifyLogLayoutRef,
    notifyHintTimerRef,
  });

  // 通知列表滚动加载与「已加载 / 全部加载完」提示收在 notify-scroll。
  const { handleNotifyScroll } = createNotifyScroll({
    t,
    notifyHintTimerRef,
    notifyHintKeyRef,
    setNotifyHint,
    notifyShown,
    notifyLog,
    notifyLoadAtRef,
    setNotifyVisible,
  });

  // 设置补丁广播订阅收在 use-panel-events。
  useSettingsPatch({ setBoot });

  /**
   * 刷新走软重载：由 use-live-sync 把当前订阅里的 load 挂到 ref 上。
   * 递增 reloadKey 会重建整个订阅 effect（退订→重订→两次全量拉取），
   * 列表因此整屏重绘，看起来像闪了一下；软重载只补一次快照，订阅不动。
   */
  const softReloadRef = React.useRef(null);
  const refresh = () => {
    const reload = softReloadRef.current;
    if (reload) reload();
    else setReloadKey((key: number) => key + 1);
  };

  // UI 偏好落盘（排序、展开路径、折叠分组、状态筛选）收在 use-ui-prefs。
  useUiPrefsSync({ sort, visiblePaths, collapsedGroups, sessionStatusFilter });

  // 会话目录实时同步（目录订阅、详情队列、兜底轮询）收在 use-live-sync。
  useLiveSync({
    bridge,
    getSessions: getSessions ?? undefined,
    bootJsonRef,
    setBoot,
    setHidden,
    setLoadError,
    reloadKey,
    reloadRef: softReloadRef,
  });

  const notifySettings = normalizeNotifySettings(
    boot && boot.state && boot.state.settings ? boot.state.settings.notifications : null,
  );
  const keepAwake = normalizeKeepAwake(
    boot && boot.state && boot.state.settings ? boot.state.settings.keepAwake : null,
  );

  // 面板列表变更计数收在 use-panel-events。
  usePanelsTick({ bridge, setTick });

  // 轻提示自动消失倒计时（悬停时暂停）收在 use-panel-events。
  useToastAutoHide({ toast, toastHovered, toastTimer, setToast, setToastHovered });

  const panels = React.useMemo(() => bridge.listPanels(), [tick]);

  // 面板跳转（打开路径 / 会话 / 设置页 / 通知点开会话 / 侧栏入口判定）收在 panel-nav。
  const { openWorkspacePath, openSessionSafe, openSettings, notifyOpenSession, pluginHasSidebarPanel } =
    createPanelNav({
      t,
      bridge,
      panels,
      setToast,
      hideRowPreview,
    });

  React.useEffect(() => {
    if (tab !== 'panels') return undefined;
    let alive = true;
    const fallback = () => bridge.api('pluginInventory', {});
    bridge
      .api('pluginScopes', {})
      .catch(fallback)
      .then((value: unknown) => {
        const data = asRecord(value);
        if (alive) setInventory(Array.isArray(data.items) ? data : { supported: false, items: [] });
      })
      .catch(() => {
        if (alive) setInventory({ supported: false, items: [] });
      });
    bridge
      .api('profileOverrides', {})
      .then((value: unknown) => {
        const data = asRecord(value);
        if (alive) setProfileOverrides(Array.isArray(data.overrides) ? data.overrides : []);
      })
      .catch(() => {
        if (alive) setProfileOverrides([]);
      });
    return () => {
      alive = false;
    };
  }, [tab, reloadKey, tick]);

  // 进入插件页时静默检查一次，每分钟最多一次。结果会缓存，标签在重挂载后
  // 仍然有效，也能在这次检查返回前先渲染。手动检查总是重新拉取。
  React.useEffect(() => {
    if (tab !== 'panels') return undefined;
    if (Date.now() - readLastUpdateCheck() < UPDATE_CHECK_INTERVAL) return undefined;
    let alive = true;
    bridge
      .api('checkPluginUpdates', { refresh: false })
      .then((value: unknown) => {
        const data = asRecord(value);
        if (!alive || !Array.isArray(data.items)) return;
        writeLastUpdateCheck(Date.now());
        writeUpdateCache(data as unknown as UpdateCacheValue);
        setPluginUpdates(data);
        setUpdatesBannerClosed(false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tab]);

  React.useEffect(() => {
    bridge.applyHide([...hidden], panels);
  }, [hidden, panels, tick]);

  const settings = boot?.state?.settings ?? { deleteMode: 'trash', confirmPurge: true };
  const deleteMode = settings.deleteMode === 'delete' ? 'delete' : 'trash';
  const rowPreviewPref = settings.rowPreview ?? { enabled: true, delay: 400 };
  const rowPreviewEnabled = rowPreviewPref.enabled !== false;

  const sessions = React.useMemo(() => {
    const out: SessionListRow[] = [];
    for (const workspace of boot?.workspaces ?? []) {
      for (const session of workspace.sessions ?? []) {
        out.push({
          ...session,
          workspaceId: workspace.id,
          workspaceTitle: workspace.title,
          workspacePath: workspace.path,
        });
      }
    }
    return out;
  }, [boot]);

  const stats = computeSessionStats(sessions, {
    range: statsRange,
    workspaceId: statsWorkspace,
    now: Date.now(),
  });

  // 抽屉开合 / 拖宽 / 提示气泡 / 定位样式 / 正文搜索收在 drawer-actions。
  const drawerActions = createDrawerActions({
    t,
    bridge,
    sessions,
    paneRef,
    searchRect,
    statsRect,
    searchOpen,
    statsOpen,
    searchClosing,
    statsClosing,
    setSearchOpen,
    setStatsOpen,
    setSearchClosing,
    setStatsClosing,
    setSearchRect,
    setStatsRect,
    searchCloseTimerRef,
    statsCloseTimerRef,
    searchBtnRef,
    statsBtnRef,
    drawerWidth,
    setDrawerWidth,
    drawerTip,
    setDrawerTip,
    drawerTipTimerRef,
    drawerTipPosRef,
    searchQuery,
    searchWorkspace,
    searchDays,
    searchRoles,
    searchSigRef,
    searchAbortRef,
    searchBusy,
    setSearchTouched,
    setSearchMatches,
    setSearchScanned,
    setSearchTruncated,
    setSearchBusy,
    setToast,
  });
  const {
    openStats,
    closeStats,
    openSearch,
    closeSearch,
    runSearch,
    cancelSearch,
    startDrawerResize,
    resetDrawerWidth,
    onDrawerResizeKeyDown,
    hideDrawerTip,
    showDrawerTip,
    moveDrawerTip,
    searchDrawerWidth,
    statsDrawerWidth,
    searchScrimStyle,
    searchDrawerStyle,
    statsScrimStyle,
    statsDrawerStyle,
    measurePaneRect,
  } = drawerActions;

  React.useEffect(() => () => {
    if (statsCloseTimerRef.current) clearTimeout(statsCloseTimerRef.current);
  }, []);

  React.useEffect(() => {
    if (!statsOpen) return undefined;
    const onResize = () => setStatsRect(measurePaneRect());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeStats();
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [statsOpen]);

  React.useEffect(() => {
    if (statsOpen) closeStats();
  }, [tab]);

  React.useEffect(() => () => {
    if (searchCloseTimerRef.current) clearTimeout(searchCloseTimerRef.current);
  }, []);

  React.useEffect(() => {
    if (!searchOpen) return undefined;
    const onResize = () => setSearchRect(measurePaneRect());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSearch();
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [searchOpen]);

  React.useEffect(() => {
    if (searchOpen) closeSearch();
  }, [tab]);

  React.useEffect(() => {
    if (!searchOpen) return undefined;
    const value = searchQuery.trim();
    if (value.length === 0) {
      searchSigRef.current = '';
      setSearchTouched(false);
      setSearchMatches([]);
      setSearchScanned(0);
      setSearchTruncated(false);
      return undefined;
    }
    if (value.length < 2) return undefined;
    const signature = [value, searchWorkspace, searchDays, searchRoles].join('|');
    if (signature === searchSigRef.current) return undefined;
    if (searchBusy) return undefined;
    const timer = setTimeout(() => {
      void runSearch();
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchOpen, searchQuery, searchWorkspace, searchDays, searchRoles, searchBusy]);

  const totalSize = sessions.reduce((sum: number, session: SessionListRow) => sum + (Number(session.sizeBytes) || 0), 0);
  const runningCount = sessions.filter((session: SessionListRow) => session.running).length;

  const trash = boot?.trash ?? [];
  const trashSize = trash.reduce((sum: number, entry: TrashEntry) => sum + (Number(entry.sizeBytes) || 0), 0);

  const listDeleteMode = settings.deleteMode === 'delete' ? 'delete' : 'trash';
  const listDeleteLabel = listDeleteMode === 'delete' ? t('deleteSession') : t('moveToTrash');
  const listDeleteHint = listDeleteMode === 'delete' ? t('deleteSessionHint') : t('trashSessionHint');

  // 会话列表模型（状态筛选 / 搜索排序 / 工作区分组 / 体积排序 / 多选集合操作）收在 session-model。
  const visible = React.useMemo(
    () => filterVisibleSessions(sessions, { query, sort, statusFilter: sessionStatusFilter, t }),
    [sessions, query, sort, sessionStatusFilter],
  );

  const groups = React.useMemo(() => groupSessionsByWorkspace(visible, t), [visible]);

  const topSizes = React.useMemo(() => sortSessionsBySize(sessions), [sessions]);

  const toggleSelect = (id: string) => setSelected((prev: Set<string>) => toggleSelectedId(prev, id));

  const selectMany = (ids: Iterable<string>) => setSelected((prev: Set<string>) => addSelectedIds(prev, ids));

  const unselectMany = (ids: Iterable<string>) => setSelected((prev: Set<string>) => removeSelectedIds(prev, ids));

  const groupAllSelected = (group: SessionGroup) => isGroupFullySelected(group, selected);

  const blankSessions = React.useMemo(() => pickBlankSessions(sessions), [sessions]);

  // 面板动作（执行器 / 会话删除归档 / 撤销 / 回收站 / 空会话清理）收在 panel-actions。
  const {
    saveHidden,
    run,
    runNote,
    deleteSessionsFromList,
    archiveSessions,
    unarchiveSessions,
    undo,
    restoreFromTrash,
    purgeFromTrash,
    emptyTrash,
    cleanBlank,
    askCleanBlank,
  } = createPanelActions({
    t,
    bridge,
    sessions,
    trash,
    trashSize,
    blankSessions,
    settings,
    panels,
    toast,
    busy,
    setHidden,
    setSelected,
    setConfirm,
    setOutcome,
    setToast,
    setBusy,
    setBoot,
    refresh,
    showActionNote,
  });

  // ---- 自动整理 ----
  const autoCleanSettings = React.useMemo(
    () => normalizeAutoCleanSettings(settings.autoClean),
    [settings.autoClean],
  );

  const autoCleanWorkspaces = React.useMemo(() => {
    const list = Array.isArray(boot?.workspaces) ? boot.workspaces : [];
    const seen = new Set();
    const out = [];
    for (const workspace of list) {
      const id = String(workspace?.id ?? '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, label: workspaceName(t, workspace?.title, id) });
    }
    return out;
  }, [boot, t]);

  const activeSessionId = React.useMemo(() => {
    const snapshot = getSessions && typeof getSessions === 'function' ? getSessions() : null;
    const list = snapshot && typeof snapshot.getSnapshot === 'function' ? snapshot.getSnapshot() : null;
    const byId: any = list && list.byId ? list.byId : {};
    const found = (Object.values(byId) as any[]).find((row: any) => row && (row.retainedBy?.mainView ?? 0) > 0);
    return found ? found.id : null;
  }, [sessions, getSessions]);

  const autoCleanScope = React.useMemo(
    () => summarizeAutoCleanScope(sessions, activeSessionId, autoCleanDraft || autoCleanSettings),
    [sessions, activeSessionId, autoCleanDraft, autoCleanSettings],
  );

  // 规则修改即时保存、打开预览重建候选、规则补丁、勾选切换、执行整理收在 auto-clean-actions。
  const autoCleanPreview = autoCleanDraft
    ? buildAutoCleanCandidates(sessions, activeSessionId, autoCleanDraft)
    : [];
  const autoCleanBadgeCount = autoCleanSettings.enabled
    ? buildAutoCleanCandidates(sessions, activeSessionId, autoCleanSettings).length
    : 0;

  // 规则即时落盘、打开预览重建候选、规则补丁、勾选切换、执行整理收在 auto-clean-actions。
  const {
    openAutoClean,
    patchAutoClean,
    toggleAutoCleanItem,
    toggleAllAutoClean,
    runAutoClean,
  } = createAutoCleanActions({
    t,
    bridge,
    sessions,
    settings,
    activeSessionId,
    autoCleanDraft,
    autoCleanPreview,
    autoCleanSelected,
    autoCleanBusy,
    notifySettings,
    setBoot,
    setAutoCleanDraft,
    setAutoCleanSelected,
    setAutoCleanResult,
    setAutoCleanOpen,
    setAutoCleanBusy,
    setNotifyLog,
    notifyNote: (target: unknown, text: unknown, tone?: ActionNoteTone | null) => notifyNote(target, text, tone), // 通知动作工厂在本文件更靠后，用箭头包一层避免初始化前取值
    showActionNote,
    refresh,
  });

  // 分组折叠（分组键 / 工作区显示名 / 路径展开 / 展开收起动画）收在 group-collapse。
  const {
    groupKeyOf,
    workspaceDisplayName,
    toggleGroupPath,
    finishGroupClose,
    toggleGroupCollapsed,
  } = createGroupCollapse({
    t,
    bridge,
    GROUP_ANIM_MS,
    collapsedGroups,
    closingGroups,
    setClosingGroups,
    setCollapsedGroups,
    setVisiblePaths,
    groupTimersRef,
    groupNodeRefs,
    openingGroupsRef,
  });

  const workspaceIds = (workspace: BootstrapWorkspace) => (workspace.sessions ?? []).map((session) => session.id);

  const { normalizeName, localeId, localizeText, inventoryItems, inventoryByKey, findInventory, scopesOf, isSessionOnly, scopeTag, scopeMatches, statusMatches, isInternalNode, originKeyOf, originMatches, scopeDetail, presetsDetail, shortSource, ORIGIN_LABELS, panelOrigin, isHostBundle, compatInfo, panelCompatChip, compatDetailNode, updatePhaseLabelKey, updateTagKeyOf } = createPluginCatalog({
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
  });

  // 面板行内元信息收在 panel-inline-meta；徽标要用行视图工厂的 updateRowOf / planUpdatePlugin，
  // 所以用 getRowView 延迟取值，避免与 row-view 成环。
  const { renderPanelInlineMeta } = createPanelInlineMeta({
    t,
    panelOrigin,
    updateTagKeyOf,
    updatePhaseLabelKey,
    updatePhase,
    updatingKey,
    setUpdateTagHoverKey,
    getRowView: () => rowView,
  });

  // 插件面板辅助（阶段节点 / 只读原因 / 禁用原因 / 详情动画）收在 plugin-helpers。
  const {
    panelPhaseNode,
    panelReadOnlyText,
    clearDetailTimer,
    finishDetailClose,
  } = createPluginPanelHelpers({
    t,
    profileOverrides,
    detailTimersRef,
    detailNodeRefs,
    setExpandedPanels,
    setClosingDetails,
  });

  const rowView = createPluginRowViews({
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
  });

  const {
    expandDetail,
    collapseDetail,
    togglePanelDetails,
    renderDetailBlock,
    safeDetails,
    CJK_TEXT,
    descriptionKeyOf,
    translateDescription,
    descriptionNode,
    copiedTimer,
    copyIdNode,
    updateMap,
    updateRowOf,
    effectTagOf,
    exitUpdatesOnly,
    runUpdateCheck,
    runSingleUpdateCheck,
    planUpdatePlugin,
    runUpdatePlugin,
    updateAllPlugins,
    panelDetails,
    pluginDisplayName,
    pluginDetails,
    pluginTag,
    isSelfEntry,
    canTogglePlugin,
    canUninstallPlugin,
    uninstallReason,
    removableDetail,
    togglePluginEnabled,
    askUninstallPlugin,
    managementControls,
  } = rowView;

  const { renderPanelsTab } = createPluginsTab({
    DETAIL_ANIM_MS,
    MORE_PANEL_ID,
    MORE_ROW_BROWSE,
    MORE_ROW_CREATE,
    PANEL_ID,
    PLUGINS_PANEL_ID,
    PanelGlyph,
    bridge,
    busy,
    clearDetailTimer,
    collapseDetail,
    detailNodeRefs,
    detailTimersRef,
    effectTagOf,
    exitUpdatesOnly,
    expandedPanels,
    findInventory,
    handleRootScroll, // 来自 useBackToTop 解构，定义在本文件更靠前，直接传引用即可
    hidden,
    inventory,
    inventoryItems,
    localizeText,
    managementControls,
    normalizeName,
    originFilter,
    originMatches,
    othersOpen,
    panelDetails,
    panelMemoryJsonRef,
    panelMemoryRef,
    panelQuery,
    panels,
    panelsListRef,
    pluginDetails,
    pluginDisplayName,
    pluginUpdates,
    renderDetailBlock,
    renderPanelInlineMeta,
    runUpdateCheck,
    updateAllPlugins,
    updateAllBusy: Boolean(updatingKey),
    saveHidden,
    scopeFilter,
    scopeMatches,
    setClosingDetails,
    setExpandedPanels,
    setOriginFilter,
    setOthersOpen,
    setPanelQuery,
    setScopeFilter,
    setStatusFilter,
    setUpdatesBannerClosed,
    statusFilter,
    statusMatches,
    t,
    togglePanelDetails,
    updateTagHoverKey,
    updateTagKeyOf,
    updatesBannerClosed,
    updatesBusy,
    updatesError,
    updatesOnly,
  });

  // 通知动作（设置补丁与防抖保存 / 恢复默认 / 顶部提示 / 权限 / 测试通知 / 提示音）收在 notify-actions。
  const {
    notifyNote,
    updateNotify,
    resetNotify,
    grantNotifications,
    recheckNotifications,
    sendTestNotification,
    previewNotifySound,
    pickNotifySound,
    uploadNotifySound,
    clearNotifySound,
    updateKeepAwake,
  } = createNotifyActions({
    t,
    bridge,
    boot,
    notifySettings,
    setBoot,
    setToast,
    setNotifyBusy,
    setNotifyPermission,
    notifyOpenSession,
    notifySaveTimerRef,
    notifyFileRef,
    pendingSoundGroupRef,
  });

  // 导出动作（单会话 / 合并 / 统计 CSV）收在 export-actions，工厂每次渲染重建以读到最新 state。
  const {
    mergeExportFormats,
    defaultExportFormat,
    exportExtension,
    exportFileNameFor,
    hostExportFormats,
    hostExportReady,
    openExport,
    saveExportDefault,
    runExport,
    mergeExportFileName,
    openMergeExport,
    runMergeExport,
    exportStatsCsv,
  } = createExportActions({
    t,
    bridge,
    boot,
    sessions,
    selected,
    exportAnchorRef,
    exportFormat,
    exportTarget,
    exportMerge,
    setExportTarget,
    setExportFormat,
    setExportMerge,
    setBusy,
    setToast,
    setBoot,
    notifyNote,
    stats,
  });

  const tabs = buildTabs({ t, sessions, trash, notifyLog, notifyUnreadCount });

  // 顶部「备份与恢复」按钮：弹窗里直接复用设置页那张卡片，不复制一份 UI。
  const paths = (boot?.paths ?? {}) as { dataDir?: string };
  const [backupOpen, setBackupOpen] = React.useState(false);
  // 弹窗关掉后保留上一份备份预览：再次打开直接显示上次结果，不重走空态。
  const backupPreviewRef = React.useRef(null);
  // 面板加载完就先取一次预览，让第一次打开弹窗也能直接显示上次备份。
  const backupPrefetchRef = React.useRef(false);
  React.useEffect(() => {
    if (!boot || backupPrefetchRef.current) return;
    backupPrefetchRef.current = true;
    bridge
      .api('backupPreview', {})
      .then((value: unknown) => {
        backupPreviewRef.current = value;
      })
      .catch(() => {});
  }, [boot]);
  React.useEffect(() => {
    if (!backupOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setBackupOpen(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [backupOpen]);

  if (loadError && !boot) {
    return React.createElement(
      'div',
      { className: 'ss-root' },
      React.createElement(
        'div',
        { className: 'ss-page' },
        React.createElement('div', { className: 'ss-error' }, t('loadFailed').replace('{msg}', loadError)),
        React.createElement('button', { type: 'button', className: 'ss-btn', onClick: refresh }, t('retry')),
      ),
    );
  }

  return React.createElement(
    'div',
    { className: 'ss-root ss-main', ref: rootRef, onScroll: handleRootScroll },
    React.createElement(
      'div',
      { className: 'ss-page ss-page-main' },
      React.createElement(PanelHead, {
        t,
        runningCount,
        busy,
        openSettings,
        openBackup: () => setBackupOpen(true),
        hidden,
        panelId: PANEL_ID,
        saveHidden,
        tabs,
        tab,
        setTab,
        hideRowPreview,
        resetBackTop,
      }),
      !boot
        ? React.createElement(BootstrapSkeleton)
        : React.createElement(
            'div',
            { key: tab, className: 'ss-pane ss-pane-main ss-fade' },
            tab === 'panels'
              ? React.createElement('div', { className: 'ss-panelswrap' }, renderPanelsTab())
              : React.createElement(
                  'div',
                  { className: 'ss-tabscroll', ref: paneRef, onScroll: handleRootScroll },
                  React.createElement(
                    'div',
                    { className: 'ss-tabinner' },
                    tab === 'sessions'
                      ? React.createElement(SessionsTab, {
                          t,
                          bridge,
                          sessions,
                          selected,
                          busy,
                          listDeleteLabel,
                          listDeleteHint,
                          toggleSelect,
                          openSessionSafe,
                          rowPreviewEnabled,
                          scheduleRowPreview,
                          moveRowPreview,
                          hideRowPreview,
                          rowPreviewPref,
                          run,
                          archiveSessions,
                          unarchiveSessions,
                          deleteSessionsFromList,
                          openExport,
                          query,
                          setQuery,
                          sort,
                          setSort,
                          sortOpen,
                          setSortOpen,
                          refresh,
                          notifyNote,
                          searchBtnRef,
                          searchOpen,
                          closeSearch,
                          openSearch,
                          statsBtnRef,
                          statsOpen,
                          closeStats,
                          openStats,
                          qjKeys,
                          openAutoClean,
                          autoCleanBadgeCount,
                          sessionStatusFilter,
                          setSessionStatusFilter,
                          blankSessions,
                          totalSize,
                          openMergeExport,
                          groups,
                          groupKeyOf,
                          workspaceDisplayName,
                          openWorkspacePath,
                          toggleGroupPath,
                          visiblePaths,
                          groupAllSelected,
                          selectMany,
                          unselectMany,
                          toggleGroupCollapsed,
                          collapsedGroups,
                          closingGroups,
                          finishGroupClose,
                          groupNodeRefs,
                          openingGroupsRef,
                          groupTimersRef,
                        })
                      : tab === 'trash'
                        ? React.createElement(TrashTab, {
                            busy,
                            emptyTrash,
                            purgeFromTrash,
                            restoreFromTrash,
                            selected,
                            setSelected,
                            t,
                            toggleSelect,
                            trash,
                            trashSize,
                          })
                        : React.createElement(NotifyTab, {
                            boot,
                            clearNotifySound,
                            grantNotifications,
                            handleNotifyScroll,
                            keepAwake,
                            notifyActionsRef,
                            notifyBusy,
                            notifyCollapsed,
                            notifyFileRef,
                            notifyHelpAnchorRef,
                            notifyHelpOpen,
                            notifyHint,
                            notifyLog,
                            notifyLogRef,
                            notifyPermission,
                            notifySettings,
                            notifyShown,
                            openSessionSafe,
                            pendingSoundGroupRef,
                            pickNotifySound,
                            previewNotifySound,
                            recheckNotifications,
                            resetNotify,
                            sendTestNotification,
                            setConfirm,
                            setNotifyCollapsed,
                            setNotifyHelpOpen,
                            setNotifyLog,
                            setNotifyVisible,
                            t,
                            updateKeepAwake,
                            updateNotify,
                            uploadNotifySound,
                          })
                  ),
                ),
          ),
    ),
    backupOpen
      ? React.createElement(
          'div',
          {
            className: 'ss-overlay',
            role: 'presentation',
            onMouseDown: (event: { target: unknown; currentTarget: unknown }) => {
              if (event.target === event.currentTarget) setBackupOpen(false);
            },
          },
          React.createElement(
            'div',
            { className: 'ss-modal ss-bkwin', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('backupTitle') },
            React.createElement(
              'div',
              { className: 'ss-bkhead' },
              React.createElement('h3', null, t('backupTitle')),
              React.createElement(
                'button',
                { type: 'button', className: 'ss-bkclose', 'aria-label': t('close'), onClick: () => setBackupOpen(false) },
                React.createElement(CloseIcon, { size: 12 }),
              ),
            ),
            React.createElement(
              'div',
              { className: 'ss-bkbody' },
              React.createElement(BackupCard, {
                t,
                bridge,
                pickDirectory,
                paths,
                busy,
                showTitle: false,
                flat: true,
                initialInfo: backupPreviewRef.current,
                onInfo: (value: unknown) => {
                  backupPreviewRef.current = value;
                },
                onChanged: () => {
                  setTick((value: number) => value + 1);
                  bridge
                    .api('bootstrap', {})
                    .then((value: unknown) => setBoot(value))
                    .catch(() => {});
                },
              }),
            ),
          ),
        )
      : null,
    React.createElement(PanelDialogs, {
      t,
      confirm,
      setConfirm,
      outcome,
      setOutcome,
      updatePhase,
      updatePhaseLabelKey,
      updateElapsed,
      updateRegistry,
      exportTarget,
      exportMerge,
      mergeExportFormats,
      exportFormats: EXPORT_FORMATS,
      exportFormat,
      mergeExportFileName,
      exportFileNameFor,
      busy,
      setExportFormat,
      setExportTarget,
      setExportMerge,
      runMergeExport,
      runExport,
      saveExportDefault,
      autoCleanOpen,
      autoCleanDraft,
      autoCleanWorkspaces,
      autoCleanScope,
      autoCleanPreview,
      autoCleanSelected,
      blankCount: blankSessions.length,
      autoCleanBusy,
      autoCleanResult,
      toggleAutoCleanItem,
      toggleAllAutoClean,
      patchAutoClean,
      runAutoClean,
      setAutoCleanOpen,
      setAutoCleanResult,
      askCleanBlank,
    }),
    React.createElement(PanelFooter, {
      t,
      showBackTop,
      backToTop,
      searchOpen,
      searchClosing,
      searchScrimStyle,
      searchDrawerStyle,
      searchRect,
      searchDrawerWidth,
      drawerWidth,
      closeSearch,
      showDrawerTip,
      moveDrawerTip,
      hideDrawerTip,
      startDrawerResize,
      resetDrawerWidth,
      onDrawerResizeKeyDown,
      sessions,
      searchQuery,
      setSearchQuery,
      runSearch,
      searchBusy,
      searchWorkspace,
      setSearchWorkspace,
      searchDays,
      setSearchDays,
      searchRoles,
      setSearchRoles,
      searchScanned,
      cancelSearch,
      searchTouched,
      searchMatches,
      searchTruncated,
      openSessionSafe,
      statsOpen,
      statsClosing,
      statsScrimStyle,
      statsDrawerStyle,
      statsRect,
      statsDrawerWidth,
      closeStats,
      exportStatsCsv,
      stats,
      statsRange,
      setStatsRange,
      statsWorkspace,
      setStatsWorkspace,
      statsMetric,
      setStatsMetric,
      drawerTip,
      toast,
      setToastHovered,
      undo,
    }),
  );
}
