/**
 * 设置页：通知/整理/启动等偏好的表单外壳与保存。
 */
import { fmtBytes } from '../core/format.js';
import { React } from '../core/react.js';
import { loadBootstrap, publishSettingsPatch, readBootstrapCache } from '../state/bridge.js';
import type { KeeperBridge } from '../state/bridge.js';
import { showActionNote } from '../ui/action-notes.js';
import { ConfirmDialog } from '../ui/dialogs.js';
import { CloseIcon, EraserIcon, ExportFileIcon, EyeIcon, FolderIcon, KeyboardIcon, ShieldIcon, SidebarIcon, TrashIcon, iconLabel } from '../ui/icons.js';
import { Switch, Toast } from '../ui/primitives.js';
import { PANEL_ID } from '../../shared/constants.js';
import { formatShortcutKeys, shortcutBindingFromEvent } from '../core/shortcut.js';
import { BackupCard } from './backup-card.js';
import type { Bootstrap } from '../../types/api-types.js';
import type { TrashEntry } from '../../types/session.js';

/**
 * 设置页用到的 bridge 面：宿主注入的是宽类型对象，
 * 这里只声明本文件真正调到的成员，返回类型一律按宽类型收。
 */
export interface SettingsBridgeLike extends KeeperBridge {
  applyHide(panels: unknown, list: unknown): void;
  listPanels(): unknown;
  shortcutKeys?(): string[];
  subscribeShortcutKeys?(handler: (keys: unknown) => void): () => void;
  setShortcutRecording?(value: boolean): unknown;
  shortcutPlatform?(): unknown;
  shortcutError?(): unknown;
  describeShortcut?(binding: unknown): { issue?: unknown; conflicts?: unknown[] } | null;
  saveShortcut?(binding: unknown): Promise<unknown>;
  resetShortcut?(): Promise<unknown>;
}

/** 设置页入参：文案、宿主桥接与可选的目录选择器。 */
export interface SettingsPageProps {
  t: (key: string) => string;
  bridge: SettingsBridgeLike;
  pickDirectory?: (() => Promise<unknown>) | null;
}

/** 错误对象取文案：优先 `message`，否则 `String(value)`。 */
function errorText(value: unknown): string {
  const message = value === null || typeof value !== 'object' ? undefined : (value as { message?: unknown }).message;
  return message === undefined || message === null || message === '' ? String(value) : String(message);
}

/** 设置页自己的数据缓存：加载、刷新与外部推送都会写回，切走再回来能立刻有内容。 */
export let settingsBootstrapCache: Bootstrap | null = null;

