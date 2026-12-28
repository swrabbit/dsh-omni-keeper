/**
 * 面板动作层：统一的执行器（run / runNote）、会话删除与归档、撤销、回收站恢复/彻底删除/清空、
 * 空会话清理与确认弹窗、侧栏入口（面板可见性）保存。
 *
 * 原先是 MainPanel 内的一组闭包函数；搬成工厂后由 MainPanel 传入 deps 并解构返回值。
 */
import { asRecord, fmtBytes } from '../core/format.js';
import { normalizeKeepAwake } from '../../shared/defaults.js';
import { AlertIcon, TrashIcon } from '../ui/icons.js';
import type { Bootstrap } from '../../types/api-types.js';
import type { SessionListRow } from '../views/sessions/sessions-tab.js';
import type { TrashEntry } from '../../types/session.js';
import type { KeeperSettings } from '../../types/state.js';
import type { ActionNoteTone } from '../ui/action-notes.js';
import type { PanelConfirmState, PanelOutcomeState } from './panel-overlays.js';
import type { ToastState } from '../ui/primitives.js';

/** 撤销条里携带的三种回滚数据。 */
export interface ToastUndoValue {
  kind: 'restore' | 'unarchive' | 'notify';
  ids?: string[];
  settings?: unknown;
  /** notify 重置时一并被改写的防休眠设置，撤销时要一起回滚。 */
  keepAwake?: unknown;
}

/** 动作层用到的 bridge 面：调宿主 api 与应用侧栏隐藏。 */
export interface PanelActionsBridge {
  api(method: string, payload?: unknown): Promise<any>;
  applyHide(hiddenPanels: string[], panels: unknown[]): void;
}

/** 动作层入参：会话、bridge 与各 setter 由外壳注入。 */
export interface PanelActionsDeps {
  t: (key: string) => string;
  bridge: PanelActionsBridge;
  sessions: SessionListRow[];
  trash: TrashEntry[];
  trashSize: number;
  blankSessions: SessionListRow[];
  settings: KeeperSettings;
  panels: unknown[];
  toast: { undoValue?: ToastUndoValue } | null;
  busy: boolean;
  setHidden: (value: Set<string>) => void;
  setSelected: (value: Set<string>) => void;
  setConfirm: (value: PanelConfirmState | null) => void;
  setOutcome: (value: PanelOutcomeState | null) => void;
  setToast: (value: ToastState | null) => void;
  setBusy: (value: boolean) => void;
  setBoot: (updater: (previous: Bootstrap | null) => Bootstrap | null) => void;
  refresh: () => void;
  showActionNote: (target?: Element | null, text?: unknown, tone?: ActionNoteTone | null) => void;
}

/** 把宿主返回的逐条错误折成「标题（id） - 消息」列表，用于结果页详情。 */
function describeSessionErrors(errors: unknown, nameById: Record<string, string>) {
  return (Array.isArray(errors) ? errors : []).map((item) => {
    const row = asRecord(item);
    const id = row.sessionId || row.session_id || row.id;
    const message = row.message || row.code || '';
    const title = id && nameById ? nameById[String(id)] : '';
    const label = title ? `${title}（${id}）` : id;
    return label ? `${label} - ${message}` : String(message);
  });
}

/**
 * 把批量结果折成「成功 id 列表 + 失败条数与首条原因」。
 * 逐条成败的接口从不抛错，只看 done 会把失败吞掉，所以提示层必须同时看 errors。
 */
function readBulkResult(result: unknown) {
  const body = asRecord(result);
  const done = (Array.isArray(body.done) ? body.done : [])
    .map((item) => String(asRecord(item).sessionId ?? ''))
    .filter((id) => id !== '');
  const errors = Array.isArray(body.errors) ? body.errors : [];
  const firstMessage = errors.length > 0 ? String(asRecord(errors[0]).message ?? '') : '';
  return { done, errorCount: errors.length, firstMessage };
}

