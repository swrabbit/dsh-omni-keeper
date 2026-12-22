/**
 * 备份与恢复对话框：生成备份、预览内容、恢复与补装插件。
 */
import { asRecord, fmtBytes } from '../core/format.js';
import { React } from '../core/react.js';
import { showActionNote } from '../ui/action-notes.js';
import { Tip } from '../ui/tip.js';
import { publishNotifyLog, readNotifyLog, type NotifyLogRow } from './notify/notify-policy.js';
import { copyPlainText } from '../ui/clipboard.js';
import type { KeeperBridge } from '../state/bridge.js';

/** 备份列表里的一行（`backupList` 返回）。 */
export interface BackupFileRow {
  name: string;
  size: number;
  mtime: number;
}

/** 备份里的插件行（`backupInspect.plugins`）。 */
export interface BackupPluginRow {
  name: string;
  titleZh?: string;
  titleEn?: string;
  title?: unknown;
  version?: string;
  currentVersion?: string;
  installed?: boolean;
  enabled?: boolean;
}

/** 归档清单：只读预览与恢复用到的字段。 */
export interface BackupManifest {
  createdAt?: number;
  pluginVersion?: string;
  dshVersion?: string;
  contents?: { trash?: { count?: number; size?: number } };
}

/** `backupInspect` 的返回，同时用于设置页的备份卡片摘要。 */
export interface BackupPreview {
  name?: string;
  size?: number;
  source?: string;
  manifest?: BackupManifest | null;
  notificationCount?: number;
  plugins?: BackupPluginRow[];
  backupDir?: string;
  trash?: { count?: number; size?: number };
}

/** 恢复阶段状态。 */
export type BackupStageStatus = 'pending' | 'running' | 'done' | 'fail' | 'skip';

/** 四个恢复阶段的状态表。 */
export interface BackupStages {
  settings: BackupStageStatus;
  trash: BackupStageStatus;
  notifications: BackupStageStatus;
  plugins: BackupStageStatus;
}

/** 单个插件的安装状态。 */
export interface PluginInstallState {
  status: string;
  version?: string;
  message?: string;
}

/** 恢复过程中累积的结果。 */
interface BackupRestoreDraft {
  settings: boolean;
  trash: { added: number; skipped: number; overwritten: number; renamed: number };
  notifications: NotifyLogRow[];
  plugins: unknown[];
}

/** 删除确认气泡的落位。 */
interface DeleteBubblePos {
  left: number;
  top: number;
  side: 'top' | 'bottom';
}

/** 备份与恢复对话框入参：`mode` 为 export 时直接进导出面板，`pickDirectory` 缺省则退回默认目录。 */
export interface BackupDialogProps {
  t: (key: string) => string;
  bridge: KeeperBridge;
  pickDirectory?: (() => Promise<unknown>) | null;
  mode?: string;
  preview?: BackupPreview | null;
  fallbackDir?: string;
  onClose: () => void;
  onChanged?: (() => void) | null;
}

/** 把 unknown 错误折成一句可展示文案（与 `e?.message || String(e)` 等价）。 */
function errorText(error: unknown): string {
  const message = asRecord(error).message;
  return message ? String(message) : String(error);
}

/** 默认备份文件名：带年月日与时分的 tar.gz。 */
export function backupFileNameNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `dsh-omni-keeper-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.tar.gz`;
}

/**
 * 弹窗定位补偿：量出管家页面区域，把 overlay 钉到同一块地方。
 *
 * 备份卡片在管家面板里被塞进 `.ss-bkwin`（480px 的定位容器），从它里面再打开的
 * 恢复/导出弹窗若按父窗绝对定位，就会被这 480px 框窄（实际只剩 433px 左右）。
 * 这里在打开时用页面区域的矩形改成视口定位，弹窗就能在管家页面内居中、宽度也能撑开。
 * 设置页打开的同一个弹窗不在 `.ss-root.ss-main` 里，量不到页面区域就保持整窗居中。
 */
