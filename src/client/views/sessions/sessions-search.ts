/**
 * 内容搜索抽屉的正文：关键词输入、工作区/时间/角色筛选、扫描状态、按会话分组的结果与空态。
 *
 * 原先是 MainPanel 内部的 searchGroups / searchMetaText / highlightSearch / renderSearchBody，
 * 靠闭包拿 state 与动作；搬成组件后由 MainPanel 传 props。
 */
import { React } from '../../core/react.js';
import { cx, fmtStamp, workspaceName } from '../../core/format.js';
import { MenuSelect } from '../../ui/primitives.js';
import { CloseIcon, SearchIcon } from '../../ui/icons.js';
import type { SessionListRow } from './sessions-tab.js';

/** 一条内容命中：宿主返回的字段，只保证 sessionId 是字符串；role 为 title 表示命中会话标题。 */
export interface SessionSearchMatch {
  sessionId?: unknown;
  snippet?: string;
  role?: string;
}

/** 按会话归组后的一组命中。 */
export interface SessionSearchGroup {
  sessionId: string;
  matches: SessionSearchMatch[];
  session: SessionListRow | null;
}

/** 搜索框输入事件只取 value。 */
export interface SearchInputEventLike {
  target: { value: string };
}

/** 把扁平命中按会话归组，附带匹配到的会话对象（找不到时为 null）。 */
export function buildSearchGroups(
  matches: SessionSearchMatch[],
  sessions: SessionListRow[],
): SessionSearchGroup[] {
  if (matches.length === 0) return [];
  const bySession = new Map<string, SessionSearchMatch[]>();
  for (const match of matches) {
    if (!match || typeof match.sessionId !== 'string') continue;
    if (!bySession.has(match.sessionId)) bySession.set(match.sessionId, []);
    const bucket = bySession.get(match.sessionId);
    if (bucket) bucket.push(match);
  }
  return Array.from(bySession.entries()).map(([sessionId, groupMatches]) => ({
    sessionId,
    matches: groupMatches,
    session: sessions.find((session) => session.id === sessionId) || null,
  }));
}

/** 会话组头部的「工作区 · 时间 · 命中数」摘要。 */
export function searchMetaText(
  t: (key: string) => string,
  session: SessionListRow | null,
  count: number,
): string {
  const workspace = session ? workspaceName(t, session.workspaceTitle, session.workspaceId) : '';
  const time = session ? fmtStamp(session.updatedAt) : '';
  return t('searchSessionMeta')
    .replace('{workspace}', workspace)
    .replace('{time}', time)
    .replace('{n}', String(count));
}

/** 把命中的关键词包成 <mark>，未命中部分原样返回。 */
export function highlightSearch(text: unknown, query: unknown): unknown {
  const needle = String(query || '').trim();
  if (!needle) return text;
  const lower = String(text).toLowerCase();
  const target = needle.toLowerCase();
  const parts: unknown[] = [];
  let cursor = 0;
  let at = lower.indexOf(target);
  let key = 0;
  while (at !== -1) {
    if (at > cursor) parts.push(String(text).slice(cursor, at));
    parts.push(React.createElement('mark', { key: key++ }, String(text).slice(at, at + needle.length)));
    cursor = at + needle.length;
    at = lower.indexOf(target, cursor);
  }
  if (cursor < String(text).length) parts.push(String(text).slice(cursor));
  return parts;
}

/** 内容搜索抽屉从面板拿到的全部依赖。 */
export interface SearchBodyDeps {
  t: (key: string) => string;
  sessions: SessionListRow[];
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  runSearch: () => unknown;
  searchBusy: boolean;
  searchWorkspace: string;
  setSearchWorkspace: (value: string) => void;
  searchDays: number;
  setSearchDays: (days: number) => void;
  searchRoles: string;
  setSearchRoles: (value: string) => void;
  searchScanned: number;
  cancelSearch: () => void;
  searchTouched: boolean;
  searchMatches: SessionSearchMatch[];
  searchTruncated: boolean;
  closeSearch: () => void;
  openSessionSafe: (id: string) => void;
}