/** 造面板动作：统一执行器、会话删除与归档、撤销、回收站三操作、空会话清理与确认框、侧栏入口保存。 */
export function createPanelActions(deps: PanelActionsDeps) {
  const {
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
  } = deps;

  const saveHidden = async (next: Set<string>) => {
    setHidden(next);
    bridge.applyHide([...next], panels);
    try {
      const value = await bridge.api('setHiddenPanels', { hiddenPanels: [...next] });
      setBoot((prev) => (prev ? { ...prev, state: { ...prev.state, hiddenPanels: [...next] } } : prev));
      if (value?.state) setHidden(new Set(value.state.hiddenPanels ?? []));
      showActionNote(null, t('panelsSaved'));
    } catch (error) {
      showActionNote(null, String(asRecord(error).message ?? '') || String(error), 'error');
      refresh();
    }
  };

  /**
   * 统一执行器：work 返回字符串按成功文案提示；返回 `{ text, tone, undoValue }`
   * 时按给定色调提示（逐条成败用 warning 报部分失败）；抛错只报错、不刷新。
   */
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      const out = await work();
      if (typeof out === 'string') {
        if (out) setToast({ text: out });
      } else if (out && typeof out === 'object') {
        const value = asRecord(out);
        if (value.text || value.tone) {
          setToast({
            text: value.text,
            tone: (value.tone as ToastState['tone']) ?? null,
            undoValue: value.undoValue,
          });
        }
      }
      refresh();
    } catch (error) {
      setToast({ text: String(asRecord(error).message ?? '') || String(error), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  // 插件页的操作反馈统一走顶部居中的 operation note（与设置页一致）：
  // 顶部正中缓慢下移、停留 3 秒、再淡出，而不是窗口底部的 toast。
  const runNote = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      const text = await work();
      if (text) showActionNote(null, text);
      refresh();
    } catch (error) {
      showActionNote(null, String(asRecord(error).message ?? '') || String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteSessionsFromList = (ids: string[]) => {
    const mode = settings.deleteMode === 'delete' ? 'delete' : 'trash';
    const rows = sessions.filter((session) => ids.includes(session.id));
    const size = rows.reduce((sum, session) => sum + (Number(session.sizeBytes) || 0), 0);
    const workspaceNames = [
      ...new Set(
        rows
          .map((session) => session.workspaceTitle || session.workspaceId || '')
          .filter(Boolean),
      ),
    ];
    const details = [];
    if (workspaceNames.length > 0) {
      details.push(t('deleteWorkspaces').replace('{names}', workspaceNames.join('、')));
    }
    const items = rows
      .slice()
      .sort((a, b) => (Number(b.sizeBytes) || 0) - (Number(a.sizeBytes) || 0))
      .map((session) => ({
        key: session.id,
        title: session.title || session.id,
        meta: fmtBytes(Number(session.sizeBytes) || 0),
      }));
    const nameById = Object.fromEntries(rows.map((session) => [session.id, session.title || '']));

    if (mode === 'trash') {
      const runTrash = () =>
        run(async () => {
          const result = await bridge.api('deleteSessions', { sessionIds: ids, mode: 'trash' });
          const done = (result?.done ?? []).map((item: { sessionId?: string }) => item.sessionId);
          const errors = result?.errors ?? [];
          setSelected(new Set());
          if (errors.length > 0) {
            if (done.length > 0) {
              setToast({
                text: t('movedToTrash').replace('{n}', String(done.length)),
                undoValue: { kind: 'restore', ids: done },
              });
            }
            setOutcome({
              title: t('deleteFailedTitle'),
              icon: AlertIcon,
              body: t('deletePartial')
                .replace('{ok}', String(done.length))
                .replace('{fail}', String(errors.length)),
              details: describeSessionErrors(errors, nameById),
            });
            return '';
          }
          if (done.length === 0) return '';
          setToast({
            text: t('movedToTrash').replace('{n}', String(done.length)),
            undoValue: { kind: 'restore', ids: done },
          });
          return '';
        });
      if (!settings.confirmPurge) {
        void runTrash();
        return;
      }
      setConfirm({
        title: t('confirmTrashTitle'),
        icon: TrashIcon,
        closable: true,
        body: t('confirmTrashBody')
          .replace('{n}', String(rows.length || ids.length))
          .replace('{size}', fmtBytes(size)),
        details,
        items,
        confirmLabel: t('moveToTrash'),
        onConfirm: async () => {
          setConfirm(null);
          await runTrash();
        },
      });
      return;
    }

    const runDelete = () =>
      run(async () => {
        const result = await bridge.api('deleteSessionsPermanently', { sessionIds: ids });
        const done = (result?.done ?? []).map((item: { sessionId?: string }) => item.sessionId);
        const errors = result?.errors ?? [];
        setSelected(new Set());
        if (errors.length > 0) {
          setOutcome({
            title: t('deleteFailedTitle'),
            icon: AlertIcon,
            body: t('deletePartial')
              .replace('{ok}', String(done.length))
              .replace('{fail}', String(errors.length)),
            details: describeSessionErrors(errors, nameById),
          });
          return '';
        }
        if (done.length === 0) return '';
        return t('deletedMsg').replace('{n}', String(done.length));
      });
    if (!settings.confirmPurge) {
      void runDelete();
      return;
    }
    setConfirm({
      title: t('confirmDeleteTitle'),
      icon: TrashIcon,
      closable: true,
      body: t('confirmDeleteBody')
        .replace('{n}', String(rows.length || ids.length))
        .replace('{size}', fmtBytes(size)),
      details,
      items,
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        await runDelete();
      },
    });
  };

  /**
   * 把一批会话的归档标记就地写进当前快照：接口在状态落盘后才返回，
   * 所以可以先改界面，不必等一次全量 bootstrap（大会话的刷新要好几秒）。
   */
  const markArchived = (ids: string[], archived: boolean) => {
    if (ids.length === 0) return;
    const wanted = new Set(ids);
    setBoot((prev) => {
      if (!prev) return prev;
      let changed = false;
      const workspaces = (prev.workspaces || []).map((workspace) => {
        let sessionsChanged = false;
        const sessions = (workspace.sessions || []).map((session) => {
          if (!wanted.has(session.id) || Boolean(session.archived) === archived) return session;
          sessionsChanged = true;
          changed = true;
          return { ...session, archived };
        });
        return sessionsChanged ? { ...workspace, sessions } : workspace;
      });
      return changed ? { ...prev, workspaces } : prev;
    });
  };

  const archiveSessions = (ids: string[]) =>
    run(async () => {
      const result = await bridge.api('archiveSessions', { sessionIds: ids });
      const { done, errorCount, firstMessage } = readBulkResult(result);
      setSelected(new Set());
      if (done.length === 0) {
        throw new Error(
          firstMessage
            ? t('archiveFailed').replace('{reason}', firstMessage)
            : t('archiveFailed').replace('{reason}', ''),
        );
      }
      const undoValue = { kind: 'unarchive' as const, ids: done };
      markArchived(done, true);
      if (errorCount > 0) {
        return {
          text: t('partialOp')
            .replace('{ok}', String(done.length))
            .replace('{fail}', String(errorCount))
            .replace('{reason}', firstMessage),
          tone: 'warning' as const,
          undoValue,
        };
      }
      return {
        text: t('archivedMsg').replace('{n}', String(done.length)),
        undoValue,
      };
    });

  const unarchiveSessions = (ids: string[]) =>
    run(async () => {
      const result = await bridge.api('unarchiveSessions', { sessionIds: ids });
      const { done, errorCount, firstMessage } = readBulkResult(result);
      if (done.length === 0) {
        throw new Error(
          firstMessage
            ? t('unarchiveFailed').replace('{reason}', firstMessage)
            : t('unarchiveFailed').replace('{reason}', ''),
        );
      }
      markArchived(done, false);
      if (errorCount > 0) {
        return {
          text: t('partialOp')
            .replace('{ok}', String(done.length))
            .replace('{fail}', String(errorCount))
            .replace('{reason}', firstMessage),
          tone: 'warning' as const,
        };
      }
      return t('unarchivedMsg').replace('{n}', String(done.length));
    });

  const undo = async () => {
    const value = toast?.undoValue;
    if (!value || busy) return;
    setToast(null);
    if (value.kind === 'notify') {
      setBusy(true);
      try {
        // 重置时防休眠也被改写，撤销要一起回滚。
        const restoreKeepAwake =
          value.keepAwake === undefined ? null : normalizeKeepAwake(value.keepAwake);
        await bridge.api('saveSettings', {
          settings: restoreKeepAwake
            ? { notifications: value.settings, keepAwake: restoreKeepAwake }
            : { notifications: value.settings },
        });
        setBoot((previous) =>
          previous
            ? {
                ...previous,
                state: {
                  ...previous.state,
                  settings: {
                    ...((previous.state && previous.state.settings) || {}),
                    notifications: value.settings,
                    ...(restoreKeepAwake ? { keepAwake: restoreKeepAwake } : {}),
                  } as KeeperSettings,
                },
              }
            : previous,
        );
        setToast({ text: t('notifyUndone') });
      } catch (error) {
        setToast({ text: String(asRecord(error).message ?? '') || String(error), tone: 'error' });
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    try {
      const method = value.kind === 'unarchive' ? 'unarchiveSessions' : 'restoreSessions';
      const result = await bridge.api(method, { sessionIds: value.ids });
      const { done, errorCount, firstMessage } = readBulkResult(result);
      // 撤销归档与回收站恢复是两回事，提示文案各用各的，避免都显示成「已恢复」。
      const doneKey = value.kind === 'unarchive' ? 'unarchivedMsg' : 'restoredMsg';
      // 撤销归档会把会话放回未归档，就地先把标记改回去，不必等全量刷新
      if (value.kind === 'unarchive') markArchived(done, false);
      if (done.length === 0) {
        setToast({
          text: t('partialOp')
            .replace('{ok}', '0')
            .replace('{fail}', String(errorCount || (value.ids ?? []).length))
            .replace('{reason}', firstMessage),
          tone: 'error',
        });
      } else if (errorCount > 0) {
        setToast({
          text: t('partialOp')
            .replace('{ok}', String(done.length))
            .replace('{fail}', String(errorCount))
            .replace('{reason}', firstMessage),
          tone: 'warning',
        });
      } else {
        setToast({ text: t(doneKey).replace('{n}', String(done.length)) });
      }
      refresh();
    } catch (error) {
      setToast({ text: String(asRecord(error).message ?? '') || String(error), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const restoreFromTrash = (ids: string[]) => {
    const nameById = Object.fromEntries(
      trash
        .filter((entry) => ids.includes(entry.sessionId))
        .map((entry) => [entry.sessionId, entry.title || '']),
    );
    return run(async () => {
      const result = await bridge.api('restoreSessions', { sessionIds: ids });
      const done = (result?.done ?? []).length;
      const errors = result?.errors ?? [];
      setSelected(new Set());
      if (errors.length > 0) {
        setOutcome({
          title: done > 0 ? t('restorePartialTitle') : t('restoreFailedTitle'),
          icon: AlertIcon,
          body: done > 0 ? t('restorePartial').replace('{ok}', String(done)).replace('{fail}', String(errors.length)) : t('restoreFailedHint'),
          details: describeSessionErrors(errors, nameById),
        });
        return '';
      }
      setToast({ text: t('restoredMsg').replace('{n}', String(done)) });
      return '';
    });
  };

  const purgeFromTrash = (ids: string[]) => {
    const rows = trash.filter((entry) => ids.includes(entry.sessionId));
    const size = rows.reduce((sum, entry) => sum + (Number(entry.sizeBytes) || 0), 0);
    const workspaceNames = [
      ...new Set(rows.map((entry) => entry.workspaceTitle || entry.workspaceId || '').filter(Boolean)),
    ];
    const details = [];
    if (workspaceNames.length > 0) {
      details.push(t('deleteWorkspaces').replace('{names}', workspaceNames.join('、')));
    }
    const items = rows
      .slice()
      .sort((a, b) => (Number(b.sizeBytes) || 0) - (Number(a.sizeBytes) || 0))
      .map((entry) => ({
        key: entry.sessionId,
        title: entry.title || entry.sessionId,
        meta: fmtBytes(Number(entry.sizeBytes) || 0),
      }));
    const nameById = Object.fromEntries(rows.map((entry) => [entry.sessionId, entry.title || '']));
    const runPurge = () =>
      run(async () => {
        const result = await bridge.api('purgeSessions', { sessionIds: ids });
        const done = (result?.done ?? []).length;
        const errors = result?.errors ?? [];
        setSelected(new Set());
        if (errors.length > 0) {
          setOutcome({
            title: t('purgeFailedTitle'),
            icon: AlertIcon,
            body: t('purgePartial').replace('{ok}', String(done)).replace('{fail}', String(errors.length)),
            details: describeSessionErrors(errors, nameById),
          });
          return '';
        }
        return t('purgedMsg').replace('{n}', String(done));
      });
    if (!settings.confirmPurge) {
      void runPurge();
      return;
    }
    setConfirm({
      title: t('confirmPurgeTitle'),
      icon: TrashIcon,
      closable: true,
      body: t('confirmPurgeBody').replace('{n}', String(rows.length)).replace('{size}', fmtBytes(size)),
      details,
      items,
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        await runPurge();
      },
    });
  };

  const emptyTrash = () => {
    if (trash.length === 0) return;
    const workspaceNames = [
      ...new Set(trash.map((entry) => entry.workspaceTitle || entry.workspaceId || '').filter(Boolean)),
    ];
    const details = [];
    if (workspaceNames.length > 0) {
      details.push(t('deleteWorkspaces').replace('{names}', workspaceNames.join('、')));
    }
    const items = trash
      .slice()
      .sort((a, b) => (Number(b.sizeBytes) || 0) - (Number(a.sizeBytes) || 0))
      .map((entry) => ({
        key: entry.sessionId,
        title: entry.title || entry.sessionId,
        meta: fmtBytes(Number(entry.sizeBytes) || 0),
      }));
    const nameById = Object.fromEntries(trash.map((entry) => [entry.sessionId, entry.title || '']));
    const runEmpty = () =>
      run(async () => {
        const result = await bridge.api('emptyTrash', {});
        const done = (result?.done ?? []).length;
        const errors = result?.errors ?? [];
        if (errors.length > 0) {
          setOutcome({
            title: t('purgeFailedTitle'),
            icon: AlertIcon,
            body: t('purgePartial').replace('{ok}', String(done)).replace('{fail}', String(errors.length)),
            details: describeSessionErrors(errors, nameById),
          });
          return '';
        }
        return t('purgedMsg').replace('{n}', String(done));
      });
    if (!settings.confirmPurge) {
      void runEmpty();
      return;
    }
    setConfirm({
      title: t('confirmEmptyTitle'),
      icon: TrashIcon,
      closable: true,
      body: t('confirmEmptyBody').replace('{n}', String(trash.length)).replace('{size}', fmtBytes(trashSize)),
      details,
      items,
      danger: true,
      onConfirm: async () => {
        setConfirm(null);
        await runEmpty();
      },
    });
  };

  const cleanBlank = () =>
    run(async () => {
      const result = await bridge.api('cleanBlankSessions', {});
      const done = (result?.done ?? [])
        .filter((item: { detachedOnly?: boolean }) => !item.detachedOnly)
        .map((item: { sessionId?: string }) => item.sessionId);
      const errors = result?.errors ?? [];
      const nameById = Object.fromEntries(blankSessions.map((session) => [session.id, session.title || '']));
      if (errors.length > 0) {
        setOutcome({
          title: t('deleteFailedTitle'),
          icon: AlertIcon,
          body: t('cleanPartial').replace('{ok}', String(done.length)).replace('{fail}', String(errors.length)),
          details: describeSessionErrors(errors, nameById),
        });
        return '';
      }
      if (done.length === 0) return '';
      setToast({
        text: t('cleanedMsg').replace('{n}', String(done.length)),
        undoValue: { kind: 'restore', ids: done },
      });
      return '';
    });

  const askCleanBlank = () => {
    if (blankSessions.length === 0) return;
    const size = blankSessions.reduce((sum, session) => sum + (Number(session.sizeBytes) || 0), 0);
    const workspaceNames = [
      ...new Set(blankSessions.map((session) => session.workspaceTitle || session.workspaceId || '').filter(Boolean)),
    ];
    const details = [];
    if (workspaceNames.length > 0) {
      details.push(t('deleteWorkspaces').replace('{names}', workspaceNames.join('、')));
    }
    const items = blankSessions
      .slice()
      .sort((a, b) => (Number(b.sizeBytes) || 0) - (Number(a.sizeBytes) || 0))
      .map((session) => ({
        key: session.id,
        title: session.title || session.id,
        meta: fmtBytes(Number(session.sizeBytes) || 0),
      }));
    if (!settings.confirmPurge) {
      void cleanBlank();
      return;
    }
    setConfirm({
      title: t('cleanBlankConfirmTitle'),
      icon: TrashIcon,
      body: t('cleanBlankConfirmBody')
        .replace('{n}', String(blankSessions.length))
        .replace('{size}', fmtBytes(size)),
      details,
      items,
      onConfirm: async () => {
        setConfirm(null);
        await cleanBlank();
      },
    });
  };

  return {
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
  };
}
