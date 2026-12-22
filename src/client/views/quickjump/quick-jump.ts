/**
 * 快速跳转面板（命令面板）：纯 DOM 实现——插件 bundle 里没有 react-dom，所以不走 React。
 *
 * 原先是 client.js 顶层的 createQuickJump 工厂；行模型（MRU、分类、动作行、结果过滤）
 * 已拆到 quick-jump-model.ts，这里只保留 DOM 结构与键盘交互。
 */
import { formatShortcutKeys } from '../../core/shortcut.js';
import { workspaceName } from '../../core/format.js';
import { SEARCH_DEBOUNCE_MS } from '../../core/timing.js';
import { showGlobalToast } from '../../ui/global-toast.js';
import { closeIconMarkup } from '../../ui/icons.js';
import type { ToastTone } from '../../ui/primitives.js';
import { clearNotifyLog } from '../notify/notify-policy.js';
import { loadBootstrap } from '../../state/bridge.js';
import type { KeeperBridge } from '../../state/bridge.js';
import { PANEL_ID } from '../../../shared/constants.js';
import type { Bootstrap, BootstrapWorkspace } from '../../../types/api-types.js';
import { buildActions, chipOptions, filterRows, kindLabel, touchMru } from './quick-jump-model.js';
import type {
  QuickJumpActionRow,
  QuickJumpContentRow,
  QuickJumpFilterContext,
  QuickJumpPluginRow,
  QuickJumpRow,
  QuickJumpSessionRow,
  QuickJumpSettingRow,
  QuickJumpTranslate,
  QuickJumpTrashRow,
} from './quick-jump-model.js';

/** 快速跳转面板的注册 id，宿主按这个 id 唤起。 */
export const QUICK_JUMP_ID = 'dsh-omni-keeper.quickJump';

/** 快速跳转用到的宿主桥：api 返回体随 method 变化，逐处断言交给调用点。 */
export interface QuickJumpBridge extends Omit<KeeperBridge, 'api'> {
  api: (method: string, payload?: Record<string, unknown>) => Promise<any>;
  openPanel: (panelId: string) => boolean;
  openSettings?: () => void;
  openSettingsSection?: (sectionId: string) => void;
  openSession: (sessionId: string) => unknown;
  setPendingTab?: (payload: Record<string, unknown>) => void;
  copyText: (text: string) => unknown;
  listPanels?: () => Array<{ id?: string; label?: string; registrant?: string; module?: string }> | null;
  listSettingsSections?: () => Array<{ id?: string; label?: string }> | null;
}

/** 打开插件面板：先用宿主的 openPanel，失败时交给 fallback 走面板内跳转。 */
export function openPluginTarget(
  bridge: QuickJumpBridge,
  panelId: unknown,
  close: (() => void) | null | undefined,
  fallback: ((target: string) => void) | null | undefined,
): boolean {
  const target = String(panelId || '');
  if (typeof close === 'function') close();
  let opened = false;
  if (target && bridge && typeof bridge.openPanel === 'function') {
    try {
      opened = bridge.openPanel(target) === true;
    } catch {
      opened = false;
    }
  }
  if (!opened && typeof fallback === 'function') fallback(target);
  return opened;
}

