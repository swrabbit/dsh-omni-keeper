/**
 * 会话标签页：工具栏（搜索/排序/刷新/内容搜索/统计/快速跳转/自动整理）、状态筛选、
 * 选择摘要与批量动作、按工作区分组折叠的会话列表与会话行。
 *
 * 原先是 MainPanel 内部的 renderSessionRow + renderSessionsTab，靠闭包拿 state 与动作；
 * 搬成组件后由 MainPanel 传 props。
 */
import { React } from '../../core/react.js';
import { cx, fmtBytes, fmtWhen } from '../../core/format.js';
import { formatShortcutKeys } from '../../core/shortcut.js';
import { Tip } from '../../ui/tip.js';
import {
  ChartIcon,
  ChevronDownIcon,
  JumpIcon,
  MenuCheckIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
} from '../../ui/icons.js';

import type { SessionInfo } from '../../../types/session.js';
import type { RowPreviewEventLike, RowPreviewSession } from './session-row-preview.js';

/** 列表行：会话本身，外加拍平带上来的工作区标识（分组标题与统计用）。 */
export type SessionListRow = SessionInfo & {
  workspaceId?: string;
  workspaceTitle?: string;
  workspacePath?: string;
};

/** 一个工作区分组：`key` 由 groupKeyOf 生成，`sessions` 是该组可见行。 */
export interface SessionGroup {
  id: string;
  title: string;
  path?: string;
  sessions: SessionListRow[];
}

/** 会话页只用宿主的 api 与快速跳转开关。 */
export interface SessionsTabBridge {
  api: (method: string, payload?: Record<string, unknown>) => Promise<unknown>;
  quickJump?: () => void;
}

/** 输入框事件只取 value。 */
export interface SessionsInputEventLike {
  target: { value: string };
}

/** 分组展开动画的 transitionend 只取这三样。 */
export interface SessionsTransitionEventLike {
  target: unknown;
  currentTarget: { style: CSSStyleDeclaration } | null;
  propertyName?: string;
}

/** 会话标签页从面板拿到的全部依赖。 */
export interface SessionsTabDeps {
  t: (key: string) => string;
  bridge: SessionsTabBridge;
  sessions: SessionListRow[];
  selected: Set<string>;
  busy: boolean;
  listDeleteLabel: string;
  listDeleteHint: string;
  toggleSelect: (id: string) => void;
  openSessionSafe: (id: string) => void;
  rowPreviewEnabled: boolean;
  scheduleRowPreview: (
    event: RowPreviewEventLike | null | undefined,
    session: RowPreviewSession,
    t: (key: string) => string,
    groupTitle: string | undefined,
    actionsText: string | undefined,
    delay?: number,
  ) => void;
  moveRowPreview: (event: RowPreviewEventLike | null | undefined) => void;
  hideRowPreview: () => void;
  rowPreviewPref: { delay?: number };
  run: (task: () => Promise<unknown>) => void;
  archiveSessions: (ids: string[]) => Promise<unknown> | void;
  unarchiveSessions: (ids: string[]) => Promise<unknown> | void;
  deleteSessionsFromList: (ids: string[]) => void;
  openExport: (session: SessionListRow, event: MouseEvent) => void;
  query: string;
  setQuery: (value: string) => void;
  sort: string;
  setSort: (value: string) => void;
  sortOpen: boolean;
  setSortOpen: (value: boolean | ((previous: boolean) => boolean)) => void;
  refresh: () => void;
  notifyNote: (target: Element | null | undefined, text: unknown) => void;
  searchBtnRef: { current: Element | null };
  searchOpen: boolean;
  closeSearch: () => void;
  openSearch: () => void;
  statsBtnRef: { current: Element | null };
  statsOpen: boolean;
  closeStats: () => void;
  openStats: () => void;
  qjKeys: string[];
  openAutoClean: () => void;
  autoCleanBadgeCount: number;
  sessionStatusFilter: string;
  setSessionStatusFilter: (value: string | ((current: string) => string)) => void;
  blankSessions: SessionListRow[];
  totalSize: number;
  openMergeExport: () => void;
  groups: SessionGroup[];
  groupKeyOf: (group: SessionGroup) => string;
  workspaceDisplayName: (group: SessionGroup) => string;
  openWorkspacePath: (path: string) => void;
  toggleGroupPath: (key: string) => void;
  visiblePaths: Set<string>;
  groupAllSelected: (group: SessionGroup) => boolean;
  selectMany: (ids: string[]) => void;
  unselectMany: (ids: string[]) => void;
  toggleGroupCollapsed: (key: string) => void;
  collapsedGroups: Set<string>;
  closingGroups: Set<string>;
  finishGroupClose: (key: string) => void;
  groupNodeRefs: { current: Map<string, HTMLElement> };
  openingGroupsRef: { current: Set<string> };
  groupTimersRef: { current: Map<string, ReturnType<typeof setTimeout>> };
}

