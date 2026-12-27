/**
 * 对话框：确认框与导出格式选择框。
 */
import { cx } from '../core/format.js';
import { React } from '../core/react.js';
import { CloseIcon, MenuCheckIcon } from './icons.js';

/** 确认框里的一行条目：标题 + 右侧元信息（文本或版本区间等节点）。 */
export interface ConfirmDialogItem {
  key?: string | number;
  title?: string;
  meta?: unknown;
}

/** 确认框的折叠预览：前缀 + 条目名。 */
export interface ConfirmDialogPreview {
  prefix?: string;
  items: string[];
}

/** 长时间任务的进度态：阶段名 + 已耗时 + 提示。 */
export interface ConfirmDialogStatus {
  label?: string;
  elapsed?: string;
  hint?: string | null;
  warn?: boolean;
}

/** 确认框入参：`busy` 表示任务进行中，`status` 给长任务显示阶段与耗时。 */
export interface ConfirmDialogProps {
  t: (key: string) => string;
  title?: string;
  body?: unknown;
  details?: unknown[] | null;
  items?: ConfirmDialogItem[] | null;
  preview?: ConfirmDialogPreview | null;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: unknown;
  iconDanger?: boolean;
  focusConfirm?: boolean;
  /** 右上角是否显示关闭按钮；默认不显示，避免影响既有确认框。 */
  closable?: boolean;
  /** 清单上方是否显示分隔线；默认显示，仅全部更新弹窗关闭。 */
  itemsDivider?: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
  busy?: boolean;
  busyLabel?: string | null;
  status?: ConfirmDialogStatus | null;
}

/** 通用确认框：默认聚焦取消，`busy` 时隐藏确认按钮并锁住 Esc 与遮罩点击，预览超过 5 项可展开。 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { t, title, body, details, items, preview, confirmLabel, cancelLabel, danger, icon, iconDanger, focusConfirm, closable, itemsDivider, onCancel, onConfirm, busy, busyLabel, status } = props;
  const [expanded, setExpanded] = React.useState(false);
  const cancelRef = React.useRef(null);
  const confirmRef = React.useRef(null);
  React.useEffect(() => {
    const target = focusConfirm ? confirmRef.current : cancelRef.current;
    if (target && typeof target.focus === 'function') target.focus();
  }, [focusConfirm]);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (busy) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onCancel, busy]);
  return React.createElement(
    'div',
    {
      className: 'ss-overlay',
      role: 'presentation',
      onMouseDown: (event: { target: unknown; currentTarget: unknown }) => {
        // 任务运行期间，点遮罩不能误关对话框；退出请用专门的「后台继续」按钮。
        if (event.target === event.currentTarget && !busy) onCancel();
      },
    },
    React.createElement(
      'div',
      { className: 'ss-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      React.createElement(
        'h3',
        { className: cx(icon && 'ss-modaltitle-withicon', closable && 'ss-modaltitle-withclose') },
        icon
          ? React.createElement(
              'span',
              { className: cx('ss-modalicon-badge', (danger || iconDanger) && 'danger') },
              React.createElement(icon, { size: 16 }),
            )
          : null,
        title,
      ),
      closable
        ? React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-modalclose',
              title: t('close'),
              'aria-label': t('close'),
              onClick: onCancel,
            },
            React.createElement(CloseIcon),
          )
        : null,
      React.createElement('p', null, body),
      status
        ? React.createElement(
            'div',
            { className: 'ss-modalstatus', role: 'status', 'aria-live': 'polite' },
            React.createElement(
              'div',
              { className: 'ss-modalbar', 'aria-hidden': 'true' },
              React.createElement('span', null),
            ),
            status.label ? React.createElement('span', { className: 'ss-modalstatusphase' }, status.label) : null,
            status.elapsed ? React.createElement('span', { className: 'ss-modalstatuselapsed' }, status.elapsed) : null,
            status.hint
              ? React.createElement(
                  'div',
                  { className: 'ss-modalstatushint' + (status.warn ? ' warn' : '') },
                  status.hint,
                )
              : null,
          )
        : null,
      (Array.isArray(details) && details.length > 0) ||
      (Array.isArray(items) && items.length > 0) ||
      (preview && Array.isArray(preview.items) && preview.items.length > 0)
        ? React.createElement(
            'div',
            { className: 'ss-modalbody' },
            Array.isArray(details) && details.length > 0
              ? React.createElement(
                  'div',
                  { className: 'ss-modaldesc' },
                  details.map((line, index) => React.createElement('div', { key: index }, line)),
                )
              : null,
            Array.isArray(items) && items.length > 0
              ? React.createElement(
                  'div',
                  { className: cx('ss-confirmsizes', itemsDivider === false && 'ss-confirmsizes--flat') },
                  items.map((item) =>
                    React.createElement(
                      'div',
                      { key: item.key ?? item.title, className: 'ss-confirmsize' },
                      React.createElement('span', { className: 'ss-confirmsizetitle', title: item.title }, item.title),
                      React.createElement('span', { className: 'ss-confirmsizesize' }, item.meta),
                    ),
                  ),
                )
              : null,
            preview && Array.isArray(preview.items) && preview.items.length > 0
              ? React.createElement(
                  'div',
                  { className: 'ss-modalpreview' },
                  React.createElement(
                    'div',
                    null,
                    preview.prefix +
                      (expanded
                        ? preview.items.join('、')
                        : preview.items.slice(0, 5).join('、') + (preview.items.length > 5 ? '…' : '')),
                  ),
                  preview.items.length > 5
                    ? React.createElement(
                        'button',
                        {
                          type: 'button',
                          className: 'ss-previewtoggle',
                          onClick: () => setExpanded((value: boolean) => !value),
                        },
                        expanded ? t('previewCollapse') : t('previewExpand').replace('{n}', String(preview.items.length)),
                      )
                    : null,
                )
              : null,
          )
        : null,
      React.createElement(
        'div',
        { className: 'ss-modalfoot' },
        busy
          ? React.createElement(
              'button',
              { type: 'button', className: 'ss-btn', onClick: onCancel },
              busyLabel || t('panelUpdateBackground'),
            )
          : React.createElement('button', { type: 'button', className: 'ss-btn', onClick: onCancel, ref: cancelRef }, cancelLabel || t('cancel')),
        busy
          ? null
          : React.createElement(
              'button',
              { type: 'button', className: cx('ss-btn', danger ? 'danger' : 'primary'), onClick: onConfirm, ref: confirmRef },
              confirmLabel || t('confirm'),
            ),
      ),
    ),
  );
}

/** 导出格式行：`id` 是格式值，两个 key 用来查文案。 */
export interface ExportFormatRow {
  id: string;
  labelKey: string;
  hintKey?: string;
}

