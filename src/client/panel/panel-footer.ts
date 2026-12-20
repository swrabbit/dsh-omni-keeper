/**
 * 主面板底部区：回顶按钮、搜索/统计抽屉、拖宽提示气泡与全局轻提示。
 *
 * 这一层只做装配，不持有任何状态；所有开关、宽度与提示文案都由外壳的
 * drawer-actions / notify-actions 维护后透传，保证与外壳迁移前逐项一致。
 */
import { React } from '../core/react.js';
import { ArrowUpIcon } from '../ui/icons.js';
import { SearchDrawer, StatsDrawer, DrawerTip } from './panel-drawers.js';
import { Toast } from '../ui/primitives.js';
import type { ToastState } from '../ui/primitives.js';
import { DRAWER_DEFAULT_WIDTH } from '../state/prefs.js';
import type { DrawerRect, DrawerShellProps, DrawerTipState } from './panel-drawers.js';
import type { SearchBodyDeps } from '../views/sessions/sessions-search.js';
import type { StatsTabDeps } from '../views/stats/stats-tab.js';

/**
 * 底部区参数 = 两个抽屉的正文参数（去掉各自重复的 t / closeSearch / openSessionSafe）
 * + 抽屉外壳的六个拖宽回调 + 本层自己的开合与提示状态。
 */
export interface PanelFooterProps
  extends Omit<SearchBodyDeps, 't' | 'closeSearch' | 'openSessionSafe'>,
    Omit<StatsTabDeps, 't' | 'sessions'> {
  t: (key: string) => string;
  showBackTop: boolean;
  backToTop: () => void;
  searchOpen: boolean;
  searchClosing: boolean;
  searchScrimStyle?: unknown;
  searchDrawerStyle?: unknown;
  searchRect: DrawerRect | null;
  searchDrawerWidth: number;
  drawerWidth: number;
  closeSearch: () => void;
  openSessionSafe: SearchBodyDeps['openSessionSafe'];
  showDrawerTip: DrawerShellProps['showDrawerTip'];
  moveDrawerTip: DrawerShellProps['moveDrawerTip'];
  hideDrawerTip: DrawerShellProps['hideDrawerTip'];
  startDrawerResize: DrawerShellProps['startDrawerResize'];
  resetDrawerWidth: DrawerShellProps['resetDrawerWidth'];
  onDrawerResizeKeyDown: DrawerShellProps['onDrawerResizeKeyDown'];
  statsOpen: boolean;
  statsClosing: boolean;
  statsScrimStyle?: unknown;
  statsDrawerStyle?: unknown;
  statsRect: DrawerRect | null;
  statsDrawerWidth: number;
  closeStats: () => void;
  exportStatsCsv: () => void;
  drawerTip: DrawerTipState | null;
  toast: ToastState | null;
  setToastHovered: (value: boolean) => void;
  undo: () => void;
}

/** 底部区：回顶、搜索与统计抽屉入口、拖宽提示和全局轻提示；只装配、不持状态。 */
export function PanelFooter(props: PanelFooterProps) {
  const {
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
  } = props;

  return React.createElement(
    React.Fragment,
    null,
    showBackTop
      ? React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-backtop',
            'aria-label': t('backToTop'),
            onClick: backToTop,
          },
          React.createElement(ArrowUpIcon, { size: 16 }),
        )
      : null,
    React.createElement(SearchDrawer, {
      t,
      open: searchOpen,
      closing: searchClosing,
      scrimStyle: searchScrimStyle,
      drawerStyle: searchDrawerStyle,
      rect: searchRect,
      width: searchDrawerWidth,
      drawerWidth,
      defaultWidth: DRAWER_DEFAULT_WIDTH,
      closeSearch,
      showDrawerTip,
      moveDrawerTip,
      hideDrawerTip,
      startDrawerResize,
      resetDrawerWidth,
      onDrawerResizeKeyDown,
      body: {
        t,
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
        closeSearch,
        openSessionSafe,
      },
    }),
    React.createElement(StatsDrawer, {
      t,
      open: statsOpen,
      closing: statsClosing,
      scrimStyle: statsScrimStyle,
      drawerStyle: statsDrawerStyle,
      rect: statsRect,
      width: statsDrawerWidth,
      drawerWidth,
      defaultWidth: DRAWER_DEFAULT_WIDTH,
      closeStats,
      exportStatsCsv,
      showDrawerTip,
      moveDrawerTip,
      hideDrawerTip,
      startDrawerResize,
      resetDrawerWidth,
      onDrawerResizeKeyDown,
      body: {
        t,
        sessions,
        stats,
        statsRange,
        setStatsRange,
        statsWorkspace,
        setStatsWorkspace,
        statsMetric,
        setStatsMetric,
      },
    }),
    React.createElement(DrawerTip, { tip: drawerTip, text: t('drawerResizeHint') }),
    React.createElement(Toast, {
      toast,
      undoLabel: t('undo'),
      onAction: undo,
      onMouseEnter: () => setToastHovered(true),
      onMouseLeave: () => setToastHovered(false),
    }),
  );
}
