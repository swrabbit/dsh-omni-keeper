/**
 * 面板对话框层：确认框、结果框（含插件更新进度条）、导出/合并导出对话框、自动整理对话框。
 *
 * 原先是 MainPanel 返回树里连续的几段三元表达式，搬成组件后顺序与层叠关系保持不变。
 */
import { React } from '../core/react.js';
import { ConfirmDialog, ExportDialog } from '../ui/dialogs.js';
import { AutoCleanDialog } from '../views/auto-clean.js';
import type { ExportFormatRow } from '../ui/dialogs.js';
import type { AutoCleanDialogProps } from '../views/auto-clean.js';

/** 确认框当前要显示的内容（由外壳的 setConfirm 传入，字段随场景变化）。 */
export interface PanelConfirmState {
  title?: unknown;
  body?: unknown;
  details?: unknown;
  items?: unknown;
  preview?: unknown;
  danger?: unknown;
  icon?: unknown;
  closable?: unknown;
  itemsDivider?: unknown;
  confirmLabel?: unknown;
  onConfirm?: (() => void) | null;
}

/** 结果框：在确认框字段之外多了进度与忙碌相关的可选字段。 */
export interface PanelOutcomeState {
  live?: unknown;
  title?: unknown;
  body?: unknown;
  details?: unknown;
  icon?: unknown;
  iconDanger?: unknown;
  confirmLabel?: unknown;
  cancelLabel?: unknown;
  focusConfirm?: unknown;
  busy?: unknown;
  busyLabel?: unknown;
  onCancel?: (() => void) | null;
  onConfirm?: (() => void) | null;
}

/** 插件更新进度：step 交给外壳翻译，updatedAt / startedAt 用来判断是否已停滞。 */
export interface PanelUpdatePhaseLike {
  step?: unknown;
  updatedAt?: number;
  startedAt?: number;
}

/** 对话框层入参：确认框、结果框、导出框与自动整理框的状态由外壳注入。 */
export interface PanelDialogsProps {
  t: (key: string) => string;
  confirm: PanelConfirmState | null;
  setConfirm: (value: null) => void;
  outcome: PanelOutcomeState | null;
  setOutcome: (value: null) => void;
  updatePhase: PanelUpdatePhaseLike | null;
  updatePhaseLabelKey: (step: unknown) => string;
  updateElapsed: number;
  updateRegistry: string;
  exportTarget: unknown;
  exportMerge: unknown[] | null;
  mergeExportFormats: () => ExportFormatRow[];
  exportFormats: ExportFormatRow[];
  exportFormat: string;
  mergeExportFileName: (format: string) => string;
  exportFileNameFor: (target: unknown, format: string) => string;
  busy: boolean;
  setExportFormat: (value: string) => void;
  setExportTarget: (value: null) => void;
  setExportMerge: (value: null) => void;
  runMergeExport: () => void;
  runExport: () => void;
  saveExportDefault: () => void;
  autoCleanOpen: boolean;
  autoCleanDraft: AutoCleanDialogProps['draft'];
  autoCleanWorkspaces: AutoCleanDialogProps['workspaces'];
  autoCleanScope: AutoCleanDialogProps['scope'];
  autoCleanPreview: AutoCleanDialogProps['candidates'];
  autoCleanSelected: AutoCleanDialogProps['selected'];
  blankCount: number;
  autoCleanBusy: boolean;
  autoCleanResult: AutoCleanDialogProps['result'];
  toggleAutoCleanItem: AutoCleanDialogProps['onToggle'];
  toggleAllAutoClean: AutoCleanDialogProps['onToggleAll'];
  patchAutoClean: AutoCleanDialogProps['onPatch'];
  runAutoClean: AutoCleanDialogProps['onRun'];
  setAutoCleanOpen: (value: boolean) => void;
  setAutoCleanResult: (value: null) => void;
  askCleanBlank: () => void;
}