/** 会话工具栏的排序选项，按显示顺序排列（文案走 t）。 */
export const SORT_OPTIONS = [
  { id: 'updated', key: 'sortUpdated' },
  { id: 'size', key: 'sortSize' },
  { id: 'title', key: 'sortTitle' },
];

/** 分组展开/收起的高度过渡时长（毫秒），与 sessions.css 的过渡保持一致。 */
export const GROUP_ANIM_MS = 280;

/** 会话管理页：工具栏加分组的会话列表，支持多选与批量处理、排序切换和分组展开收起。 */
export function SessionsTab(props: SessionsTabDeps) {
  const {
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
  } = props;

  /**
   * 行内动作的在途标记：归档/取消归档只让本行按钮短暂禁用。
   * 全局 busy 会让整屏按钮同时切到禁用态，点击时看起来像整页闪了一下。
   */
  const [rowPending, setRowPending] = React.useState({});
  const rowBusy = (id: string) => Boolean(rowPending[id]);
  const runRowAction = (id: string, task: () => unknown) => {
    setRowPending((prev: Record<string, boolean>) => ({ ...prev, [id]: true }));
    void Promise.resolve(task()).finally(() => {
      setRowPending((prev: Record<string, boolean>) => (prev[id] ? { ...prev, [id]: false } : prev));
    });
  };

  /**
   * 全局全选的作用范围：当前筛选（搜索词 + 全部/运行中/已归档/空会话）下可见的会话。
   * 分组只是把可见集合重新组织，收起的分组同样算在内，和分组自己的「全选」口径一致。
   */
  const visibleIds: string[] = React.useMemo(
    () => groups.reduce<string[]>((ids, group) => ids.concat(group.sessions.map((session) => session.id)), []),
    [groups],
  );
  const visibleSelectedCount = visibleIds.reduce((count, id) => count + (selected.has(id) ? 1 : 0), 0);
  const allVisibleSelected = visibleIds.length > 0 && visibleSelectedCount === visibleIds.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;

  const renderSessionRow = (session: SessionListRow, groupTitle = '') => {
    const checked = selected.has(session.id);
    const isArchived = Boolean(session.archived);
    const previewActions = [
      t('open'),
      isArchived ? t('unarchive') : t('archive'),
      listDeleteLabel,
      t('exportAction'),
    ].join(' / ');
    return React.createElement(
      'div',
      { key: session.id, className: cx('ss-row', checked && 'selected') },
      React.createElement('input', {
        type: 'checkbox',
        className: 'ss-check',
        checked,
        onChange: () => toggleSelect(session.id),
        'aria-label': session.title,
      }),
      React.createElement(
        'div',
        {
          className: 'ss-rowmain',
          onMouseEnter: rowPreviewEnabled
            ? (event: RowPreviewEventLike) => scheduleRowPreview(event, session, t, groupTitle, previewActions, rowPreviewPref.delay)
            : undefined,
          onMouseMove: moveRowPreview,
          onMouseLeave: hideRowPreview,
        },
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-rowtitle',
            onClick: () => openSessionSafe(session.id),
          },
          session.title || session.id,
        ),
        React.createElement(
          'div',
          { className: 'ss-rowmeta' },
          React.createElement('span', null, fmtWhen(session.updatedAt)),
          React.createElement('span', null, t('messagesN').replace('{n}', String(session.messageCount ?? 0))),
          React.createElement('span', null, fmtBytes(session.sizeBytes)),
          session.running ? React.createElement('span', { className: 'ss-badge running' }, t('running')) : null,
          isArchived ? React.createElement('span', { className: 'ss-badge archived' }, t('archived')) : null,
          session.blank ? React.createElement('span', { className: 'ss-badge blank' }, t('blank')) : null,
        ),
      ),
      React.createElement(
        'div',
        { className: 'ss-rowactions' },
        React.createElement(
          Tip,
          { text: t('openSessionHint') },
          React.createElement(
            'button',
            { type: 'button', className: 'ss-iconbtn', onClick: () => openSessionSafe(session.id) },
            t('open'),
          ),
        ),
        isArchived
          ? React.createElement(
              Tip,
              { text: t('unarchiveSessionHint') },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-iconbtn',
                  disabled: rowBusy(session.id),
                  onClick: () => runRowAction(session.id, () => unarchiveSessions([session.id])),
                },
                t('unarchive'),
              ),
            )
          : React.createElement(
              Tip,
              { text: t('archiveSessionHint') },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-iconbtn',
                  disabled: rowBusy(session.id),
                  onClick: () => runRowAction(session.id, () => archiveSessions([session.id])),
                },
                t('archive'),
              ),
            ),
        React.createElement(
          Tip,
          { text: session.running ? t('runningHint') : listDeleteHint },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-iconbtn',
              disabled: rowBusy(session.id) || session.running,
              onClick: () => deleteSessionsFromList([session.id]),
            },
            listDeleteLabel,
          ),
        ),
        React.createElement(
          Tip,
          { text: t('exportSessionHint') },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-iconbtn',
              disabled: rowBusy(session.id),
              onClick: (event: MouseEvent) => openExport(session, event),
            },
            t('exportAction'),
          ),
        ),
      ),
    );
  };

  return React.createElement(
    'div',
    null,
    React.createElement(
      'div',
      { className: 'ss-sessionhead' },
      React.createElement(
        'div',
        { className: 'ss-toolbar ss-sessiontoolbar' },
      React.createElement('input', {
        className: 'ss-input',
        type: 'search',
        placeholder: t('sessionsSearchPlaceholder'),
        value: query,
        onChange: (event: SessionsInputEventLike) => setQuery(event.target.value),
      }),
      React.createElement(
        'div',
        {
          className: 'ss-menuwrap',
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key === 'Escape') setSortOpen(false);
          },
        },
        React.createElement(
          Tip,
          { text: t('sortLabel') },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-menu-btn',
              'aria-haspopup': 'menu',
              'aria-expanded': sortOpen ? 'true' : 'false',
              onClick: () => setSortOpen((open) => !open),
            },
            t((SORT_OPTIONS.find((option) => option.id === sort) || SORT_OPTIONS[0])?.key ?? ''),
            React.createElement(ChevronDownIcon, { size: 14, className: 'ss-menu-chevron' }),
          ),
        ),
        sortOpen
          ? React.createElement('div', { className: 'ss-menu-backdrop', onMouseDown: () => setSortOpen(false) })
          : null,
        sortOpen
          ? React.createElement(
              'div',
              { className: 'ss-menu', role: 'menu' },
              SORT_OPTIONS.map((option) =>
                React.createElement(
                  'button',
                  {
                    key: option.id,
                    type: 'button',
                    role: 'menuitemradio',
                    'aria-checked': sort === option.id ? 'true' : 'false',
                    className: 'ss-menu-item',
                    onClick: () => {
                      setSort(option.id);
                      setSortOpen(false);
                    },
                  },
                  t(option.key),
                  sort === option.id
                    ? React.createElement(MenuCheckIcon, { size: 14, className: 'ss-menu-check' })
                    : null,
                ),
              ),
            )
          : null,
      ),
      React.createElement(
        'div',
        { className: 'ss-sessionactions' },
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-btn quiet ss-iconbtn',
            disabled: busy,
            'aria-label': t('refresh'),
            onClick: (event: MouseEvent) => {
              refresh();
              notifyNote(event.currentTarget as Element | null, t('refreshed'));
            },
          },
          React.createElement(RefreshIcon, { size: 14 }),
        ),
        React.createElement(
          Tip,
          { text: t('searchEntry') },
          React.createElement(
            'button',
            {
              type: 'button',
              ref: searchBtnRef,
              className: 'ss-btn quiet ss-iconbtn' + (searchOpen ? ' ss-activebtn' : ''),
              'aria-label': t('searchEntry'),
              'aria-expanded': searchOpen ? 'true' : 'false',
              onClick: () => {
                if (searchOpen) closeSearch();
                else openSearch();
              },
            },
            React.createElement(SearchIcon, { size: 15 }),
          ),
        ),
        React.createElement(
          Tip,
          { text: t('tabStats') },
          React.createElement(
            'button',
            {
              type: 'button',
              ref: statsBtnRef,
              className: 'ss-btn quiet ss-iconbtn' + (statsOpen ? ' ss-activebtn' : ''),
              'aria-label': t('tabStats'),
              'aria-expanded': statsOpen ? 'true' : 'false',
              onClick: () => {
                if (statsOpen) closeStats();
                else openStats();
              },
            },
            React.createElement(ChartIcon, { size: 15 }),
          ),
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-btn quiet ss-icontextbtn',
            title: t('quickJump')
              + (qjKeys.length > 0 ? ' (' + formatShortcutKeys(qjKeys) + ')' : '')
              + ' · '
              + t('quickJumpKeysHint'),
            onClick: () => {
              if (bridge && typeof bridge.quickJump === 'function') bridge.quickJump();
            },
          },
          React.createElement(JumpIcon, { size: 15 }),
          t('quickJump'),
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-btn quiet ss-icontextbtn',
            disabled: busy,
            onClick: openAutoClean,
          },
          React.createElement(SparklesIcon, { size: 15 }),
          t('autoClean'),
          autoCleanBadgeCount > 0
            ? React.createElement(
                'span',
                { className: 'ss-btnbadge' },
                autoCleanBadgeCount > 99 ? '99+' : String(autoCleanBadgeCount),
              )
            : null,
        ),
      ),
    ),
    React.createElement(
      'div',
      { className: 'ss-sessionfilters' },
      React.createElement(
        Tip,
        {
          text: t(allVisibleSelected ? 'clearVisibleHint' : 'selectVisibleHint'),
        },
        React.createElement(
          'label',
          { className: cx('ss-selall', allVisibleSelected && 'checked', visibleIds.length === 0 && 'disabled') },
          React.createElement('input', {
            type: 'checkbox',
            className: 'ss-check',
            checked: allVisibleSelected,
            disabled: visibleIds.length === 0,
            ref: (node: HTMLInputElement | null) => {
              // 半选态只能走 DOM 属性，React 不支持直接声明 indeterminate。
              if (node) node.indeterminate = someVisibleSelected;
            },
            onChange: () => {
              if (allVisibleSelected) unselectMany(visibleIds);
              else selectMany(visibleIds);
            },
            'aria-label': t(allVisibleSelected ? 'clearAll' : 'selectAll'),
          }),
          React.createElement('span', null, t(allVisibleSelected ? 'clearAll' : 'selectAll')),
        ),
      ),
      React.createElement(
        'div',
        { className: 'ss-scopefilter', role: 'group', 'aria-label': t('sessionFilterLabel') },
        ([
          ['all', t('scopeAll')],
          ['running', t('running')],
          ['archived', t('archived')],
          ['blank', t('blank')],
        ] as [string, string][]).map(([id, label]) =>
          React.createElement(
            'button',
            {
              key: id,
              type: 'button',
              className: cx('ss-chip', sessionStatusFilter === id && 'active'),
              'aria-pressed': sessionStatusFilter === id ? 'true' : 'false',
              onClick: () => setSessionStatusFilter((current) => (current === id ? 'all' : id)),
            },
            label,
          ),
        ),
      ),
      React.createElement(
        'div',
        { className: 'ss-sessionssummary ss-kpis' },
        selected.size > 0
          ? React.createElement(
              React.Fragment,
              null,
              React.createElement('b', null, t('selectedN').replace('{n}', String(selected.size))),
              // 体积与工作区数并到一段里用「·」连接：和未选中时的「共 N 个会话 · 体积」同一套节奏。
              React.createElement(
                'span',
                null,
                ' · ',
                fmtBytes(
                  sessions
                    .filter((session) => selected.has(session.id))
                    .reduce((sum, session) => sum + (Number(session.sizeBytes) || 0), 0),
                ),
                ' · ',
                t('workspacesN').replace(
                  '{n}',
                  String(
                    new Set(
                      sessions
                        .filter((session) => selected.has(session.id))
                        .map((session) => session.workspaceTitle || session.workspaceId || '')
                        .filter(Boolean),
                    ).size,
                  ),
                ),
              ),
              // 合并导出仅在勾选两个及以上会话时出现；单选导出走行内「导出」按钮，避免名不副实且绕开单会话格式。
              selected.size >= 2
                ? React.createElement(
                    Tip,
                    { text: t('exportMergeHint').replace('{n}', String(selected.size)) },
                    React.createElement('button', { type: 'button', className: 'ss-btn tiny', disabled: busy, onClick: openMergeExport }, t('exportMergeAction')),
                  )
                : null,
              React.createElement(
                Tip,
                { text: t('archiveSessionHint') },
                React.createElement('button', { type: 'button', className: 'ss-btn tiny', disabled: busy, onClick: () => archiveSessions([...selected]) }, t('archive')),
              ),
              React.createElement(
                Tip,
                {
                  text: sessions.some((session) => selected.has(session.id) && session.running)
                    ? t('runningHint')
                    : listDeleteHint,
                },
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'ss-btn tiny',
                    disabled: busy || sessions.some((session) => selected.has(session.id) && session.running),
                    onClick: () => deleteSessionsFromList([...selected]),
                  },
                  listDeleteLabel,
                ),
              ),
            )
          : (t('total')
              .replace('{n}', String(sessions.length))
              .replace('{size}', fmtBytes(totalSize))
            + (blankSessions.length > 0
              ? ' · ' + t('blank') + ' ' + String(blankSessions.length)
              : '')),
      ),
    ),
  ),
    React.createElement(
      'div',
      { className: 'ss-card ss-sessioncard' },
      groups.length === 0
        ? React.createElement('div', { className: 'ss-empty' }, sessions.length === 0 ? t('noSessions') : t('noVisibleSessions'))
        : groups.map((group) =>
            React.createElement(
              'div',
              { key: group.id, className: 'ss-group' },
              React.createElement(
                'div',
                { className: 'ss-grouphead' },
                React.createElement(
                  Tip,
                  { text: collapsedGroups.has(groupKeyOf(group)) ? t('expandGroup') : t('collapseGroup') },
                  React.createElement(
                    'button',
                    {
                      type: 'button',
                      className: 'ss-groupcollapse',
                      'aria-expanded': collapsedGroups.has(groupKeyOf(group)) ? 'false' : 'true',
                      onClick: () => toggleGroupCollapsed(groupKeyOf(group)),
                    },
                    React.createElement(ChevronDownIcon, {
                      size: 14,
                      className: cx('ss-groupcollapse-icon', collapsedGroups.has(groupKeyOf(group)) && 'collapsed'),
                    }),
                  ),
                ),
                React.createElement('b', null, workspaceDisplayName(group)),
                React.createElement('span', null, t('workspaceGroup').replace('{n}', String(group.sessions.length))),
                group.path
                  ? React.createElement(
                      'button',
                      { type: 'button', className: 'ss-chip', onClick: () => openWorkspacePath(String(group.path || '')) },
                      t('openPath'),
                    )
                  : null,
                group.path
                  ? React.createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'ss-chip',
                        onClick: () => toggleGroupPath(groupKeyOf(group)),
                      },
                      visiblePaths.has(groupKeyOf(group)) ? t('hidePath') : t('showPath'),
                    )
                  : null,
                group.path && visiblePaths.has(groupKeyOf(group))
                  ? React.createElement('span', { className: 'ss-wspath' }, group.path)
                  : null,
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'ss-chip',
                    style: { marginLeft: 'auto' },
                    onClick: () =>
                      groupAllSelected(group)
                        ? unselectMany(group.sessions.map((session) => session.id))
                        : selectMany(group.sessions.map((session) => session.id)),
                  },
                  t(groupAllSelected(group) ? 'clearAll' : 'selectAll'),
                ),
              ),
              (() => {
                const groupKey = groupKeyOf(group);
                const collapsed = collapsedGroups.has(groupKey);
                if (collapsed && !closingGroups.has(groupKey)) return null;
                return React.createElement(
                  'div',
                  {
                    className: 'ss-groupanim',
                    ref: (node: HTMLElement | null) => {
                      if (!node) {
                        groupNodeRefs.current.delete(groupKey);
                        return;
                      }
                      groupNodeRefs.current.set(groupKey, node);
                      if (openingGroupsRef.current.has(groupKey)) {
                        openingGroupsRef.current.delete(groupKey);
                        node.style.height = '0px';
                        void node.offsetHeight;
                        node.style.height = `${node.scrollHeight}px`;
                        groupTimersRef.current.set(groupKey, setTimeout(() => {
                          groupTimersRef.current.delete(groupKey);
                          if (groupNodeRefs.current.get(groupKey) === node && node.style) node.style.height = '';
                        }, GROUP_ANIM_MS + 400));
                      }
                    },
                    onTransitionEnd: (event: SessionsTransitionEventLike) => {
                      if (!event || event.target !== event.currentTarget || event.propertyName !== 'height') return;
                      if (closingGroups.has(groupKey)) finishGroupClose(groupKey);
                      else {
                        const node = event.currentTarget;
                        if (node && node.style) node.style.height = '';
                      }
                    },
                  },
                  group.sessions.map((session) => renderSessionRow(session, group.title)),
                );
              })(),
            ),
          ),
    ),
  );
}