/** 设置页：按分区渲染开关并即时写回宿主，备份预览延迟 80ms 拉一次、可手动刷新。 */
export function SettingsPage(props: SettingsPageProps) {
  const { t, bridge, pickDirectory } = props;
  const [boot, setBoot] = React.useState(() => settingsBootstrapCache || readBootstrapCache());
  const [error, setError] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [toast, setToast] = React.useState(null);
  const [confirm, setConfirm] = React.useState(null);
  const [settingsDraft, setSettingsDraft] = React.useState(null);
  const [trashDraft, setTrashDraft] = React.useState(null);

  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const value = (await bridge.api('settingsBootstrap', {})) as Bootstrap;
        if (alive) {
          settingsBootstrapCache = value;
          setBoot(value);
          setError(null);
        }
      } catch {
        try {
          const value = await loadBootstrap(bridge, {});
          if (alive) {
            settingsBootstrapCache = value;
            setBoot(value);
            setError(null);
          }
        } catch (loadError) {
          if (alive) setError(errorText(loadError));
        }
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const settings = {
    ...(boot?.state?.settings ?? { deleteMode: 'trash', confirmPurge: true }),
    ...(settingsDraft ?? {}),
  };
  const deleteMode = settings.deleteMode === 'delete' ? 'delete' : 'trash';
  const rowPreviewPref = settings.rowPreview ?? { enabled: true, delay: 400 };
  const hidden = new Set(boot?.state?.hiddenPanels ?? []);
  const paths = boot?.paths ?? {};
  const version = boot?.version ?? '0.6.6';
  const trash = Array.isArray(trashDraft) ? trashDraft : (Array.isArray(boot?.trash) ? boot.trash : []);
  const trashCount = trash.length;

  const call = async (work: () => Promise<unknown>, message?: string, target?: unknown) => {
    try {
      const value = await work();
      if (message) {
        if (target) showActionNote(target as Element | null, message, 'success');
        else setToast({ text: message });
      }
      return value;
    } catch (callError) {
      const text = errorText(callError);
      if (target) showActionNote(target as Element | null, text, 'error');
      else setToast({ text, tone: 'error' });
      return null;
    }
  };

  const applyServerState = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const state = (value as { state?: Bootstrap['state'] }).state;
    if (!state) return;
    setBoot((previous: Bootstrap | null) => {
      const next = previous ? { ...previous, state } : previous;
      if (next) settingsBootstrapCache = next;
      return next;
    });
  };

  const saveSettings = async (patch: Record<string, unknown>) => {
    const previous = settingsDraft;
    // 先本地生效，避免受控开关/单选在接口返回前回弹造成闪烁；失败再回滚。
    setSettingsDraft((current: Record<string, unknown> | null) => ({ ...(current ?? {}), ...patch }));
    try {
      await bridge.api('saveSettings', { settings: patch });
      publishSettingsPatch(patch);
    } catch (callError) {
      setSettingsDraft(previous);
      setToast({ text: errorText(callError), tone: 'error' });
    }
  };

  const setConfirmPurge = (value: boolean) => saveSettings({ confirmPurge: value });

  const exportFormatOptions = [
    { id: 'md', labelKey: 'exportFormatMd' },
    { id: 'txt', labelKey: 'exportFormatTxt' },
    { id: 'html', labelKey: 'exportFormatHtml' },
    { id: 'jsonl', labelKey: 'exportFormatJsonl' },
    { id: 'zstd', labelKey: 'exportFormatZstd' },
  ];
  const setDefaultExportFormat = (format: string) => saveSettings({ defaultExportFormat: format });

  const clearTranslations = (event?: { currentTarget?: unknown }) =>
    call(async () => {
      await bridge.api('clearTranslationCache', {});
    }, t('translationCacheCleared'), event && event.currentTarget);

  const openDataDirectory = (event?: { currentTarget?: unknown }) =>
    call(async () => {
      const value = (await bridge.api('openWorkspacePath', { path: paths.dataDir })) as { opened?: unknown } | null;
      if (!value || value.opened !== true) throw new Error(t('openDataDirFailed'));
    }, undefined, event && event.currentTarget);

  const setEntryVisible = (visible: boolean) =>
    call(async () => {
      const next = new Set(hidden);
      if (visible) next.delete(PANEL_ID);
      else next.add(PANEL_ID);
      const value = await bridge.api('setHiddenPanels', { hiddenPanels: [...next] });
      bridge.applyHide([...next], bridge.listPanels());
      applyServerState(value);
    });

  const [qjKeys, setQjKeys] = React.useState(() => (typeof bridge?.shortcutKeys === 'function' ? bridge.shortcutKeys() : []));
  React.useEffect(() => {
    if (typeof bridge?.subscribeShortcutKeys !== 'function') return undefined;
    return bridge.subscribeShortcutKeys((keys: unknown) => setQjKeys(Array.isArray(keys) ? keys : []));
  }, []);
  const [recordingShortcut, setRecordingShortcut] = React.useState(false);
  const [shortcutCleared, setShortcutCleared] = React.useState(false);
  const refreshShortcutKeys = () => {
    if (typeof bridge?.shortcutKeys !== 'function') return;
    const next = bridge.shortcutKeys();
    setQjKeys(Array.isArray(next) ? next : []);
  };
  const stopShortcutRecording = () => {
    setRecordingShortcut(false);
    if (typeof bridge?.setShortcutRecording === 'function') void bridge.setShortcutRecording(false);
  };
  // 快捷键保存/清除/重置与「恢复默认设置」「清除翻译缓存」使用同一套顶部提示。
  const settingsNotice = (text: unknown, error?: boolean) => {
    const root = typeof document === 'undefined' ? null : document.querySelector('.ss-settings');
    showActionNote(root, text, error === true ? 'error' : 'success');
  };
  React.useEffect(() => {
    if (!recordingShortcut) return undefined;
    if (typeof bridge?.setShortcutRecording === 'function') void bridge.setShortcutRecording(true);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        stopShortcutRecording();
        return;
      }
      if (['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const binding = shortcutBindingFromEvent(
        event,
        typeof bridge?.shortcutPlatform === 'function' ? bridge.shortcutPlatform() : 'windows',
      );
      if (!binding) {
        setToast({ text: t('shortcutRecordModifier'), tone: 'warning' });
        return;
      }
      const info = typeof bridge?.describeShortcut === 'function' ? bridge.describeShortcut(binding) : null;
      if (!info || info.issue) {
        setToast({ text: t('shortcutRecordInvalid').replace('{reason}', String(info?.issue ?? 'invalid')), tone: 'error' });
        return;
      }
      if (Array.isArray(info.conflicts) && info.conflicts.length > 0) {
        setToast({ text: t('shortcutRecordConflict').replace('{names}', info.conflicts.join('、')), tone: 'warning' });
        return;
      }
      if (typeof bridge?.saveShortcut !== 'function') {
        setToast({ text: t('shortcutSaveFailed').replace('{message}', 'unsupported'), tone: 'error' });
        stopShortcutRecording();
        return;
      }
      void bridge.saveShortcut(binding).then(
        () => {
          stopShortcutRecording();
          setShortcutCleared(false);
          refreshShortcutKeys();
          settingsNotice(t('shortcutSaved'));
        },
        (error: unknown) => {
          stopShortcutRecording();
          settingsNotice(t('shortcutSaveFailed').replace('{message}', String((error as { message?: unknown })?.message ?? error)), true);
        },
      );
    };
    window.addEventListener('keydown', onKey, true);
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as { closest?(selector: string): unknown } | null;
      if (target && typeof target.closest === 'function' && target.closest('.ss-kbdbtn')) return;
      stopShortcutRecording();
    };
    window.addEventListener('mousedown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onPointerDown, true);
      if (typeof bridge?.setShortcutRecording === 'function') void bridge.setShortcutRecording(false);
    };
  }, [recordingShortcut]);
  const clearShortcut = () => {
    if (recordingShortcut || busy || typeof bridge?.saveShortcut !== 'function') return;
    void bridge.saveShortcut(null).then(
      () => {
        setShortcutCleared(true);
        refreshShortcutKeys();
        settingsNotice(t('shortcutCleared'));
      },
      (error: unknown) => settingsNotice(t('shortcutSaveFailed').replace('{message}', String((error as { message?: unknown })?.message ?? error)), true),
    );
  };
  const resetShortcutDefault = () => {
    if (busy || typeof bridge?.resetShortcut !== 'function') return;
    stopShortcutRecording();
    void bridge.resetShortcut().then(
      () => {
        setShortcutCleared(false);
        refreshShortcutKeys();
        setTimeout(refreshShortcutKeys, 120);
        settingsNotice(t('shortcutResetDone'));
      },
      (error: unknown) => settingsNotice(t('shortcutSaveFailed').replace('{message}', String((error as { message?: unknown })?.message ?? error)), true),
    );
  };

  const resetSettings = (event?: { currentTarget?: unknown }) =>
    call(async () => {
      const value = await bridge.api('resetSettings', {});
      setSettingsDraft(null);
      applyServerState(value);
    }, t('resetSettingsDone'), event && event.currentTarget);

  const resetPanels = (event?: { currentTarget?: unknown }) =>
    call(async () => {
      const value = await bridge.api('resetPanels', {});
      bridge.applyHide([], bridge.listPanels());
      applyServerState(value);
    }, t('panelsSaved'), event && event.currentTarget);

  const emptyTrashNow = (event?: { currentTarget?: unknown }) => {
    if (busy || trash.length === 0) return;
    const target = (event && event.currentTarget) as Element | undefined;
    const size = (trash as TrashEntry[]).reduce((sum: number, entry: TrashEntry) => sum + (Number(entry.sizeBytes) || 0), 0);
    const workspaceNames = [...new Set((trash as TrashEntry[]).map((entry: TrashEntry) => entry.workspaceTitle || entry.workspaceId || '').filter(Boolean))];
    const details = [];
    if (workspaceNames.length > 0) {
      details.push(React.createElement('div', null, t('deleteWorkspaces').replace('{names}', workspaceNames.join('、'))));
    }
    const items = (trash as TrashEntry[])
      .slice()
      .sort((a: TrashEntry, b: TrashEntry) => (Number(b.sizeBytes) || 0) - (Number(a.sizeBytes) || 0))
      .map((entry: TrashEntry) => ({
        key: entry.sessionId,
        title: entry.title || entry.sessionId,
        meta: fmtBytes(Number(entry.sizeBytes) || 0),
      }));
    const runEmpty = async () => {
      setBusy(true);
      try {
        const result = (await bridge.api('emptyTrash', {})) as { done?: { sessionId?: string }[]; errors?: unknown[] } | null;
        const errors = result?.errors ?? [];
        if (errors.length > 0) {
          const done = (result?.done ?? []).length;
          showActionNote(
            target,
            t('purgePartial').replace('{ok}', String(done)).replace('{fail}', String(errors.length)),
            'error',
          );
        } else {
          showActionNote(target, t('trashEmptied'), 'success');
        }
        const doneIds = new Set((result?.done ?? []).map((item: { sessionId?: string }) => item.sessionId));
        setTrashDraft((current: TrashEntry[] | null) => (current ?? (trash as TrashEntry[])).filter((entry: TrashEntry) => !doneIds.has(entry.sessionId)));
      } catch (callError) {
        showActionNote(target, errorText(callError), 'error');
      } finally {
        setBusy(false);
      }
    };
    if (!settings.confirmPurge) {
      void runEmpty();
      return;
    }
    setConfirm({
      title: t('confirmEmptyTitle'),
      icon: TrashIcon,
      body: t('confirmEmptyBody').replace('{n}', String(trash.length)).replace('{size}', fmtBytes(size)),
      details,
      items,
      danger: true,
      onConfirm: () => {
        setConfirm(null);
        void runEmpty();
      },
    });
  };

  const field = (label: unknown, hint: unknown, control: unknown) =>
    React.createElement(
      'div',
      { className: 'ss-field' },
      React.createElement('div', { className: 'ss-fieldlabel' }, label, hint ? React.createElement('small', null, hint) : null),
      control,
    );

  if (error && !boot) {
    return React.createElement(
      'div',
      { className: 'ss-root ss-settings' },
      React.createElement(
        'div',
        { className: 'ss-page ss-fade' },
        React.createElement('div', { className: 'ss-error' }, t('loadFailed').replace('{msg}', error)),
      ),
    );
  }

  return React.createElement(
    'div',
    { className: 'ss-root ss-settings' },
    React.createElement(
      'div',
      { className: 'ss-page ss-fade' },
      React.createElement(
        'div',
        { className: 'ss-settingshead' },
        React.createElement('h2', { className: 'ss-title' }, t('settingsTitle')),
      ),
      !boot
        ? React.createElement('div', { className: 'ss-empty' }, t('loading'))
        : React.createElement(
            'div',
            null,
            field(
              iconLabel(React.createElement(TrashIcon), t('defaultDeleteMode')),
              t('deleteModeHint'),
              React.createElement(
                'div',
                { className: 'ss-radios' },
                [
                  { id: 'trash', label: t('modeTrash') },
                  { id: 'delete', label: t('modeDelete') },
                ].map((option: { id: string; label: string }) =>
                  React.createElement(
                    'label',
                    { className: 'ss-radio', key: option.id },
                    React.createElement('input', {
                      type: 'radio',
                      name: 'ss-delete-mode',
                      checked: deleteMode === option.id,
                      disabled: busy,
                      onChange: () => saveSettings({ deleteMode: option.id }),
                    }),
                    option.label,
                  ),
                ),
              ),
            ),
            field(
              iconLabel(React.createElement(ShieldIcon), t('confirmPurgeLabel')),
              t('confirmPurgeHint'),
              React.createElement(Switch, {
                checked: settings.confirmPurge !== false,
                label: t('confirmPurgeLabel'),
                disabled: busy,
                onChange: (value: boolean) => setConfirmPurge(value),
              }),
            ),
            React.createElement(
              'div',
              { className: 'ss-previewmodule' },
              field(
                iconLabel(React.createElement(EyeIcon), t('rowPreviewEnabled')),
                t('rowPreviewEnabledHint'),
                React.createElement(Switch, {
                  checked: rowPreviewPref.enabled !== false,
                  label: t('rowPreviewEnabled'),
                  disabled: busy,
                  onChange: (value: boolean) => saveSettings({ rowPreview: { ...rowPreviewPref, enabled: value } }),
                }),
              ),
              rowPreviewPref.enabled !== false
                ? React.createElement(
                    'div',
                    { className: 'ss-field ss-previewdelay' },
                    React.createElement(
                      'div',
                      { className: 'ss-fieldlabel' },
                      t('rowPreviewDelay'),
                      React.createElement('small', null, t('rowPreviewDelayHint')),
                    ),
                    React.createElement(
                      'div',
                      { className: 'ss-radios ss-radiosrow' },
                      [300, 400, 600, 800].map((ms) =>
                        React.createElement(
                          'label',
                          { className: 'ss-radio', key: ms },
                          React.createElement('input', {
                            type: 'radio',
                            name: 'ss-row-preview-delay',
                            checked: rowPreviewPref.delay === ms,
                            disabled: busy,
                            onChange: () => saveSettings({ rowPreview: { ...rowPreviewPref, delay: ms } }),
                          }),
                          t('rowPreviewDelayValue').replace('{ms}', String(ms)),
                        ),
                      ),
                    ),
                  )
                : null,
            ),
            field(
              iconLabel(React.createElement(KeyboardIcon), t('shortcutTitle')),
              t('shortcutHint'),
              React.createElement(
                'span',
                { className: `ss-kbdrow${shortcutCleared ? ' is-cleared' : ''}` },
                React.createElement(
                  'span',
                  {
                    role: 'button',
                    tabIndex: 0,
                    className: `ss-kbdbtn${recordingShortcut ? ' recording' : ''}`,
                    title: qjKeys.length > 0 ? '' : (typeof bridge?.shortcutError === 'function' ? bridge.shortcutError() : ''),
                    onClick: () => {
                      if (recordingShortcut) return;
                      setRecordingShortcut(true);
                    },
                    onKeyDown: (event: KeyboardEvent) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        if (!recordingShortcut) setRecordingShortcut(true);
                      }
                    },
                  },
                  React.createElement(
                    'span',
                    { className: 'ss-kbdtext' },
                    recordingShortcut
                      ? t('shortcutRecording')
                      : (qjKeys.length > 0 ? formatShortcutKeys(qjKeys) : t('shortcutEmptyText')),
                  ),
                  !recordingShortcut && qjKeys.length > 0
                    ? React.createElement(
                        'button',
                        {
                          type: 'button',
                          className: 'ss-kbdclear',
                          'aria-label': t('shortcutClear'),
                          title: t('shortcutClear'),
                          onClick: (event: { stopPropagation(): void }) => {
                            event.stopPropagation();
                            clearShortcut();
                          },
                        },
                        React.createElement(CloseIcon, { size: 10 }),
                      )
                    : null,
                ),
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    className: `ss-btn ghost ss-kbdreset${shortcutCleared ? ' is-on' : ''}`,
                    disabled: !shortcutCleared,
                    'aria-hidden': !shortcutCleared,
                    onClick: resetShortcutDefault,
                  },
                  t('shortcutReset'),
                ),
              ),
            ),
            field(
              iconLabel(React.createElement(SidebarIcon), t('entryVisible')),
              t('entryVisibleHint'),
              React.createElement(Switch, {
                checked: !hidden.has(PANEL_ID),
                label: t('entryVisible'),
                disabled: busy,
                onChange: (value: boolean) => setEntryVisible(value),
              }),
            ),
            field(
              iconLabel(React.createElement(ExportFileIcon), t('exportDefaultFormat')),
              t('exportDefaultFormatHint'),
              React.createElement(
                'div',
                { className: 'ss-radios' },
                exportFormatOptions.map((option) =>
                  React.createElement(
                    'label',
                    { className: 'ss-radio', key: option.id },
                    React.createElement('input', {
                      type: 'radio',
                      name: 'ss-export-format',
                      checked: settings.defaultExportFormat === option.id,
                      disabled: busy,
                      onChange: () => setDefaultExportFormat(option.id),
                    }),
                    t(option.labelKey),
                  ),
                ),
              ),
            ),
            field(
              iconLabel(React.createElement(EraserIcon), t('clearTranslationCache')),
              t('clearTranslationCacheHint'),
              React.createElement(
                'button',
                { type: 'button', className: 'ss-btn', disabled: busy, onClick: clearTranslations },
                t('clearTranslationCache'),
              ),
            ),
            field(
              iconLabel(React.createElement(FolderIcon), t('openDataDir')),
              t('openDataDirHint'),
              React.createElement(
                'button',
                { type: 'button', className: 'ss-btn', disabled: busy || !paths.dataDir, onClick: openDataDirectory },
                t('openDataDir'),
              ),
            ),
            React.createElement(BackupCard, {
              t,
              bridge,
              pickDirectory,
              paths,
              busy,
              onChanged: () => {
                setSettingsDraft(null);
                setTrashDraft(null);
                bridge.api('bootstrap', {}).then((value: unknown) => setBoot(value)).catch(() => {});
              },
            }),
            field(
              iconLabel(React.createElement(TrashIcon), t('tabTrash')),
              trashCount > 0 ? t('trashHint') : t('emptyTrashDisabled'),
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-btn',
                  disabled: busy || trashCount === 0,
                  onClick: emptyTrashNow,
                },
                trashCount > 0 ? `${t('emptyTrash')} (${trashCount})` : t('emptyTrash'),
              ),
            ),
            React.createElement(
              'div',
              { className: 'ss-toolbar', style: { marginTop: 18 } },
              React.createElement('button', { type: 'button', className: 'ss-btn', disabled: busy, onClick: resetSettings }, t('resetSettings')),
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-btn',
                  disabled: busy || hidden.size === 0,
                  onClick: resetPanels,
                  style: { marginLeft: 'auto' },
                  title: t(hidden.size === 0 ? 'resetPanelsAllShown' : 'resetPanelsHint'),
                },
                t('resetPanels'),
              ),
            ),
            React.createElement(
              'div',
              { className: 'ss-card', style: { marginTop: 20 } },
              React.createElement('h4', null, t('about')),
              React.createElement('div', { className: 'ss-kpis', style: { marginBottom: 8 } }, t('version').replace('{v}', String(version))),
            ),
          ),
      confirm
        ? React.createElement(ConfirmDialog, {
            t,
            title: confirm.title,
            body: confirm.body,
            details: confirm.details,
            items: confirm.items ?? null,
            preview: confirm.preview,
            danger: confirm.danger === true,
            icon: confirm.icon ?? null,
            confirmLabel: confirm.confirmLabel,
            onCancel: () => setConfirm(null),
            onConfirm: confirm.onConfirm,
          })
        : null,
      toast ? React.createElement(Toast, { text: toast.text }) : null,
    ),
  );
}
