/**
 * 插件面板行内元信息：版本号 + 来源，以及「有更新 / 更新中」徽标。
 *
 * 原先是 MainPanel 内的 renderPanelInlineMeta；因为徽标要用行视图工厂的 updateRowOf / planUpdatePlugin，
 * 而行视图又反过来依赖面板辅助的 panelPhaseNode，直接互相 import 会成环，
 * 所以这里通过 getRowView() 延迟取值，由外壳传入。
 *
 * P7-11：入参与行数据统一到 `PluginInventoryItem` / `PluginRowView`。
 */
import { React } from '../../core/react.js';
import { Tip } from '../../ui/tip.js';
import type { PluginInventoryItem } from '../../../types/plugin.js';
import type { PluginCatalog, PluginTranslate } from './catalog.js';
import type { PluginClickEventLike, PluginRowView, PluginUpdatePhase } from './row-view.js';

/** 行内元信息工厂入参：文案、来源与更新标签的取法，以及延迟取行视图的回调（避免与行视图互相 import 成环）。 */
export interface PanelInlineMetaDeps {
  t: PluginTranslate;
  panelOrigin: PluginCatalog['panelOrigin'];
  updateTagKeyOf: PluginCatalog['updateTagKeyOf'];
  updatePhaseLabelKey: PluginCatalog['updatePhaseLabelKey'];
  updatePhase: PluginUpdatePhase | null;
  updatingKey: string | null;
  setUpdateTagHoverKey: (value: string | ((previous: string) => string)) => void;
  getRowView: () => PluginRowView | null;
}

/** 造行内元信息：平时是「版本 · 来源」一行；有更新时给可点的更新标签，更新中改成阶段与已耗时。 */
export function createPanelInlineMeta(deps: PanelInlineMetaDeps) {
  const {
    t,
    panelOrigin,
    updateTagKeyOf,
    updatePhaseLabelKey,
    updatePhase,
    updatingKey,
    setUpdateTagHoverKey,
    getRowView,
  } = deps;

  const renderPanelInlineMeta = (
    panelId: string | null | undefined,
    item: PluginInventoryItem | null | undefined,
  ): unknown => {
    const version = item && item.version ? 'v' + item.version : '';
    const origin = panelOrigin(item, panelId);
    // 面板可能短暂比清单行活得更久：插件更新安装期间，条目先从清单里消失，
    // 面板列表随后才刷新。在那个窗口里直接读 `item.entryId` 会让整个面板
    // slot 崩溃（整页空白）。
    const itemKey = item ? item.entryId || item.moduleName || '' : '';
    const rowView = itemKey ? getRowView() : null;
    const update = rowView ? rowView.updateRowOf(item) : null;
    const tagKey = updateTagKeyOf(panelId, item);
    // 进度里带了行 key 就按 key 认领：更新完成后 updatingKey 已清，
    // 「更新完成」还要短暂留在原来那一行。老进度没有 key 时退回按 updatingKey 判断。
    const phaseOfRow =
      Boolean(updatePhase) &&
      itemKey !== '' &&
      (updatePhase && updatePhase.key ? updatePhase.key === itemKey : updatingKey === itemKey);
    const done = phaseOfRow && updatePhase ? updatePhase.step === 'done' : false;
    const phaseKey = updatePhaseLabelKey(updatePhase && updatePhase.step);
    const elapsed = phaseOfRow && !done
      ? Math.max(1, Math.round((Date.now() - ((updatePhase && updatePhase.startedAt) || Date.now())) / 1000))
      : 0;
    return React.createElement(
      'span',
      { className: 'ss-meta ss-panelinline' },
      version ? version + ' · ' + origin : origin,
      phaseOfRow
        ? React.createElement(
            'span',
            { className: 'ss-updatetag ss-updatetagbusy', role: 'status', 'aria-live': 'polite' },
            done ? null : React.createElement('span', { className: 'ss-minispin', 'aria-hidden': 'true' }),
            t(phaseKey) + (done ? '' : ' ' + elapsed + 's'),
          )
        : update && update.updateAvailable
          ? React.createElement(
              'span',
              {
                className: 'ss-updatetagwrap',
                onMouseEnter: () => {
                  if (!updatingKey) setUpdateTagHoverKey(tagKey);
                },
                onMouseLeave: () => setUpdateTagHoverKey((previous) => (previous === tagKey ? '' : previous)),
              },
              React.createElement(
                Tip,
                { text: updatingKey ? '' : t('panelUpdateClickHint') },
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'ss-updatetag ss-updatetagbtn' + (updatingKey === itemKey ? ' busy' : ''),
                    disabled: Boolean(updatingKey),
                    onClick: (event: PluginClickEventLike | null) => {
                      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
                      if (!rowView) return;
                      rowView.planUpdatePlugin(item, event);
                    },
                  },
                  updatingKey === itemKey ? t('panelUpdating') : `${t('panelUpdateAvailable')} ${update.latest}`,
                ),
              ),
            )
        : update && update.state === 'unavailable' && !phaseOfRow
          ? React.createElement(
              Tip,
              { text: t('panelUpdateUnavailableHint') },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-updatetag ss-updatetagmiss',
                  onClick: (event: PluginClickEventLike | null) => {
                    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
                    if (!rowView) return;
                    rowView.runSingleUpdateCheck(item && item.moduleName, event);
                  },
                },
                t('panelUpdateUnavailable'),
              ),
            )
          : null,
    );
  };

  return { renderPanelInlineMeta };
}

/** 行内元信息工厂的返回值。 */
export type PanelInlineMeta = ReturnType<typeof createPanelInlineMeta>;