/** 内容搜索区：查询词、工作区、时间范围与角色筛选，结果按会话分组，可点开命中的会话。 */
export function SearchBody(props: SearchBodyDeps) {
  const {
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
  } = props;
  const workspaceOptions = (() => {
    const map = new Map<string, string>();
    for (const session of sessions) {
      const id = session && session.workspaceId;
      if (!id) continue;
      if (!map.has(id)) map.set(id, workspaceName(t, session.workspaceTitle, id));
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  })();
  const groups = buildSearchGroups(searchMatches, sessions);
  return React.createElement(
    'div',
    { className: 'ss-searchbox' },
    React.createElement(
      'div',
      { className: 'ss-searchrow' },
      React.createElement(SearchIcon, { size: 14 }),
      React.createElement('input', {
        value: searchQuery,
        placeholder: t('searchPlaceholder'),
        'aria-label': t('searchTitle'),
        autoFocus: true,
        onChange: (event: SearchInputEventLike) => setSearchQuery(event.target.value),
        onKeyDown: (event: KeyboardEvent) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void runSearch();
          }
        },
      }),
      searchBusy
        ? React.createElement('span', { className: 'spinner', 'aria-hidden': 'true' })
        : searchQuery
          ? React.createElement(
              'button',
              {
                type: 'button',
                className: 'ss-searchclear',
                'aria-label': t('searchClear'),
                onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
                onClick: () => setSearchQuery(''),
              },
              React.createElement(CloseIcon, { size: 15 }),
            )
          : null,
    ),
    React.createElement(
      'div',
      { className: 'ss-searchfilters' },
      React.createElement(MenuSelect, {
        value: searchWorkspace,
        options: [{ id: 'all', label: t('statsWorkspaceAll') }].concat(
          workspaceOptions.map((option) => ({ id: option.id, label: option.title })),
        ),
        onChange: setSearchWorkspace,
        ariaLabel: t('statsWorkspace'),
      }),
      ...[
        { days: 0, label: t('searchAllTime') },
        { days: 7, label: t('searchTime7') },
        { days: 30, label: t('searchTime30') },
      ].map((option) =>
        React.createElement(
          'button',
          {
            key: option.days,
            type: 'button',
            className: cx('ss-searchchip', searchDays === option.days && 'active'),
            onClick: () => setSearchDays(option.days),
          },
          option.label,
        ),
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className: cx('ss-searchchip', searchRoles === 'user' && 'active'),
          title: t('searchRolesUser'),
          onClick: () => setSearchRoles(searchRoles === 'user' ? 'all' : 'user'),
        },
        t('searchRolesUser'),
      ),
    ),
    React.createElement('div', { className: 'ss-searchhint' }, t('searchHint')),
    searchBusy
      ? React.createElement(
          'div',
          { className: 'ss-searchstatus' },
          React.createElement('span', { className: 'spinner', 'aria-hidden': 'true' }),
          t('searchScanning'),
          searchScanned > 0 ? ' · ' + t('searchScanned').replace('{n}', String(searchScanned)) : '',
          React.createElement(
            'button',
            { type: 'button', className: 'ss-btn quiet', onClick: cancelSearch },
            t('cancel'),
          ),
        )
      : null,
    searchTouched && !searchBusy
      ? React.createElement(
          'div',
          { className: 'ss-searchsummary' },
          React.createElement(
            'span',
            null,
            t('searchSummary')
              .replace('{n}', String(searchMatches.length))
              .replace('{m}', String(groups.length)),
          ),
          searchScanned > 0
            ? React.createElement('span', null, t('searchScanned').replace('{n}', String(searchScanned)))
            : null,
          searchTruncated
            ? React.createElement('div', { className: 'ss-searchtruncated' }, t('searchTruncated'))
            : null,
        )
      : null,
    searchTouched && !searchBusy && groups.length > 0
      ? React.createElement(
          'div',
          { className: 'ss-searchgroups' },
          ...groups.map((group) =>
            React.createElement(
              'div',
              { className: 'ss-searchgroup', key: group.sessionId },
              React.createElement(
                'div',
                { className: 'ss-searchgrouphead' },
                React.createElement('span', { className: 'dot', 'aria-hidden': 'true' }),
                React.createElement(
                  'span',
                  { className: 't' },
                  group.session ? group.session.title || group.session.id : group.sessionId,
                ),
                React.createElement(
                  'span',
                  { className: 'meta' },
                  searchMetaText(t, group.session, group.matches.length),
                ),
              ),
              React.createElement(
                'div',
                { className: 'ss-searchhits' },
                ...group.matches.map((match: SessionSearchMatch, index: number) =>
                  React.createElement(
                    'div',
                    {
                      className: 'ss-searchhit',
                      key: index,
                      role: 'button',
                      tabIndex: 0,
                      onClick: group.session
                        ? () => {
                            closeSearch();
                            openSessionSafe(group.sessionId);
                          }
                        : undefined,
                      onKeyDown: group.session
                        ? (event: KeyboardEvent) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              closeSearch();
                              openSessionSafe(group.sessionId);
                            }
                          }
                        : undefined,
                    },
                    React.createElement(
                      'span',
                      {
                        className:
                          'role ' +
                          (match.role === 'title' ? 'title' : match.role === 'user' ? 'user' : 'assistant'),
                      },
                      match.role === 'title'
                        ? t('searchRoleTitle')
                        : match.role === 'user'
                          ? t('searchRoleUser')
                          : t('searchRoleAssistant'),
                    ),
                    React.createElement('span', { className: 'txt' }, highlightSearch(match.snippet, searchQuery)),
                  ),
                ),
              ),
            ),
          ),
        )
      : null,
    searchTouched && !searchBusy && groups.length === 0
      ? React.createElement(
          'div',
          { className: 'ss-searchempty' },
          React.createElement('h4', null, t('searchEmpty')),
          React.createElement('div', null, t('searchEmptyHint')),
        )
      : null,
    React.createElement(
      'div',
      { className: 'ss-searchfoot' },
      React.createElement('span', null, t('searchFoot')),
      React.createElement('span', { className: 'right' }, t('searchEscHint')),
    ),
  );
}
