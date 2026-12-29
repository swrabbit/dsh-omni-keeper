/**
 * 导出动作：单会话导出对话框、合并导出、统计 CSV 导出，以及格式清单与文件名规则。
 *
 * 原先是 MainPanel 内的一组闭包函数（openExport / runExport / openMergeExport / runMergeExport /
 * exportStatsCsv 等），依赖 state 与动作；搬成工厂后由 MainPanel 传入 deps 并解构返回值。
 */
import { mergeExportBodies } from '../views/export-merge.js';
import { asRecord, fmtStamp } from '../core/format.js';
import type { ExportFormatRow } from '../ui/dialogs.js';
import type { SessionListRow } from '../views/sessions/sessions-tab.js';
import type { Bootstrap } from '../../types/api-types.js';
import type { KeeperState } from '../../types/state.js';
import type { StatsSessionLike } from '../core/stats.js';
import type { ActionNoteTone } from '../ui/action-notes.js';
import type { ToastState } from '../ui/primitives.js';

/** 单会话可选的导出格式。 */
export const EXPORT_FORMATS: ExportFormatRow[] = [
  { id: 'md', labelKey: 'exportFormatMd', hintKey: 'exportFormatMdHint' },
  { id: 'txt', labelKey: 'exportFormatTxt', hintKey: 'exportFormatTxtHint' },
  { id: 'html', labelKey: 'exportFormatHtml', hintKey: 'exportFormatHtmlHint' },
  { id: 'jsonl', labelKey: 'exportFormatJsonl', hintKey: 'exportFormatJsonlHint' },
  { id: 'zstd', labelKey: 'exportFormatZstd', hintKey: 'exportFormatZstdHint' },
];

/** 合并导出支持的格式：文本类与 HTML 可以拼成一个文件；原始 zstd 是二进制，不纳入合并。 */
export const MERGE_EXPORT_FORMATS: string[] = ['md', 'txt', 'html', 'jsonl'];

/** 状态摘要只需要三个布尔位。 */
export interface StatsStatusSessionLike {
  running?: unknown;
  archived?: unknown;
  blank?: unknown;
}

/** 导出动作层入参：选中会话、bridge 与轻提示由外壳注入。 */
export interface ExportActionsDeps {
  t: (key: string) => string;
  bridge: {
    api(method: string, payload?: unknown): Promise<any>;
    download(fileName: string, content: unknown, mime: string): Promise<boolean>;
  };
  boot: Bootstrap | null;
  sessions: SessionListRow[];
  selected: Set<string>;
  exportAnchorRef: { current: HTMLElement | null };
  exportFormat: string;
  exportTarget: SessionListRow | null;
  exportMerge: SessionListRow[] | null;
  setExportTarget: (value: SessionListRow | null) => void;
  setExportFormat: (value: string) => void;
  setExportMerge: (value: SessionListRow[] | null) => void;
  setBusy: (value: boolean) => void;
  setToast: (value: ToastState | null) => void;
  setBoot: (updater: (previous: Bootstrap | null) => Bootstrap | null) => void;
  notifyNote: (target: unknown, text: unknown, tone?: ActionNoteTone | null) => void;
  stats: { filtered: StatsSessionLike[] };
}

/** 会话状态摘要文案（统计表与 CSV 共用）。 */
export function statsStatusText(t: (key: string) => string, session: StatsStatusSessionLike) {
  return (
    [
      session.running ? t('running') : '',
      session.archived ? t('archived') : '',
      session.blank ? t('blank') : '',
    ]
      .filter(Boolean)
      .join(' / ') || '—'
  );
}