/** 对话框层：按状态依次挂确认框、结果框（含更新进度）、导出框与自动整理框，层叠顺序与原实现一致。 */
export function PanelDialogs(props: PanelDialogsProps) {
  const {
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
    exportFormats,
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
    blankCount,
    autoCleanBusy,
    autoCleanResult,
    toggleAutoCleanItem,
    toggleAllAutoClean,
    patchAutoClean,
    runAutoClean,
    setAutoCleanOpen,
    setAutoCleanResult,
    askCleanBlank,
  } = props;

  // 宿主现在按真实阶段上报（检查版本 / 正在更新 / 更新完成），界面照它显示即可，
  // 不再靠「满 8 秒换成通用措辞」遮盖停滞的步骤名。
  // 等久了且确实在走 npm 官方源时，顺带把「换成镜像会快些」讲出来：官方源在国内
  // 更新一个包常要一两分钟，光说「请再稍等」帮不上忙。
  const slowOnOfficialRegistry = updateElapsed >= 60 && /(^|\/\/)registry\.npmjs\.(org|com)/i.test(updateRegistry);
  const outcomeStatus =
    outcome && outcome.live === true && updatePhase
      ? {
          label: t(updatePhaseLabelKey(updatePhase.step)),
          elapsed: t('panelUpdatePhaseElapsed').replace('{sec}', String(Math.max(1, updateElapsed))),
          hint:
            updateElapsed >= 180
              ? slowOnOfficialRegistry
                ? t('panelUpdateRunningStuckRegistry')
                : t('panelUpdateRunningStuck')
              : updateElapsed >= 60
                ? slowOnOfficialRegistry
                  ? t('panelUpdateSlowRegistry')
                  : t('panelUpdateRunningLong')
                : null,
          warn: updateElapsed >= 180,
        }
      : null;

  return React.createElement(
    React.Fragment,
    null,
    confirm
      ? React.createElement(ConfirmDialog, {
          t,
          title: confirm.title,
          body: confirm.body,
          details: confirm.details ?? null,
          items: confirm.items ?? null,
          preview: confirm.preview ?? null,
          danger: confirm.danger === true,
          icon: confirm.icon ?? null,
          closable: confirm.closable === true,
          itemsDivider: confirm.itemsDivider === false ? false : undefined,
          confirmLabel: confirm.confirmLabel,
          onCancel: () => setConfirm(null),
          onConfirm: confirm.onConfirm,
        })
      : null,
    outcome
      ? React.createElement(ConfirmDialog, {
          t,
          title: outcome.title,
          body: outcome.body,
          details: outcome.details ?? null,
          icon: outcome.icon ?? null,
          iconDanger: outcome.iconDanger === true,
          confirmLabel: outcome.confirmLabel ?? t('close'),
          cancelLabel: outcome.cancelLabel ?? t('cancel'),
          focusConfirm: outcome.focusConfirm === true,
          busy: outcome.busy === true,
          busyLabel: outcome.busyLabel ?? null,
          status: outcomeStatus,
          onCancel: outcome.onCancel || (() => setOutcome(null)),
          onConfirm: outcome.onConfirm || (() => setOutcome(null)),
        })
      : null,
    exportTarget || exportMerge
      ? React.createElement(ExportDialog, {
          t,
          formats: exportMerge ? mergeExportFormats() : exportFormats,
          format: exportFormat,
          fileName: exportMerge ? mergeExportFileName(exportFormat) : exportFileNameFor(exportTarget, exportFormat),
          busy,
          title: exportMerge ? t('exportMergeTitle') : undefined,
          hint: exportMerge ? t('exportMergeHint').replace('{n}', String(exportMerge.length)) : undefined,
          onFormat: setExportFormat,
          onCancel: () => {
            setExportTarget(null);
            setExportMerge(null);
          },
          onConfirm: exportMerge ? runMergeExport : runExport,
          onSetDefault: saveExportDefault,
        })
      : null,
    autoCleanOpen && autoCleanDraft
      ? React.createElement(AutoCleanDialog, {
          t,
          draft: autoCleanDraft,
          workspaces: autoCleanWorkspaces,
          scope: autoCleanScope,
          candidates: autoCleanPreview,
          selected: autoCleanSelected,
          blankCount,
          busy: autoCleanBusy,
          result: autoCleanResult,
          onToggle: toggleAutoCleanItem,
          onToggleAll: toggleAllAutoClean,
          onPatch: patchAutoClean,
          onRun: runAutoClean,
          onClose: () => {
            if (!autoCleanBusy) {
              setAutoCleanOpen(false);
              setAutoCleanResult(null);
            }
          },
          onCleanBlank: () => {
            setAutoCleanOpen(false);
            setAutoCleanResult(null);
            askCleanBlank();
          },
        })
      : null,
  );
}