function usePanelOverlayStyle() {
  const ref = React.useRef(null);
  const [style, setStyle] = React.useState(null as Record<string, string> | null);
  React.useLayoutEffect(() => {
    const element = ref.current;
    const page = element ? element.closest('.ss-root.ss-main') : null;
    if (!page) return undefined;
    const sync = () => {
      const rect = page.getBoundingClientRect();
      setStyle({
        position: 'fixed',
        boxSizing: 'border-box',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
    };
    sync();
    window.addEventListener('resize', sync);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    if (observer) observer.observe(page);
    return () => {
      window.removeEventListener('resize', sync);
      if (observer) observer.disconnect();
    };
  }, []);
  return [ref, style] as const;
}

/** 备份与恢复对话框：列表与导出两个面板，可选择包含内容、按冲突策略分段恢复，也能删除和补装插件。 */
export function BackupDialog(props: BackupDialogProps) {
  const { t, bridge, pickDirectory, mode, preview, fallbackDir, onClose, onChanged } = props;
  const [overlayRef, overlayStyle] = usePanelOverlayStyle();
  const [panel, setPanel] = React.useState(mode === 'export' ? 'export' : 'list');
  const [list, setList] = React.useState([] as BackupFileRow[]);
  const [selected, setSelected] = React.useState('');
  const [info, setInfo] = React.useState(null as BackupPreview | null);
  const [include, setInclude] = React.useState({ settings: true, trash: true, notifications: true, plugins: true });
  const [conflict, setConflict] = React.useState('skip');
  const [busy, setBusy] = React.useState(false);
  const [stages, setStages] = React.useState(null);
  const [pluginStates, setPluginStates] = React.useState({} as Record<string, PluginInstallState>);
  const [done, setDone] = React.useState(false);
  const [restoreResult, setRestoreResult] = React.useState(null);
  const [error, setError] = React.useState('');
  const [saveDir, setSaveDir] = React.useState('');
  const [deleteTarget, setDeleteTarget] = React.useState(null);
  const [deleting, setDeleting] = React.useState(false);
  const [deleteAnchor, setDeleteAnchor] = React.useState(null);
  const [deletePos, setDeletePos] = React.useState(null);
  const deletePopRef = React.useRef(null);
  const deleteCancelRef = React.useRef(null);
  const fileInputRef = React.useRef(null);
  const [installCopied, setInstallCopied] = React.useState(false);
  const installCopiedRef = React.useRef(null);
  const previewBodyRef = React.useRef(null);
  const progressRef = React.useRef(null);
  const closeDelete = () => { setDeleteTarget(null); setDeleteAnchor(null); setDeletePos(null); };
  const [backupName] = React.useState(() => backupFileNameNow());
  const [pathError, setPathError] = React.useState('');
  const cancelRef = React.useRef(false);

  let noticeCount = 0;
  try { noticeCount = readNotifyLog().length; } catch { noticeCount = 0; }
  const trashSize = Number(preview?.trash?.size) || 0;
  const estimate = 0.2 + trashSize / 1048576 + (include.notifications ? 0.05 : 0) + (include.plugins ? 0.02 : 0);
  const defaultDir = preview?.backupDir || fallbackDir || '';
  const effectiveDir = saveDir || defaultDir;
  const introParts = String(t('backupExportIntro')).split('{fmt}');

  React.useEffect(() => {
    if (mode !== 'restore') return undefined;
    let alive = true;
    (async () => {
      try {
        const raw = await bridge.api('backupList', {});
        if (!alive) return;
        const files = Array.isArray(raw) ? (raw as BackupFileRow[]) : [];
        setList(files);
        if (files[0]) setSelected(files[0].name);
      } catch (error) { if (alive) setError(errorText(error)); }
    })();
    return () => { alive = false; };
  }, []);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  React.useEffect(() => {
    if (!deleteTarget) return undefined;
    const onDown = (event: PointerEvent) => {
      if (deletePopRef.current && deletePopRef.current.contains(event.target)) return;
      if (deleteAnchor && deleteAnchor.contains && deleteAnchor.contains(event.target)) return;
      closeDelete();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); closeDelete(); } };
    const onScroll = () => closeDelete();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [deleteTarget, deleteAnchor]);

  React.useLayoutEffect(() => {
    if (!deleteTarget || !deleteAnchor || !deletePopRef.current) return;
    const a = deleteAnchor.getBoundingClientRect();
    const b = deletePopRef.current.getBoundingClientRect();
    const margin = 8;
    let left = a.left + a.width / 2 - b.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - b.width - margin));
    let top = a.top - b.height - margin;
    let side = 'top';
    if (top < margin) { top = a.bottom + margin; side = 'bottom'; }
    setDeletePos({ left, top, side });
  }, [deleteTarget, deleteAnchor, deleting]);

  React.useEffect(() => {
    if (deleteTarget && deleteCancelRef.current) deleteCancelRef.current.focus();
  }, [deleteTarget]);

  const doExport = async () => {
    setBusy(true); setError('');
    try {
      const result = await bridge.api('backupCreate', {
        trash: include.trash,
        notifications: include.notifications,
        notificationLog: include.notifications ? readNotifyLog() : [],
        plugins: include.plugins,
        dir: effectiveDir || undefined,
        name: backupName,
      });
      if (onChanged) onChanged();
      onClose();
      showActionNote(
        null,
        t('backupExportedToast').replace('{name}', String(asRecord(result).name || t('backupExportTitle'))),
        'success',
      );
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };

  const deleteBackup = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true); setError('');
    try {
      await bridge.api('backupDelete', { name: deleteTarget.name });
      closeDelete();
      const raw = await bridge.api('backupList', {});
      const next = Array.isArray(raw) ? (raw as BackupFileRow[]) : [];
      setList(next);
      setSelected((current: string) => next.some((file) => file.name === current) ? current : (next[0]?.name || ''));
      if (onChanged) onChanged();
    } catch (error) { setError(errorText(error)); }
    finally { setDeleting(false); }
  };

  const pick = async (name: string) => {
    setSelected(name);
    if (mode !== 'restore') return;
    setBusy(true); setError('');
    try {
      const value = await bridge.api('backupInspect', { name });
      setInfo(value as BackupPreview);
      setPanel('preview');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };

  const chooseOtherFile = () => {
    if (busy) return;
    if (!fileInputRef.current) return;
    fileInputRef.current.value = '';
    fileInputRef.current.click();
  };

  const onFilePicked = async (event: { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    const file = input.files && input.files[0];
    if (input) input.value = '';
    if (!file) return;
    if (!/\.tar\.gz$/i.test(file.name)) { setError(t('backupPickOtherInvalid')); return; }
    setSelected('');
    setBusy(true); setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('read failed'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : '';
      if (!base64) throw new Error(t('backupPickOtherInvalid'));
      const imported = asRecord(await bridge.api('backupImport', { name: file.name, data: base64 }));
      const inspected = (await bridge.api('backupInspect', { name: imported.name })) as BackupPreview;
      const row: BackupFileRow = { name: String(imported.name || ''), size: Number(imported.size) || 0, mtime: Date.now() };
      setList((current: BackupFileRow[]) => [row].concat(current.filter((item: BackupFileRow) => item.name !== row.name)));
      setInfo(inspected);
      setPanel('preview');
      if (onChanged) onChanged();
    } catch (error) {
      const message = errorText(error);
      setError(/Unknown method:\s*backupImport/.test(message) ? t('backupNeedRestart') : message);
    }
    finally { setBusy(false); }
  };

  const copyInstallCommands = () => {
    const missing: BackupPluginRow[] = (info?.plugins || []).filter((item: BackupPluginRow) => !item.installed);
    const text = missing.length
      ? missing.map((item) => `pnpm add ${item.name}@${item.version || 'latest'}`).join('\n')
      : t('backupNoMissingPlugins');
    void copyPlainText(text).then(() => {
      setInstallCopied(true);
      if (installCopiedRef.current) clearTimeout(installCopiedRef.current);
      installCopiedRef.current = setTimeout(() => setInstallCopied(false), 1800);
    });
  };

  const chooseDir = async () => {
    if (busy) return;
    if (typeof pickDirectory !== 'function') {
      setSaveDir(defaultDir);
      setPathError(t('backupPickDirFailed'));
      return;
    }
    try {
      const picked = await pickDirectory();
      if (typeof picked === 'string' && picked.trim()) {
        setSaveDir(picked.trim());
        setPathError('');
        return;
      }
      // 用户取消：保持当前路径，不报错。
      setPathError('');
    } catch {
      setSaveDir(defaultDir);
      setPathError(t('backupPickDirFailed'));
    }
  };

  const runRestore = async () => {
    setBusy(true); setError('');
    cancelRef.current = false;
    setPluginStates({});
    setDone(false);
    setRestoreResult(null);
    const plan = {
      settings: include.settings ? 'pending' : 'skip',
      trash: include.trash ? 'pending' : 'skip',
      notifications: include.notifications ? 'pending' : 'skip',
      plugins: include.plugins && Array.isArray(info?.plugins) && info.plugins.length > 0 ? 'pending' : 'skip',
    };
    setStages({ ...plan });
    const base = { name: selected, path: info?.source || undefined, conflict };
    const merged: BackupRestoreDraft = { settings: false, trash: { added: 0, skipped: 0, overwritten: 0, renamed: 0 }, notifications: [], plugins: [] };
    const publish = () => setRestoreResult({ ...merged, trash: { ...merged.trash }, notifications: [...merged.notifications], plugins: [...merged.plugins] });
    const runStep = async (step: keyof BackupStages, flags: Record<string, unknown>): Promise<unknown> => {
      if (plan[step] === 'skip') return null;
      setStages((s: BackupStages) => ({ ...s, [step]: 'running' }));
      try {
        const value = await bridge.api('backupRestore', { ...base, ...flags, step });
        setStages((s: BackupStages) => ({ ...s, [step]: 'done' }));
        return value;
      } catch (error) {
        setStages((s: BackupStages) => ({ ...s, [step]: 'fail' }));
        throw error;
      }
    };
    try {
      const settingsValue = await runStep('settings', { settings: true });
      if (settingsValue) { merged.settings = true; publish(); }
      const trashValue = await runStep('trash', { trash: true });
      const trashPatch = asRecord(asRecord(trashValue).trash);
      if (trashValue && asRecord(trashValue).trash) {
        merged.trash = {
          added: Number(trashPatch.added ?? merged.trash.added),
          skipped: Number(trashPatch.skipped ?? merged.trash.skipped),
          overwritten: Number(trashPatch.overwritten ?? merged.trash.overwritten),
          renamed: Number(trashPatch.renamed ?? merged.trash.renamed),
        };
        publish();
      }
      const notifyValue = await runStep('notifications', { notifications: true });
      if (notifyValue) {
        const rows = asRecord(notifyValue).notifications;
        merged.notifications = Array.isArray(rows) ? (rows as NotifyLogRow[]) : [];
        publish();
        try {
          const current = readNotifyLog();
          const ids = new Set(current.map((item) => item.id));
          const incoming = merged.notifications.filter((item) => Boolean(item.id) && !ids.has(item.id));
          if (incoming.length > 0) publishNotifyLog([...incoming, ...current].slice(0, 500));
        } catch {
          /* 通知合并只作尽力处理 */
        }
      }
      if (plan.plugins !== 'skip') {
        setStages((s: BackupStages) => ({ ...s, plugins: 'running' }));
        const plugins: BackupPluginRow[] = Array.isArray(info?.plugins) ? info.plugins : [];
        let failed = 0;
        for (const item of plugins) {
          if (cancelRef.current) {
            setPluginStates((s: Record<string, PluginInstallState>) => ({ ...s, [item.name]: { status: 'cancelled' } }));
            continue;
          }
          if (item.installed) {
            setPluginStates((s: Record<string, PluginInstallState>) => ({ ...s, [item.name]: { status: 'keep', version: item.currentVersion } }));
            continue;
          }
          setPluginStates((s: Record<string, PluginInstallState>) => ({ ...s, [item.name]: { status: 'installing' } }));
          try {
            const value = asRecord(await bridge.api('installPlugin', { name: item.name, version: item.version, enabled: item.enabled !== false }));
            if (value.ok) setPluginStates((s: Record<string, PluginInstallState>) => ({ ...s, [item.name]: { status: 'ok' } }));
            else { failed += 1; setPluginStates((s: Record<string, PluginInstallState>) => ({ ...s, [item.name]: { status: 'err', message: String(asRecord(value.result).message || '') } })); }
          } catch (error) {
            failed += 1;
            setPluginStates((s: Record<string, PluginInstallState>) => ({ ...s, [item.name]: { status: 'err', message: errorText(error) } }));
          }
        }
        setStages((s: BackupStages) => ({ ...s, plugins: failed ? 'fail' : 'done' }));
      }
      setDone(true);
      if (onChanged) onChanged();
    } catch (error) {
      setError(errorText(error));
      setDone(true);
    } finally { setBusy(false); }
  };

  const h = React.createElement;

  /** 路径按分隔符拆开渲染，只在分隔符后留可断点；文件名整段不断，任何目录长度都不会被劈开。 */
  const pathValueNodes = (dir: string, name: string) => {
    const nodes: unknown[] = [];
    const clean = dir.replace(/[\\/]+$/, '');
    if (clean) {
      clean.split(/([\\/])/).forEach((part: string, index: number) => {
        if (!part) return;
        nodes.push(h(React.Fragment, { key: 'p' + index }, part));
        if (/^[\\/]$/.test(part)) nodes.push(h('wbr', { key: 'w' + index }));
      });
      // 目录末尾的分隔符在去尾时被削掉了，补回来并留一个断点。
      nodes.push(h(React.Fragment, { key: 'sep' }, '\\'));
      nodes.push(h('wbr', { key: 'wfile' }));
    }
    nodes.push(h('span', { key: 'file', className: 'ss-bkpathfile' }, name));
    return nodes;
  };
  const closeBtn = h('button', { type: 'button', className: 'ss-bkclose', 'aria-label': t('backupClose'), onClick: () => { if (!busy) onClose(); } },
    h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': 'true' },
      h('path', { d: 'M3 3l6 6M9 3l-6 6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' })));

  const backupPluginName = (item: BackupPluginRow): string =>
    String(item?.titleZh || item?.titleEn || (typeof item?.title === 'string' ? item.title : '') || item?.name || '');
  const backupPluginLabel = (item: BackupPluginRow) => {
    const title = backupPluginName(item);
    const name = String(item?.name || '');
    const withPkg = Boolean(name) && title !== name && !title.toLowerCase().includes(name.toLowerCase());
    const text = withPkg ? `${title}（${name}）` : title;
    return h(Tip, { text, overflowOnly: true, delay: 300, bubbleClass: 'ss-tip-name' },
      h('span', { className: 'pnamemain' }, title, withPkg ? h('span', { className: 'pkg' }, `（${name}）`) : null));
  };

  const checkbox = (key: string, label: unknown, hint?: unknown, meta?: unknown, disabled?: boolean) => h('label', { className: 'ss-bkcheck' },
    h('input', { type: 'checkbox', checked: include[key], disabled: disabled || busy, onChange: (event: { target: HTMLInputElement }) => setInclude((s: Record<string, boolean>) => ({ ...s, [key]: event.target.checked })) }),
    h('span', { className: 'ss-bkmain' }, label,
      hint ? h('span', { className: 'ss-bkmeta', style: { display: 'block', marginTop: 2 } }, hint) : null),
    meta ? h('span', { className: 'ss-bkcheckmeta' }, meta) : null);

  const stageRow = (label: unknown, status?: BackupStageStatus, meta?: unknown) => h('div', { className: 'ss-bkstage' + (status ? ' ' + status : '') },
    h('span', { className: 'sicon' }, status === 'done' ? '✓' : status === 'fail' ? '!' : ''),
    h('span', null, label),
    h('span', { className: 'smeta' }, meta || ''));

  const restoreStarted = Boolean(stages);
  // 点「开始恢复」后进度卡片才挂载，把它滚进视野，省得用户自己往下翻。
  React.useEffect(() => {
    if (!restoreStarted) return;
    const body = previewBodyRef.current;
    const card = progressRef.current;
    if (!body || !card) return;
    const offset = card.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTop = Math.max(0, offset - 16);
  }, [restoreStarted]);
  const failedPluginCount = Object.values(pluginStates as Record<string, PluginInstallState>).filter((value) => value.status === 'err').length;
  const keepText = (item: BackupPluginRow) => (item.currentVersion ? t('backupKeep').replace('{v}', item.currentVersion) : t('backupKept'));
  const pluginStatusOf = (item: BackupPluginRow) => {
    if (!restoreStarted) {
      return !item.installed ? t('backupInstall') : item.currentVersion === item.version ? t('backupAlready') : keepText(item);
    }
    const state = pluginStates[item.name]?.status || (item.installed ? 'keep' : 'pending');
    if (state === 'installing') return t('loading');
    if (state === 'ok') return t('backupInstalled');
    if (state === 'err') return t('backupInstallFailed').replace('{reason}', pluginStates[item.name]?.message || '');
    if (state === 'cancelled') return t('backupCancelled');
    if (state === 'keep') return keepText(item);
    return t('backupInstall');
  };
  const pluginStatusClass = (item: BackupPluginRow) => {
    if (!restoreStarted) return '';
    const state = pluginStates[item.name]?.status;
    return state === 'ok' ? ' ok' : state === 'err' ? ' err' : '';
  };
  const installedNow = Object.values(pluginStates as Record<string, PluginInstallState>).filter((value) => value.status === 'ok').length;
  const failedNow = Object.values(pluginStates as Record<string, PluginInstallState>).filter((value) => value.status === 'err').length;
  const trashRestored = restoreResult
    ? (Number(restoreResult.trash?.added || 0) + Number(restoreResult.trash?.overwritten || 0) + Number(restoreResult.trash?.renamed || 0))
    : 0;
  const trashTotal = Number(info?.manifest?.contents?.trash?.count || 0);
  const mergedCount = Number(restoreResult?.notifications?.length || 0);
  const stageMetaFor = (name: keyof BackupStages, status?: BackupStageStatus) => {
    if (status === 'running') {
      if (name === 'notifications') return t('backupStageMerging');
      if (name === 'plugins') return t('backupStageInstalling');
      return t('backupStageRunning');
    }
    if (status === 'skip') return t('backupStageSkipped');
    if (status === 'fail') return t('backupStageFailed');
    if (status !== 'done') return t('backupStageWaiting');
    if (name === 'settings') return t('backupStageDone');
    if (name === 'trash') return trashTotal > 0 ? `${trashRestored}/${trashTotal}` : t('backupStageDone');
    if (name === 'notifications') return mergedCount > 0 ? t('backupMergedCount').replace('{n}', String(mergedCount)) : t('backupStageDone');
    return (installedNow > 0 || failedNow > 0)
      ? (installedNow > 0 ? t('backupInstalledCount').replace('{n}', String(installedNow)) : '') + (failedNow > 0 ? t('backupFailedCount').replace('{n}', String(failedNow)) : '')
      : t('backupStageDone');
  };
  const stageStatuses = stages ? [stages.settings, stages.trash, stages.notifications, stages.plugins] : [];
  const progressPct = done ? 100 : stages
    ? Math.min(99, stageStatuses.filter((status) => status === 'done' || status === 'skip').length * 25 + (stageStatuses.includes('running') ? 12 : 0))
    : 0;

  const optionRow = (key: string, label: unknown, hint?: unknown, meta?: unknown, disabled?: boolean) => h('label', { className: 'ss-bkoption' },
    h('input', { type: 'checkbox', checked: include[key], disabled: disabled || busy, onChange: (event: { target: HTMLInputElement }) => setInclude((s: Record<string, boolean>) => ({ ...s, [key]: event.target.checked })) }),
    h('span', { className: 'ss-bkoptionlabel' }, label),
    hint ? h('span', { className: 'ss-bkoptionhint' }, hint) : null,
    meta ? h('span', { className: 'ss-bkoptionmeta' }, meta) : null);

  const exportPanel = h(React.Fragment, null,
    h('div', { className: 'ss-bkhead' }, h('div', null, h('h3', null, t('backupExportTitle')), h('p', null, introParts[0], h('span', { className: 'ss-bkfiletype' }, '.tar.gz'), introParts[1])), closeBtn),
    h('div', { className: 'ss-bkbody' },
      optionRow('settings', t('backupSettings'), t('backupSettingsHint'), h('span', { className: 'ss-bktag' }, t('backupMust')), true),
      optionRow('trash', t('backupTrash'), t('backupTrashHintLine'), t('backupTrashHint').replace('{n}', String(preview?.trash?.count ?? 0)).replace('{size}', fmtBytes(trashSize))),
      optionRow('notifications', t('backupNotifications'), t('backupNotificationsHintLine'), t('backupNotificationsHint').replace('{n}', String(noticeCount))),
      optionRow('plugins', t('backupPlugins'), t('backupPluginsHintLine'), t('backupPluginsHint').replace('{n}', String(preview?.plugins?.length ?? 0))),
      h('div', { className: 'ss-bkestimate' },
        h('div', { className: 'ss-bkestmain' }, t('backupEstimate').replace('{size}', estimate.toFixed(1) + ' MB')),
        h('div', { className: 'ss-bkesthint' }, t('backupEstimateHint'))),
      h('div', { className: 'ss-bkpath' },
        h('div', { className: 'ss-bkpathhead' },
          h('span', { className: 'ss-bkpathlabel' }, t('backupSaveDirLabel')),
          h('span', { className: 'ss-bkpathactions' },
            h('button', { type: 'button', className: 'ss-btn tiny', disabled: busy, onClick: () => setSaveDir(defaultDir) }, t('backupRestoreDefault')),
            h('button', { type: 'button', className: 'ss-btn tiny', disabled: busy, onClick: () => { if (!busy) void chooseDir(); } }, t('backupChange')))),
        h('div', { className: 'ss-bkpathvalue' }, pathValueNodes(effectiveDir, backupName))),
      pathError ? h('div', { className: 'ss-bkwarn' }, pathError) : null,
      error ? h('div', { className: 'ss-bkwarn' }, error) : null),
    h('div', { className: 'ss-bkfoot' },
      h('button', { type: 'button', className: 'ss-btn', onClick: () => { if (!busy) onClose(); } }, t('cancel')),
      h('button', { type: 'button', className: 'ss-btn primary', disabled: busy, onClick: doExport }, busy ? t('loading') : t('backupExportSave'))));

  const listPanel = h(React.Fragment, null,
    h('input', { ref: fileInputRef, type: 'file', accept: '.tar.gz,.tgz,application/gzip', style: { display: 'none' }, onChange: onFilePicked }),
    h('div', { className: 'ss-bkhead' }, h('div', null, h('h3', null, t('backupRestoreTitlePick')), h('p', null, t('backupRestoreIntro'))), closeBtn),
    h('div', { className: 'ss-bkbody' },
      h('div', { className: 'ss-bkselectcard' },
        h('div', { className: 'ss-bkgroup' }, t('backupSelect')),
        list.length === 0 ? h('div', { className: 'ss-bkempty' }, t('backupEmpty')) : h('div', { className: 'ss-bklist' }, list.map((item: BackupFileRow) => h('div', { key: item.name, className: 'ss-bkrow' + (selected === item.name ? ' on' : ''), onClick: () => { if (!busy) setSelected(item.name); }, onDoubleClick: () => { if (!busy) void pick(item.name); } },
          h('div', { className: 'ss-bkname' }, item.name, h('div', { className: 'ss-bkrowmeta' }, fmtBytes(item.size) + ' · ' + new Date(item.mtime).toLocaleString())),
          h('button', { type: 'button', className: 'ss-bkdel', disabled: busy, 'aria-label': t('backupDeleteAria').replace('{name}', item.name), onClick: (event: { stopPropagation(): void; currentTarget: Element }) => { event.stopPropagation(); if (busy) return; if (deleteTarget && deleteTarget.name === item.name) { closeDelete(); return; } setDeletePos(null); setDeleteAnchor(event.currentTarget); setDeleteTarget(item); } },
            h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
              h('path', { d: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          h('span', { className: 'ss-bkpick' })))),
        h('div', { className: 'ss-bkpickerfoot' },
          h('div', null, t('backupListHint').replace('{n}', String(list.length))),
          h('span', { className: 'ss-link', onClick: () => { if (!busy) void chooseOtherFile(); } }, t('backupFromOther')))),
      error ? h('div', { className: 'ss-bkwarn' }, error) : null),
    h('div', { className: 'ss-bkfoot' },
      h('button', { type: 'button', className: 'ss-btn', onClick: () => { if (!busy) onClose(); } }, t('cancel')),
      h('button', { type: 'button', className: 'ss-btn primary', disabled: busy || !selected, onClick: () => { if (selected) void pick(selected); } }, t('backupOk'))));

  const previewPanel = h(React.Fragment, null,
    h('div', { className: 'ss-bkhead' }, h('div', null, h('h3', null, t('backupRestoreTitlePreview')), h('p', null, t('backupRestoreIntro'))), closeBtn),
    h('div', { className: 'ss-bkbody', ref: previewBodyRef },
      h('dl', { className: 'ss-bkkv' },
        h('dt', null, t('backupFileLabel')), h('dd', { className: 'ss-bkfile' }, h('span', null, info?.name || ''), h('span', { className: 'ss-link', onClick: () => { if (!busy) setPanel('list'); } }, t('backupReselect'))),
        h('dt', null, t('backupInfo')), h('dd', null, fmtBytes(info?.size || 0), ' ', h('span', { className: 'ss-bktag' }, t('backupCheckOk')), ' · ', info?.manifest?.createdAt ? new Date(info.manifest.createdAt).toLocaleString() : ''),
        h('dt', null, t('backupSource')), h('dd', null, t('backupSourceValue').replace('{v}', info?.manifest?.pluginVersion || '').replace('{host}', info?.manifest?.dshVersion || ''))),
      h('div', { className: 'ss-bkrule' }),
      h('div', { className: 'ss-bkgroup' }, t('backupContents')),
      checkbox('settings', t('backupSettings'), null, t('backupSettingsMeta'), !info?.manifest),
      checkbox('trash', t('backupTrash'), null, info?.manifest?.contents?.trash ? t('backupTrashHint').replace('{n}', String(info.manifest.contents.trash.count)).replace('{size}', fmtBytes(info.manifest.contents.trash.size)) : null, !info?.manifest?.contents?.trash),
      checkbox('notifications', t('backupNotifications'), null, info?.notificationCount ? t('backupNotificationsMeta') : null, !info?.notificationCount),
      h('div', { className: 'ss-bkrule' }),
      h('div', { className: 'ss-bkgroup ss-bkconflictrow' }, h('span', null, t('backupConflict')), h('div', { className: 'ss-bkradios' }, [['skip', t('backupSkip')], ['overwrite', t('backupOverwrite')], ['rename', t('backupRename')]].map(([id, label]) => h('label', { key: id, className: 'ss-bkradio' }, h('input', { type: 'radio', name: 'ss-bk-conflict', checked: conflict === id, disabled: busy, onChange: () => setConflict(id) }), label)))),
      h('div', { className: 'ss-bkmeta ss-bkconflicthint' }, t('backupConflictHint')),
      info?.plugins?.length ? h(React.Fragment, null,
        h('div', { className: 'ss-bkrule' }),
        h('div', { className: 'ss-bkgroup' }, h('span', null, t('backupPluginsTitle')), h('button', { type: 'button', className: 'ss-btn tiny', onClick: copyInstallCommands }, installCopied ? t('backupCopied') : t('backupCopyInstall'))),
        h('div', { className: 'ss-bkmeta ss-bkpluginshint' }, t('backupPluginsHint2')),
        h('div', { className: 'ss-bkplugins' }, info.plugins.map((item: BackupPluginRow) => h('div', { key: item.name, className: 'ss-bkplugin' },
          h('div', { className: 'pnamecell' }, backupPluginLabel(item)),
          h('span', { className: 'pver' }, item.version || ''),
          h('span', { className: 'pstate' + (item.enabled ? '' : ' off') }, item.enabled ? t('tagEnabled') : t('tagDisabled')),
          h('span', { className: 'pstatus' + pluginStatusClass(item) }, pluginStatusOf(item)))))) : null,
      restoreStarted ? h('div', { className: 'ss-bkprogress', ref: progressRef },
        h('div', { className: 'ss-bkprogresshead' },
          h('span', null, t('backupProgress')),
          h('span', { className: 'ss-bkprogressmeta' },
            done
              ? (error ? t('backupInterrupted') : h(React.Fragment, null, t('backupDataRestored'), failedPluginCount ? h('span', { className: 'bad' }, t('backupFailedCount').replace('{n}', String(failedPluginCount))) : null))
              : t('backupInProgress'))),
        stageRow(t('backupStageSettings'), stages.settings, stageMetaFor('settings', stages.settings)),
        stageRow(t('backupStageTrash'), stages.trash, stageMetaFor('trash', stages.trash)),
        stageRow(t('backupStageNotifications'), stages.notifications, stageMetaFor('notifications', stages.notifications)),
        stageRow(t('backupStagePlugins'), stages.plugins, stageMetaFor('plugins', stages.plugins)),
        h('div', { className: 'ss-bkprogressbar' }, h('i', { style: { width: progressPct + '%' } })),
        stages.plugins === 'running' && !cancelRef.current ? h('div', { className: 'ss-bkprogressactions' }, h('button', { type: 'button', className: 'ss-btn tiny', onClick: () => { cancelRef.current = true; } }, t('backupCancelRemaining'))) : null) : null,
      h('div', { className: 'ss-bkwarn' }, t('backupWarn')),
      error ? h('div', { className: 'ss-bkwarn' }, error) : null),
    h('div', { className: 'ss-bkfoot' },
      !restoreStarted ? h(React.Fragment, null,
        h('button', { type: 'button', className: 'ss-btn', disabled: busy, onClick: () => setPanel('list') }, t('backupBack')),
        h('button', { type: 'button', className: 'ss-btn primary', disabled: busy, onClick: runRestore }, busy ? t('loading') : t('backupStart')))
      : done ? h(React.Fragment, null,
        h('button', { type: 'button', className: 'ss-btn', onClick: onClose }, t('backupClose')),
        h('button', { type: 'button', className: 'ss-btn primary', onClick: onClose }, t('backupDone')))
      : h(React.Fragment, null,
        h('button', { type: 'button', className: 'ss-btn primary', disabled: true }, t('backupInProgress')))));

  const body = panel === 'export' ? exportPanel : panel === 'list' ? listPanel : previewPanel;
  const deleteBubble = deleteTarget ? h('div', { ref: deletePopRef, className: 'ss-bkdeletepop' + (deletePos?.side === 'bottom' ? ' bottom' : ''), style: { left: deletePos?.left ?? 0, top: deletePos?.top ?? 0, visibility: deletePos ? 'visible' : 'hidden' }, role: 'dialog', 'aria-modal': 'false', 'aria-label': t('backupDeleteTitle') },
    h('div', { className: 'ss-bkdeletepoptitle' }, t('backupDeleteTitle')),
    h('div', { className: 'ss-bkdeletepopname' }, deleteTarget.name),
    h('div', { className: 'ss-bkdeletepophint' }, t('backupDeleteHint')),
    h('div', { className: 'ss-bkdeletepopactions' },
      h('button', { ref: deleteCancelRef, type: 'button', className: 'ss-btn', onClick: closeDelete }, t('cancel')),
      h('button', { type: 'button', className: 'ss-btn danger', disabled: deleting, onClick: () => void deleteBackup() }, deleting ? t('loading') : t('backupDelete')))) : null;
  // 仅点「确定」后的详情面板内容超长（备份信息 + 恢复项 + 冲突 + 插件清单），
  // 需要锁定高度让正文内部滚动、底部按钮留在可视区；选文件与导出面板按内容高自适应。
  const modalClass = panel === 'export' || panel === 'list' ? 'ss-bkmodal ss-bkmodal-fit' : 'ss-bkmodal ss-bkmodal-scroll';
  // 这个对话框永远开在已有遮罩的宿主之上（管家面板弹窗自己的遮罩，或官方设置窗口的遮罩），
  // 所以只画自己的面板，不再叠一层遮罩把背景压黑。
  return h('div', { ref: overlayRef, className: 'ss-overlay ss-overlay-flat', style: overlayStyle ?? undefined, onMouseDown: (event: { target: unknown; currentTarget: unknown }) => { if (event.target === event.currentTarget && !busy) onClose(); } }, h('div', { className: modalClass }, body, deleteBubble));
}
