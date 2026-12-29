/**
 * 回收站标签页：条目列表、全选/清空、逐条与批量恢复、彻底删除。
 *
 * 原先是 MainPanel 内部的 renderTrashTab，靠闭包拿 state 与动作；搬成组件后由 MainPanel 传 props。
 */
import { React } from '../../core/react.js';
import { cx, fmtBytes, fmtStamp, fmtWhen, workspaceName } from '../../core/format.js';
import { TrashEmptyIcon } from '../../ui/icons.js';
import type { TrashEntry } from '../../../types/session.js';

/** 回收站标签页从面板拿到的全部依赖。 */
export interface TrashTabDeps {
  busy: boolean;
  emptyTrash: () => void;
  purgeFromTrash: (ids: string[]) => void;
  restoreFromTrash: (ids: string[]) => void;
  selected: Set<string>;
  setSelected: (value: Set<string>) => void;
  t: (key: string) => string;
  toggleSelect: (id: string) => void;
  trash: TrashEntry[];
  trashSize: number;
}

/** 回收站页：工具条汇总条数与体积，支持多选恢复、彻底删除与清空回收站。 */
export function TrashTab(props: TrashTabDeps) {
  const { busy, emptyTrash, purgeFromTrash, restoreFromTrash, selected, setSelected, t, toggleSelect, trash, trashSize } = props;
  // 已选条目的体积汇总，节奏与会话管理多选条一致：条数后用「·」拼占用体积。
  const selectedSize = trash
    .filter((entry) => selected.has(entry.sessionId))
    .reduce((sum, entry) => sum + (Number(entry.sizeBytes) || 0), 0);
  return (
    React.createElement(
      'div',
      null,
      trash.length > 0
        ? React.createElement(
            'div',
            { className: 'ss-toolbar' },
            React.createElement('span', { className: 'ss-kpis' }, t('total').replace('{n}', String(trash.length)).replace('{size}', fmtBytes(trashSize))),
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'ss-chip',
                onClick: () => {
                  const allSelected = trash.every((entry) => selected.has(entry.sessionId));
                  const next = new Set(selected);
                  trash.forEach((entry) => {
                    if (allSelected) next.delete(entry.sessionId);
                    else next.add(entry.sessionId);
                  });
                  setSelected(next);
                },
              },
              trash.every((entry) => selected.has(entry.sessionId)) ? t('clearAll') : t('selectAll'),
            ),
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'ss-btn danger',
                disabled: busy,
                onClick: emptyTrash,
                style: { marginLeft: 'auto' },
              },
              t('emptyTrash'),
            ),
          )
        : null,
      // 上外边距归零：空回收站时这句是页面第一个元素，.ss-hint 自带的 8px 会把整页往下顶；
      // 有内容时它前面是 .ss-toolbar（已带 12px 下间距），两者折叠后间距不变。
      React.createElement('div', { className: 'ss-hint', style: { marginTop: 0, marginBottom: 12 } }, t('trashHint')),
      trash.length === 0
        ? React.createElement(
            'div',
            { className: 'ss-empty ss-empty-illustrated' },
            React.createElement(TrashEmptyIcon, { size: 40 }),
            React.createElement('div', null, t('noTrash')),
          )
        : trash.map((entry) =>
            React.createElement(
              'div',
              { key: entry.sessionId, className: cx('ss-row', selected.has(entry.sessionId) && 'selected') },
              React.createElement('input', {
                type: 'checkbox',
                className: 'ss-check',
                checked: selected.has(entry.sessionId),
                onChange: () => toggleSelect(entry.sessionId),
                'aria-label': entry.title,
              }),
              React.createElement(
                'div',
                { className: 'ss-rowmain' },
                React.createElement('span', { className: 'ss-rowtitle', title: entry.title }, entry.title),
                React.createElement(
                  'span',
                  { className: 'ss-rowmeta' },
                  React.createElement(
                    'span',
                    null,
                    workspaceName(t, entry.workspaceTitle, entry.workspaceTitle ? '' : t('unknownWorkspace')),
                  ),
                  React.createElement('span', { title: fmtStamp(entry.deletedAt) }, t('deletedAt').replace('{time}', fmtWhen(entry.deletedAt))),
                  React.createElement('span', null, fmtBytes(entry.sizeBytes)),
                  entry.wasArchived ? React.createElement('span', { className: 'ss-badge archived' }, t('archived')) : null,
                ),
              ),
              React.createElement(
                'div',
                { className: 'ss-rowactions' },
                React.createElement('button', { type: 'button', className: 'ss-iconbtn', disabled: busy, onClick: () => restoreFromTrash([entry.sessionId]) }, t('restore')),
                React.createElement('button', { type: 'button', className: 'ss-iconbtn danger', disabled: busy, onClick: () => purgeFromTrash([entry.sessionId]) }, t('purge')),
              ),
            ),
          ),
      selected.size > 0 && trash.length > 0
        ? React.createElement(
            'div',
            { className: 'ss-card ss-selectbar', style: { marginTop: 14 } },
            React.createElement(
              'div',
              { className: 'ss-toolbar', style: { marginBottom: 0 } },
              React.createElement(
                'span',
                { className: 'ss-kpis' },
                React.createElement(
                  React.Fragment,
                  null,
                  React.createElement('b', null, t('selectedN').replace('{n}', String(selected.size))),
                  React.createElement('span', null, ' · ', fmtBytes(selectedSize)),
                ),
              ),
              React.createElement('button', { type: 'button', className: 'ss-btn', disabled: busy, onClick: () => restoreFromTrash([...selected].filter((id) => trash.some((entry) => entry.sessionId === id))) }, t('restore')),
              React.createElement('button', { type: 'button', className: 'ss-btn danger', disabled: busy, onClick: () => purgeFromTrash([...selected].filter((id) => trash.some((entry) => entry.sessionId === id))) }, t('purge')),
              React.createElement('button', { type: 'button', className: 'ss-btn ghost', onClick: () => setSelected(new Set()) }, t('clearSelection')),
            ),
          )
        : null,
    )
  );
}