/** 造导出动作：单会话导出、合并导出与统计 CSV，统一处理格式校验、文件名与失败提示。 */
export function createExportActions(deps: ExportActionsDeps) {
  const {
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
  } = deps;

  const mergeExportFormats = () => EXPORT_FORMATS.filter((item) => MERGE_EXPORT_FORMATS.includes(item.id));

  const defaultExportFormat = (): string => {
    const settings = boot && boot.state ? boot.state.settings : null;
    const preferred = settings ? String(settings.defaultExportFormat || '') : '';
    return EXPORT_FORMATS.some((item) => item.id === preferred) ? preferred : 'md';
  };

  const exportExtension = (format: string) => (format === 'zstd' ? 'jsonl.zstd' : format);

  const exportFileNameFor = (session: SessionListRow | null | undefined, format: string) => {
    const ms = session && typeof session.updatedAt === 'number' ? session.updatedAt : Date.now();
    const date = new Date(ms);
    const pad = (value: number) => String(value).padStart(2, '0');
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const safe = String((session && session.title) || '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/[_\s]+/g, '_')
      .replace(/^[_\s.]+|[_\s.]+$/g, '')
      .slice(0, 80);
    const shortId = String((session && session.id) || '').replace(/^session-/, '').slice(0, 8);
    return `${day}_${safe || t('exportUntitled')}_${shortId}.${exportExtension(format)}`;
  };

  // 宿主会声明自己能渲染哪些格式。早于该菜单的宿主返回空列表，
  // 此时客户端宁可不开对话框，也不下载文件名和内容对不上的文件。
  const hostExportFormats = (): string[] => (boot && Array.isArray(boot.exportFormats) ? boot.exportFormats : []);
  const hostExportReady = () => hostExportFormats().length > 0;

  const openExport = (session: SessionListRow | null, event: { currentTarget?: unknown } | null) => {
    exportAnchorRef.current = event && event.currentTarget ? (event.currentTarget as HTMLElement) : null;
    if (!hostExportReady()) {
      notifyNote(exportAnchorRef.current, t('exportHostRestart'), 'warning');
      return;
    }
    setExportTarget(session);
    setExportFormat(defaultExportFormat());
  };

  const saveExportDefault = async () => {
    if (!exportFormat) return;
    setBusy(true);
    try {
      const saved = await bridge.api('saveSettings', { settings: { defaultExportFormat: exportFormat } });
      const persisted = saved && saved.state && saved.state.settings
        ? saved.state.settings.defaultExportFormat
        : undefined;
      if (persisted !== exportFormat) {
        setToast({ text: t('exportDefaultRestart') });
        return;
      }
      setBoot((previous) => (previous
        ? {
            ...previous,
            state: {
              ...previous.state,
              settings: {
                ...(previous.state && previous.state.settings ? previous.state.settings : {}),
                defaultExportFormat: exportFormat,
              } as KeeperState['settings'],
            },
          }
        : previous));
      const option = EXPORT_FORMATS.find((item) => item.id === exportFormat);
      setToast({ text: t('exportDefaultSaved').replace('{name}', option ? t(option.labelKey) : exportFormat) });
    } catch (error) {
      setToast({ text: String(asRecord(error).message ?? '') || String(error), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const runExport = async () => {
    const target = exportTarget;
    if (!target) return;
    setBusy(true);
    try {
      const value = await bridge.api('exportSession', {
        sessionId: target.id,
        format: exportFormat,
        title: target.title,
        updatedAt: target.updatedAt,
      });
      if (!value || value.format !== exportFormat) {
        notifyNote(exportAnchorRef.current, t('exportHostRestart'), 'warning');
        return;
      }
      let content = value.content != null ? value.content : '';
      if (value.encoding === 'base64') {
        const binary = atob(String(content));
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        content = bytes;
      }
      const fileName = exportFileNameFor(target, exportFormat);
      const saved = await bridge.download(fileName, content, value.mime || 'application/octet-stream');
      if (!saved) return;
      setExportTarget(null);
      notifyNote(exportAnchorRef.current, t('exportDone'), 'success');
    } catch (error) {
      notifyNote(exportAnchorRef.current, String(asRecord(error).message ?? '') || String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const mergeExportFileName = (format: string) => {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const count = exportMerge ? exportMerge.length : 0;
    return `${day}_dsh-omni-keeper_merge_${count}.${exportExtension(format)}`;
  };

  const openMergeExport = (event: { currentTarget?: unknown } | null) => {
    exportAnchorRef.current = event && event.currentTarget ? (event.currentTarget as HTMLElement) : null;
    if (!hostExportReady()) {
      notifyNote(exportAnchorRef.current, t('exportHostRestart'), 'warning');
      return;
    }
    const items = sessions.filter((session) => selected.has(session.id));
    // 合并导出面向多个会话；单选应走行内单会话导出，这里兜底直接返回。
    if (items.length < 2) return;
    setExportTarget(null);
    setExportMerge(items);
    const preferred = defaultExportFormat();
    setExportFormat(MERGE_EXPORT_FORMATS.includes(preferred) ? preferred : 'md');
  };

  const runMergeExport = async () => {
    const items = exportMerge;
    if (!items || items.length === 0) return;
    setBusy(true);
    const bodies: unknown[] = [];
    const labels: string[] = [];
    let failed = 0;
    for (const session of items) {
      try {
        const value = await bridge.api('exportSession', {
          sessionId: session.id,
          format: exportFormat,
          title: session.title,
          updatedAt: session.updatedAt,
        });
        if (!value || value.format !== exportFormat || value.content == null) {
          failed += 1;
          continue;
        }
        bodies.push(value.content);
        labels.push(session.title ? String(session.title) : t('exportUntitled'));
      } catch {
        failed += 1;
      }
    }
    if (bodies.length === 0) {
      setBusy(false);
      notifyNote(exportAnchorRef.current, t('exportMergeEmpty'), 'warning');
      return;
    }
    const content = mergeExportBodies(bodies, exportFormat, labels);
    const mime = exportFormat === 'html'
      ? 'text/html;charset=utf-8'
      : exportFormat === 'jsonl'
        ? 'application/jsonl;charset=utf-8'
        : exportFormat === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
    const saved = await bridge.download(mergeExportFileName(exportFormat), content, mime);
    if (!saved) {
      setBusy(false);
      return;
    }
    setExportMerge(null);
    setBusy(false);
    const message = failed > 0
      ? t('exportMergePartial').replace('{ok}', String(bodies.length)).replace('{fail}', String(failed))
      : t('exportMergeDone').replace('{n}', String(bodies.length));
    notifyNote(exportAnchorRef.current, message, failed > 0 ? 'warning' : 'success');
  };

  const exportStatsCsv = () => {
    try {
      const cell = (value: unknown) => {
        const text = String(value ?? '');
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      };
      const rows: unknown[][] = [
        [
          t('statsSessionColumn'),
          t('statsColWorkspace'),
          t('statsColStatus'),
          t('statsColSize'),
          t('statsColMessages'),
          t('statsColLast'),
          t('statsColCreated'),
        ],
        ...stats.filtered.map((session) => [
          session.title || session.id,
          session.workspaceTitle || session.workspaceId || '',
          statsStatusText(t, session),
          Number(session.sizeBytes) || 0,
          Number(session.messageCount) || 0,
          fmtStamp(session.updatedAt),
          fmtStamp(session.createdAt),
        ]),
      ];
      const csv = rows.map((row) => row.map(cell).join(',')).join('\r\n');
      bridge.download(
        `dsh-omni-keeper-stats-${new Date().toISOString().slice(0, 10)}.csv`,
        `\uFEFF${csv}`,
        'text/csv;charset=utf-8',
      );
      setToast({ text: t('statsExported') });
    } catch {
      setToast({ text: t('statsExportFailed'), tone: 'error' });
    }
  };

  return {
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
  };
}