/** 导出格式选择框入参：`formats` 是可选的格式行，`onSetDefault` 记住默认格式。 */
export interface ExportDialogProps {
  t: (key: string) => string;
  formats: ExportFormatRow[];
  format?: string | null;
  fileName?: string;
  title?: string | null;
  hint?: string | null;
  busy?: boolean;
  onFormat: (id: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  onSetDefault: () => void;
}

/** 导出对话框：焦点默认落在取消，Esc 取消，格式行单选。 */
export function ExportDialog(props: ExportDialogProps) {
  const { t, formats, format, fileName, onFormat, onCancel, onConfirm, onSetDefault, busy, title, hint } = props;
  const dialogTitle = title || t('exportDialogTitle');
  const dialogHint = hint || t('exportDialogHint');
  const cancelRef = React.useRef(null);
  React.useEffect(() => {
    if (cancelRef.current && typeof cancelRef.current.focus === 'function') cancelRef.current.focus();
  }, []);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onCancel]);
  return React.createElement(
    'div',
    {
      className: 'ss-overlay',
      role: 'presentation',
      onMouseDown: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget) onCancel();
      },
    },
    React.createElement(
      'div',
      { className: 'ss-modal ss-exportmodal', role: 'dialog', 'aria-modal': 'true', 'aria-label': dialogTitle },
      React.createElement('h3', null, dialogTitle),
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'ss-modalclose',
          title: t('close'),
          'aria-label': t('close'),
          onClick: onCancel,
        },
        React.createElement(CloseIcon),
      ),
      React.createElement('p', { className: 'ss-dialoghint' }, dialogHint),
      React.createElement(
        'div',
        { className: 'ss-formatlist', role: 'radiogroup', 'aria-label': dialogTitle },
        formats.map((item) =>
          React.createElement(
            'button',
            {
              key: item.id,
              type: 'button',
              role: 'radio',
              'aria-checked': format === item.id ? 'true' : 'false',
              className: cx('ss-formatrow', format === item.id && 'active'),
              onClick: () => onFormat(item.id),
            },
            React.createElement(
              'span',
              { className: 'ss-formatbody' },
              React.createElement('span', { className: 'ss-formatlabel' }, t(item.labelKey)),
              React.createElement('span', { className: 'ss-formatext' }, item.hintKey ? t(item.hintKey) : null),
            ),
            format === item.id ? React.createElement(MenuCheckIcon, { className: 'ss-formatcheck' }) : null,
          ),
        ),
      ),
      React.createElement(
        'div',
        { className: 'ss-filename' },
        React.createElement('span', { className: 'ss-filenamekey' }, t('exportFileNameLabel')),
        React.createElement('span', { className: 'ss-filenameval', title: fileName }, fileName),
      ),
      React.createElement(
        'div',
        { className: 'ss-modalfoot' },
        React.createElement(
          'button',
          { type: 'button', className: 'ss-btn quiet ss-modalfootstart', onClick: onSetDefault, disabled: busy },
          t('exportSetDefault'),
        ),
        React.createElement('button', { type: 'button', className: 'ss-btn', onClick: onCancel, ref: cancelRef }, t('cancel')),
        React.createElement(
          'button',
          { type: 'button', className: 'ss-btn primary', onClick: onConfirm, disabled: busy },
          busy ? t('exportStart') : t('exportAction'),
        ),
      ),
    ),
  );
}