/** 创建快速跳转弹窗：输入即筛会话、工作区、动作、回收站、插件与设置分区，回车执行、Esc 关闭。 */
export function createQuickJump(bridge: QuickJumpBridge, t: QuickJumpTranslate) {
  let root: HTMLElement | null = null;
  let input: HTMLInputElement | null = null;
  let list: HTMLElement | null = null;
  let panelEl: HTMLElement | null = null;
  let rows: QuickJumpRow[] = [];
  let active = 0;
  let sessions: QuickJumpSessionRow[] = [];
  let workspaces: BootstrapWorkspace[] = [];
  let actions: QuickJumpActionRow[] = [];
  let trashes: QuickJumpTrashRow[] = [];
  let plugins: QuickJumpPluginRow[] = [];
  let settingsSections: QuickJumpSettingRow[] = [];
  let dataDir = '';
  let chip = 'all';
  let limit = 12;
  let loadingTimer: ReturnType<typeof setTimeout> | null = null;
  let chipsEl: HTMLElement | null = null;
  let confirmOpen = false;
  let contentRows: QuickJumpContentRow[] = [];
  let contentBusy = false;
  let contentScanned = 0;
  let contentQuery = '';
  let contentSeq = 0;
  let contentTimer: ReturnType<typeof setTimeout> | null = null;
  const PAGE = 12;
  const STEP = 10;

  /** 取一份当前状态给 filterRows：行数据都在闭包里，按需组装。 */
  function filterContext(): QuickJumpFilterContext {
    return { chip, actions, settingsSections, plugins, workspaces, sessions, trashes, contentRows, openPanelTab };
  }

  function renderChips() {
    if (!chipsEl) return;
    chipsEl.textContent = '';
    for (const option of chipOptions(t)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `ss-qj-chip${chip === option.id ? ' on' : ''}`;
      button.textContent = option.label;
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => setChip(option.id));
      chipsEl.append(button);
    }
  }

  function setChip(next: string) {
    chip = next;
    limit = PAGE;
    active = 0;
    if (panelEl) panelEl.style.height = '';
    if (input) input.value = '';
    scheduleContentSearch('');
    rows = filterRows('', filterContext());
    renderChips();
    paint();
    if (input) input.focus();
  }

  function loadMore() {
    if (loadingTimer || limit >= rows.length) return;
    const snapshot = rows;
    loadingTimer = setTimeout(() => {
      loadingTimer = null;
      if (!list || rows !== snapshot) return;
      const previous = limit;
      limit = Math.min(rows.length, limit + STEP);
      const loadingRow = Array.from(list.children).find((child) => child && child.className === 'ss-qj-loading');
      if (loadingRow) loadingRow.remove();
      for (let index = previous; index < limit; index += 1) {
        const row = rows[index];
        if (row) appendRow(row, index);
      }
    }, 180);
    showLoadingRow();
  }

  function onScroll() {
    if (!list || loadingTimer) return;
    if (list.clientHeight <= 0) return;
    if (list.scrollHeight <= list.clientHeight + 8) return;
    if (list.scrollTop + list.clientHeight < list.scrollHeight - 48) return;
    loadMore();
  }

  function onWheel(event: WheelEvent) {
    if (!list || loadingTimer || limit >= rows.length) return;
    if (event.deltaY <= 0) return;
    const noScrollbar = list.scrollHeight <= list.clientHeight + 8;
    const atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
    if (!noScrollbar && !atBottom) return;
    event.preventDefault();
    loadMore();
  }

  function close() {
    if (!root) return;
    document.removeEventListener('keydown', onKeyDown, true);
    if (loadingTimer) clearTimeout(loadingTimer);
    loadingTimer = null;
    if (contentTimer) clearTimeout(contentTimer);
    contentTimer = null;
    contentSeq += 1;
    contentRows = [];
    contentBusy = false;
    contentScanned = 0;
    contentQuery = '';
    chipsEl = null;
    chip = 'all';
    limit = PAGE;
    active = 0;
    root.remove();
    root = null;
    input = null;
    list = null;
    panelEl = null;
    rows = [];
  }

  function openPanelTab(tab: string, extra?: Record<string, unknown>) {
    close();
    const payload = { tab, ...(extra || {}) };
    if (typeof bridge.setPendingTab === 'function') bridge.setPendingTab(payload);
    try {
      bridge.openPanel(PANEL_ID);
      window.dispatchEvent(
        new CustomEvent('dsh-omni-keeper:switch-tab', { detail: payload }),
      );
    } catch {
      /* 尽力而为 */
    }
  }

  function notify(text: unknown, tone?: ToastTone | null) {
    showGlobalToast(text, tone);
  }

  function bellIconNode(size: number) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of [
      'M18 8.6a6 6 0 0 0-12 0c0 3.4-.7 5.5-1.4 6.6a1 1 0 0 0 .9 1.5h13a1 1 0 0 0 .9-1.5c-.7-1.1-1.4-3.2-1.4-6.6Z',
      'M10.3 21a2 2 0 0 0 3.4 0',
    ]) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  function askClearNotifyHistory() {
    if (confirmOpen) return;
    const overlay = document.createElement('div');
    // 确认框永远开在快速跳转面板之上，面板已有遮罩，这里只拦截点击、不再铺第二层。
    overlay.className = 'ss-overlay ss-overlay-flat';
    overlay.style.zIndex = '1350';
    overlay.setAttribute('role', 'presentation');
    const modal = document.createElement('div');
    modal.className = 'ss-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', t('confirmClearNotifyTitle'));
    const heading = document.createElement('h3');
    heading.className = 'ss-modaltitle-withicon';
    const badge = document.createElement('span');
    badge.className = 'ss-modalicon-badge';
    badge.append(bellIconNode(16));
    heading.append(badge, document.createTextNode(t('confirmClearNotifyTitle')));
    const body = document.createElement('p');
    body.textContent = t('confirmClearNotifyBody');
    const foot = document.createElement('div');
    foot.className = 'ss-modalfoot';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'ss-btn';
    cancel.textContent = t('cancel');
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'ss-btn primary';
    confirm.textContent = t('confirmClearNotifyAction');
    const dismiss = () => {
      confirmOpen = false;
      document.removeEventListener('keydown', onConfirmKey, true);
      overlay.remove();
      if (input && typeof input.focus === 'function') input.focus();
    };
    const onConfirmKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    };
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) dismiss();
    });
    cancel.addEventListener('click', dismiss);
    confirm.addEventListener('click', () => {
      dismiss();
      clearNotifyLog();
      notify(t('quickJumpHistoryCleared'));
    });
    foot.append(cancel, confirm);
    modal.append(heading, body, foot);
    overlay.append(modal);
    document.body.append(overlay);
    confirmOpen = true;
    document.addEventListener('keydown', onConfirmKey, true);
    cancel.focus();
  }

  function copySessionId(sessionId: unknown) {
    const id = String(sessionId ?? '');
    if (!id) return;
    Promise.resolve()
      .then(() => bridge.copyText(id))
      .then(() => notify(t('quickJumpCopied')))
      .catch(() => notify(t('quickJumpCopied')));
  }

  async function restoreTrashRow(row: QuickJumpTrashRow) {
    try {
      const result = await bridge.api('restoreSessions', { sessionIds: [row.id] });
      const failure = Array.isArray(result?.errors) ? result.errors[0] : null;
      if (failure) throw new Error(failure.message || failure.code || 'restore failed');
      try {
        window.dispatchEvent(new CustomEvent('dsh-omni-keeper:refresh'));
      } catch {
        /* 尽力而为 */
      }
      notify(t('quickJumpRestored').replace('{name}', row.title));
    } catch (error) {
      const reason = (error as { message?: unknown } | null)?.message;
      notify(t('quickJumpRestoreFailed').replace('{message}', String(reason ?? error)), 'error');
    }
  }

  async function openDataDirectory() {
    try {
      if (!dataDir) throw new Error(t('quickJumpOpenDataDirFailed'));
      const value = await bridge.api('openWorkspacePath', { path: dataDir });
      if (!value || value.opened !== true) throw new Error(t('quickJumpOpenDataDirFailed'));
    } catch {
      notify(t('quickJumpOpenDataDirFailed'), 'error');
    }
  }

  function scheduleContentSearch(value: unknown) {
    const query = String(value ?? '').trim();
    if (contentTimer) {
      clearTimeout(contentTimer);
      contentTimer = null;
    }
    contentSeq += 1;
    const seq = contentSeq;
    if (query.length < 2) {
      contentRows = [];
      contentBusy = false;
      contentScanned = 0;
      contentQuery = '';
      return;
    }
    contentQuery = query;
    // 键入阶段只丢弃旧结果、不亮「正在搜索」：停手满防抖才置 busy 并发请求，避免每按一键都像在搜。
    contentRows = [];
    contentBusy = false;
    contentScanned = 0;
    contentTimer = setTimeout(() => {
      contentTimer = null;
      contentBusy = true;
      rows = filterRows(input ? input.value : '', filterContext());
      paint();
      const sessionIds = sessions.map((row) => row.id).slice(0, 500);
      let request: Promise<any>;
      try {
        request = Promise.resolve(bridge.api('searchSessions', { query, roles: 'all', sessionIds }));
      } catch (error) {
        request = Promise.reject(error);
      }
      request
        .then((result) => {
          if (seq !== contentSeq || !root) return;
          const titleById = new Map<string, QuickJumpSessionRow>();
          for (const row of sessions) titleById.set(row.id, row);
          /* api 的返回体随 method 变化，这里只按约定字段取。 */
          const matches: any[] = Array.isArray(result?.matches) ? result.matches : [];
          contentScanned = Number(result?.scanned) || 0;
          contentRows = matches
            .slice(0, 12)
            .map((match: any, index: number): QuickJumpContentRow => {
              const sessionId = String(match?.sessionId ?? '');
              const session = titleById.get(sessionId);
              const role = match?.role === 'user'
                ? t('quickJumpRoleUser')
                : match?.role === 'title'
                  ? t('quickJumpRoleTitle')
                  : t('quickJumpRoleAssistant');
              return {
                kind: 'content',
                id: `content:${sessionId}:${index}`,
                sessionId,
                snippet: String(match?.snippet ?? '').trim(),
                role,
                title: String(session?.title || sessionId),
                workspaceTitle: String(session?.workspaceTitle || ''),
              };
            })
            .filter((row) => row.sessionId !== '' && row.snippet !== '');
        })
        .catch(() => {
          if (seq !== contentSeq || !root) return;
          contentScanned = 0;
          contentRows = [];
        })
        .then(() => {
          if (seq !== contentSeq || !root) return;
          contentBusy = false;
          rows = filterRows(input ? input.value : '', filterContext());
          active = Math.max(0, Math.min(active, rows.length - 1));
          paint();
        });
    }, SEARCH_DEBOUNCE_MS);
  }

  function appendHighlighted(container: HTMLElement, text: unknown, query: unknown) {
    const value = String(text ?? '');
    const needle = String(query ?? '').trim();
    if (!needle) {
      container.append(document.createTextNode(value));
      return;
    }
    const haystack = value.toLowerCase();
    const target = needle.toLowerCase();
    let start = 0;
    let index = haystack.indexOf(target);
    if (index < 0) {
      container.append(document.createTextNode(value));
      return;
    }
    while (index >= 0) {
      if (index > start) container.append(document.createTextNode(value.slice(start, index)));
      const mark = document.createElement('mark');
      mark.textContent = value.slice(index, index + target.length);
      container.append(mark);
      start = index + target.length;
      index = haystack.indexOf(target, start);
    }
    if (start < value.length) container.append(document.createTextNode(value.slice(start)));
  }

  function appendRow(row: QuickJumpRow, index: number) {
    const host = list;
    if (!host) return;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `ss-qj-item${index === active ? ' active' : ''}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', index === active ? 'true' : 'false');
    const kind = document.createElement('span');
    kind.className = 'ss-qj-kind';
    kind.textContent = kindLabel(row, t);
    const label = document.createElement('span');
    label.className = 'ss-qj-label';
    const query = String((input && input.value) || '').trim();
    if (row.kind === 'content') {
      appendHighlighted(label, row.snippet, query);
    } else if (row.kind === 'session' || row.kind === 'trash') {
      appendHighlighted(label, row.title, query);
    } else {
      label.textContent = row.kind === 'action' ? row.label : row.title;
    }
    item.append(kind, label);
    if (row.kind === 'content' && row.role) {
      const role = document.createElement('span');
      const userLabel = t('quickJumpRoleUser');
      const titleLabel = t('quickJumpRoleTitle');
      const tone = row.role === userLabel ? 'user' : row.role === titleLabel ? 'title' : 'assistant';
      role.className = `ss-qj-role ${tone}`;
      role.textContent = row.role;
      item.append(role);
    }
    const metaParts = [];
    if (row.kind === 'session') {
      if (row.archived) metaParts.push(t('quickJumpArchived'));
      if (row.parentSession) metaParts.push(t('quickJumpSubagent'));
      if (row.workspaceTitle) metaParts.push(workspaceName(t, row.workspaceTitle));
    } else if (row.kind === 'content') {
      if (row.title) metaParts.push(row.title);
      if (row.workspaceTitle) metaParts.push(workspaceName(t, row.workspaceTitle));
    } else if (row.kind === 'trash') {
      metaParts.push(t('quickJumpGroupTrash'));
      if (row.workspaceTitle) metaParts.push(workspaceName(t, row.workspaceTitle));
    } else if (row.kind === 'plugin') {
      // 内置 bundle 的 registrant 只是压缩变量名（如 `Nv`），优先显示真实包名。
      metaParts.push(row.module || row.registrant || row.panelId);
    }
    if (metaParts.length > 0) {
      const meta = document.createElement('span');
      meta.className = 'ss-qj-meta';
      meta.textContent = metaParts.join(' · ');
      item.append(meta);
    }
    if (row.kind === 'session') {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'ss-qj-copy';
      copy.textContent = 'ID';
      copy.title = t('quickJumpCopyId');
      copy.addEventListener('mousedown', (event) => event.stopPropagation());
      copy.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        copySessionId(row.id);
      });
      item.append(copy);
    }
    item.addEventListener('mouseenter', () => {
      active = index;
      Array.from(host.children).forEach((child, childIndex) => {
        if (child instanceof HTMLElement) child.classList.toggle('active', childIndex === index);
      });
    });
    item.addEventListener('click', () => runRow(row));
    host.append(item);
  }

  function showLoadingRow() {
    if (!list) return;
    if (Array.from(list.children).some((child) => child && child.className === 'ss-qj-loading')) return;
    const more = document.createElement('div');
    more.className = 'ss-qj-loading';
    more.textContent = t('quickJumpLoading');
    list.append(more);
  }

  function lockPanelHeight() {
    if (!panelEl || !list) return;
    if (panelEl.style.height) return;
    if (limit !== PAGE || rows.length <= limit) return;
    const height = panelEl.offsetHeight;
    if (height > 0) panelEl.style.height = `${height}px`;
  }

  function appendContentLoading() {
    if (!list) return;
    const row = document.createElement('div');
    row.className = 'ss-qj-loading ss-qj-loading-content';
    const spin = document.createElement('span');
    spin.className = 'ss-qj-spinner';
    spin.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = t('quickJumpSearching')
      + (contentScanned > 0
        ? ' · ' + t('quickJumpScanned').replace('{n}', String(contentScanned))
        : '');
    row.append(spin, text);
    list.append(row);
  }

  function paint() {
    if (!list) return;
    const scrollTop = list.scrollTop;
    list.textContent = '';
    // 防抖等待期（contentTimer 未到点）先不报空，避免每按一键就闪「没有匹配结果」。
    if (rows.length === 0 && !contentBusy && !contentTimer) {
      const empty = document.createElement('div');
      empty.className = 'ss-qj-empty';
      empty.textContent = t('quickJumpEmpty');
      list.append(empty);
      lockPanelHeight();
      return;
    }
    rows.slice(0, limit).forEach((row, index) => appendRow(row, index));
    if (contentBusy) appendContentLoading();
    // 第一页就把整个面板高度固定住，后续加载更多行时在列表内部滚动，
    // 而不是把面板撑高。
    lockPanelHeight();
    if (loadingTimer && rows.length > limit) showLoadingRow();
    list.scrollTop = scrollTop;
  }

  function runRow(row: QuickJumpRow | undefined) {
    if (!row) return;
    touchMru(row.id);
    if (row.kind === 'content') {
      close();
      Promise.resolve(bridge.openSession(row.sessionId)).catch(() => {});
      return;
    }
    if (row.kind === 'session') {
      close();
      Promise.resolve(bridge.openSession(row.id)).catch(() => {});
      return;
    }
    if (row.kind === 'trash') {
      close();
      void restoreTrashRow(row);
      return;
    }
    if (row.kind === 'plugin') {
      openPluginTarget(bridge, row.panelId, close, (target) => openPanelTab('panels', { panelQuery: target }));
      return;
    }
    if (row.kind === 'setting') {
      close();
      try {
        if (typeof bridge.openSettingsSection === 'function') bridge.openSettingsSection(row.sectionId);
      } catch {
        /* ignore */
      }
      return;
    }
    row.run();
  }

  function move(delta: number) {
    const visibleCount = Math.min(limit, rows.length);
    if (visibleCount === 0) return;
    active = (active + delta + visibleCount) % visibleCount;
    paint();
    const current = list && list.children[active];
    if (current && typeof current.scrollIntoView === 'function') current.scrollIntoView({ block: 'nearest' });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!root || confirmOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      move(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      move(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      runRow(rows[active]);
    }
  }

  function onInput() {
    active = 0;
    limit = PAGE;
    if (panelEl) panelEl.style.height = '';
    const value = input ? input.value : '';
    scheduleContentSearch(value);
    rows = filterRows(value, filterContext());
    paint();
  }

  async function reload(force?: boolean) {
    let boot: Bootstrap | null = null;
    try {
      boot = await loadBootstrap(bridge, { force });
    } catch {
      boot = null;
    }
    const workspaceList: BootstrapWorkspace[] = boot && Array.isArray(boot.workspaces) ? boot.workspaces : [];
    const sessionList: QuickJumpSessionRow[] = [];
    for (const workspace of workspaceList) {
      for (const session of workspace?.sessions ?? []) {
        if (!session?.id) continue;
        sessionList.push({
          kind: 'session',
          id: session.id,
          title: String(session.title || session.id),
          workspaceId: String(workspace.id ?? ''),
          workspaceTitle: String(workspace.title || workspace.path || workspace.id || ''),
          updatedAt: Number(session.updatedAt) || 0,
          running: session.running === true,
          archived: session.archived === true,
          origin: String(session.origin || ''),
          parentSession: String(session.parentSession || ''),
        });
      }
    }
    sessionList.sort((left, right) => right.updatedAt - left.updatedAt);
    const trashList: QuickJumpTrashRow[] = (boot && Array.isArray(boot.trash) ? boot.trash : [])
      .map((entry): QuickJumpTrashRow => ({
        kind: 'trash',
        id: String(entry?.sessionId ?? ''),
        title: String(entry?.title || entry?.sessionId || ''),
        workspaceTitle: String(entry?.workspaceTitle || ''),
        deletedAt: Number(entry?.deletedAt) || 0,
      }))
      .filter((row) => row.id !== '');
    let pluginList: QuickJumpPluginRow[] = [];
    try {
      const panels = typeof bridge?.listPanels === 'function' ? bridge.listPanels() : [];
      pluginList = (panels ?? [])
        .filter((panel) => panel && panel.id && panel.id !== PANEL_ID)
        .map((panel): QuickJumpPluginRow => ({
          kind: 'plugin',
          id: `plugin:${panel.id}`,
          title: String(panel.label || panel.id),
          panelId: String(panel.id ?? ''),
          registrant: String(panel.registrant || ''),
          module: String(panel.module || ''),
        }))
        .sort(
          (left, right) =>
            (left.module || left.registrant).localeCompare(right.module || right.registrant) ||
            left.title.localeCompare(right.title),
        );
    } catch {
      pluginList = [];
    }
    dataDir = String(boot?.paths?.dataDir ?? '');
    let sectionList: QuickJumpSettingRow[] = [];
    try {
      const sections = typeof bridge?.listSettingsSections === 'function' ? bridge.listSettingsSections() : [];
      sectionList = (Array.isArray(sections) ? sections : [])
        .filter((section) => section && section.id)
        .map((section) => ({
          kind: 'setting',
          id: `setting:${section.id}`,
          title: String(section.label || section.id),
          sectionId: String(section.id),
        }));
    } catch {
      sectionList = [];
    }
    workspaces = workspaceList;
    sessions = sessionList;
    trashes = trashList;
    plugins = pluginList;
    settingsSections = sectionList;
    actions = buildActions(t, { close, bridge, notify, askClearNotifyHistory, openDataDirectory, reload, openPanelTab });
    if (input) {
      scheduleContentSearch(input.value);
      rows = filterRows(input.value, filterContext());
      paint();
    }
  }

  async function open() {
    if (root) {
      close();
      return;
    }
    if (contentTimer) clearTimeout(contentTimer);
    contentTimer = null;
    contentSeq += 1;
    contentRows = [];
    contentBusy = false;
    contentScanned = 0;
    contentQuery = '';
    const overlay = document.createElement('div');
    overlay.className = 'ss-qj-overlay';
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) close();
    });
    const panel = document.createElement('div');
    panel.className = 'ss-qj-panel';
    panelEl = panel;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', t('quickJumpTitle'));
    const head = document.createElement('div');
    head.className = 'ss-qj-head';
    const headTitle = document.createElement('span');
    headTitle.className = 'ss-qj-headtitle';
    headTitle.textContent = t('quickJumpTitle');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ss-qj-close';
    closeBtn.title = t('close');
    closeBtn.setAttribute('aria-label', t('close'));
    closeBtn.innerHTML = closeIconMarkup(12);
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    head.append(headTitle, closeBtn);
    const field = document.createElement('input');
    field.className = 'ss-qj-input';
    field.type = 'text';
    field.placeholder = t('quickJumpPlaceholder');
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('spellcheck', 'false');
    const hint = document.createElement('div');
    hint.className = 'ss-qj-hint';
    const currentKeys = typeof bridge?.shortcutKeys === 'function' ? bridge.shortcutKeys() : [];
    const hintParts = String(t('quickJumpHint')).split(/\s*·\s*/).filter(Boolean);
    const hintActions = document.createElement('div');
    hintActions.className = 'ss-qj-hintactions';
    for (const part of hintParts) {
      const segment = document.createElement('span');
      segment.textContent = part;
      hintActions.append(segment);
    }
    const keySegment = document.createElement('span');
    keySegment.className = 'ss-qj-keys';
    keySegment.title = t('quickJumpKeysHint');
    keySegment.textContent = Array.isArray(currentKeys) && currentKeys.length > 0
      ? formatShortcutKeys(currentKeys)
      : t('quickJumpKeysHint');
    hint.append(hintActions, keySegment);
    const container = document.createElement('div');
    container.className = 'ss-qj-list';
    container.setAttribute('role', 'listbox');
    const chips = document.createElement('div');
    chips.className = 'ss-qj-chips';
    chips.setAttribute('role', 'tablist');
    input = field;
    list = container;
    chipsEl = chips;
    chip = 'all';
    limit = PAGE;
    active = 0;
    renderChips();
    panel.append(head, field, chips, container, hint);
    overlay.append(panel);
    root = overlay;
    document.body.append(overlay);
    document.addEventListener('keydown', onKeyDown, true);
    field.addEventListener('input', onInput);
    container.addEventListener('scroll', onScroll);
    container.addEventListener('wheel', onWheel, { passive: false });
    field.focus();
    await reload(false);
    setTimeout(() => {
      lockPanelHeight();
    }, 0);
  }

  function toggle() {
    void open();
  }

  return { open, close, toggle };

}
