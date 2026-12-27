/**
 * createPluginsTab：从 client.js 的 MainPanel 里整体搬出的工厂，保持原来的闭包语义。
 *
 * 由 script 生成后手工整理过；调用方在每次渲染时传入当前状态，函数体内逻辑与原实现一致。
 *
 * P7-11：清单行统一用 `PluginInventoryItem`，更新结果统一用 `PluginUpdateItem`。
 */

import { React } from '../../core/react.js';
import { cx } from '../../core/format.js';
import { ChevronDownIcon, MoreAppsIcon, PinwheelIcon, PlusIcon, RefreshIcon } from '../../ui/icons.js';
import { Switch } from '../../ui/primitives.js';
import { UpdateBanner } from '../../ui/skeleton.js';
import { Tip } from '../../ui/tip.js';
import type { PluginInventory, PluginInventoryItem, PluginUpdateResult } from '../../../types/plugin.js';
import type { PanelInlineMeta } from './panel-inline-meta.js';
import type { PluginCatalog, PluginPanelMemory, PluginPanelRow, PluginTranslate } from './catalog.js';
import type { PluginClickEventLike, PluginRowView } from './row-view.js';

/** 行内固定行的徽标（内置 / 菜单 / 自动隐藏 / 快捷键）。 */
export interface PluginInlineTag {
  text: string;
  title?: string;
}

/** 固定行开关的可选覆盖（「更多」菜单自动隐藏时禁用并置灰）。 */
export interface PluginFixedRowOptions {
  checked?: boolean;
  title?: string;
  disabled?: boolean;
}

/** 搜索框输入事件只取 `target.value`。 */
interface PluginInputEventLike {
  target: { value: string };
}

/** 键盘事件只取 `key` 与 `preventDefault`。 */
interface PluginKeyEventLike {
  key: string;
  preventDefault(): void;
}

/** 清单页用到的 bridge 面。 */
export interface PluginsTabBridge {
  openPanel(id: string): void;
  rememberPanels?(memory: Record<string, { panelId: string; label: string }>): void;
  hasForeignMoreRows?(): boolean;
}

/** 清单页工厂入参：状态与回调全部由外壳注入，工厂只保留原 MainPanel 的闭包语义。 */
export interface PluginsTabDeps {
  DETAIL_ANIM_MS: number;
  MORE_PANEL_ID: string;
  MORE_ROW_BROWSE: string;
  MORE_ROW_CREATE: string;
  PANEL_ID: string;
  PLUGINS_PANEL_ID: string;
  PanelGlyph: unknown;
  bridge: PluginsTabBridge;
  busy: boolean;
  clearDetailTimer: (id: string) => void;
  collapseDetail: PluginRowView['collapseDetail'];
  detailNodeRefs: { current: Map<string, HTMLElement> };
  detailTimersRef: { current: Map<string, ReturnType<typeof setTimeout>> };
  effectTagOf: PluginRowView['effectTagOf'];
  exitUpdatesOnly: PluginRowView['exitUpdatesOnly'];
  expandedPanels: Set<string>;
  findInventory: PluginCatalog['findInventory'];
  handleRootScroll: (event: unknown) => void;
  hidden: Set<string>;
  inventory: PluginInventory | null | undefined;
  inventoryItems: PluginInventoryItem[];
  localizeText: PluginCatalog['localizeText'];
  managementControls: PluginRowView['managementControls'];
  normalizeName: PluginCatalog['normalizeName'];
  originFilter: string;
  originMatches: PluginCatalog['originMatches'];
  othersOpen: boolean;
  panelDetails: PluginRowView['panelDetails'];
  panelMemoryJsonRef: { current: string };
  panelMemoryRef: { current: Map<string, PluginPanelMemory> };
  panelQuery: string;
  panels: PluginPanelRow[];
  panelsListRef: { current: HTMLElement | null };
  pluginDetails: PluginRowView['pluginDetails'];
  pluginDisplayName: PluginRowView['pluginDisplayName'];
  pluginUpdates: PluginUpdateResult | null;
  renderDetailBlock: PluginRowView['renderDetailBlock'];
  renderPanelInlineMeta: PanelInlineMeta['renderPanelInlineMeta'];
  runUpdateCheck: PluginRowView['runUpdateCheck'];
  updateAllPlugins: PluginRowView['updateAllPlugins'];
  updateAllBusy: boolean;
  saveHidden: (next: Set<string>) => void;
  scopeFilter: string;
  scopeMatches: PluginCatalog['scopeMatches'];
  setClosingDetails: (value: Set<string> | ((previous: Set<string>) => Set<string>)) => void;
  setExpandedPanels: (value: Set<string> | ((previous: Set<string>) => Set<string>)) => void;
  setOriginFilter: (value: string) => void;
  setOthersOpen: (value: boolean | ((open: boolean) => boolean)) => void;
  setPanelQuery: (value: string) => void;
  setScopeFilter: (value: string) => void;
  setStatusFilter: (value: string | ((current: string) => string)) => void;
  setUpdatesBannerClosed: (value: boolean) => void;
  statusFilter: string;
  statusMatches: PluginCatalog['statusMatches'];
  t: PluginTranslate;
  togglePanelDetails: PluginRowView['togglePanelDetails'];
  updateTagHoverKey: string;
  updateTagKeyOf: PluginCatalog['updateTagKeyOf'];
  updatesBannerClosed: boolean;
  updatesBusy: boolean;
  updatesError: string;
  updatesOnly: boolean;
}

/** 造清单页渲染：按筛选列插件行与面板行，带详情展开、更新横幅与「更多应用」入口。 */
export function createPluginsTab(deps: PluginsTabDeps) {
  const {
    DETAIL_ANIM_MS,
    MORE_PANEL_ID,
    MORE_ROW_BROWSE,
    MORE_ROW_CREATE,
    PANEL_ID,
    PLUGINS_PANEL_ID,
    PanelGlyph,
    bridge,
    busy,
    clearDetailTimer,
    collapseDetail,
    detailNodeRefs,
    detailTimersRef,
    effectTagOf,
    exitUpdatesOnly,
    expandedPanels,
    findInventory,
    handleRootScroll,
    hidden,
    inventory,
    inventoryItems,
    localizeText,
    managementControls,
    normalizeName,
    originFilter,
    originMatches,
    othersOpen,
    panelDetails,
    panelMemoryJsonRef,
    panelMemoryRef,
    panelQuery,
    panels,
    panelsListRef,
    pluginDetails,
    pluginDisplayName,
    pluginUpdates,
    renderDetailBlock,
    renderPanelInlineMeta,
    runUpdateCheck,
    updateAllPlugins,
    updateAllBusy,
    saveHidden,
    scopeFilter,
    scopeMatches,
    setClosingDetails,
    setExpandedPanels,
    setOriginFilter,
    setOthersOpen,
    setPanelQuery,
    setScopeFilter,
    setStatusFilter,
    setUpdatesBannerClosed,
    statusFilter,
    statusMatches,
    t,
    togglePanelDetails,
    updateTagHoverKey,
    updateTagKeyOf,
    updatesBannerClosed,
    updatesBusy,
    updatesError,
    updatesOnly,
  } = deps;
  const renderPanelsTab = (): unknown => {
    const hiddenIds = hidden;
    const needle = panelQuery.trim().toLowerCase();
    const filtering = Boolean(needle) || scopeFilter !== 'all' || statusFilter !== 'all' || originFilter !== 'all' || updatesOnly;
    // 默认收起；搜索/筛选时临时展开，方便直接看到命中的条目。
    const othersExpanded = othersOpen || filtering;
    const updateMatches = (item: PluginInventoryItem | null | undefined): boolean => {
      if (!updatesOnly) return true;
      if (!item) return false;
      const rows = (pluginUpdates && pluginUpdates.items) || [];
      return rows.some(
        (row) =>
          row &&
          row.updateAvailable &&
          ((row.entryId && row.entryId === item.entryId) || (row.moduleName && row.moduleName === item.moduleName)),
      );
    };
    const searchText = (...values: unknown[]): string =>
      values
        .filter((value) => typeof value === 'string' && value)
        .join(' ')
        .toLowerCase();
    const panelMatches = (panel: PluginPanelRow): boolean => {
      if (!needle) return true;
      const item = findInventory(panel);
      return (
        searchText(
          panel.id,
          panel.registrant,
          panel.label,
          item && item.moduleName,
          item && item.entryId,
          item && item.bundle,
          item && item.key,
          item && item.version,
          item && item.shortName,
          item && localizeText(item.titleZh),
          item && localizeText(item.title),
          item && localizeText(item.description),
          item && item.title,
          item && item.description,
        ).indexOf(needle) !== -1
      );
    };
    const pluginMatches = (item: PluginInventoryItem): boolean => {
      if (!needle) return true;
      return (
        searchText(
          item.moduleName,
          item.entryId,
          item.bundle,
          item.key,
          item.version,
          item.shortName,
          localizeText(item.titleZh),
          localizeText(item.title),
          localizeText(item.description),
          item.title,
          item.description,
        ).indexOf(needle) !== -1
      );
    };
    const visiblePanels = panels.filter((panel) => {
      const item = findInventory(panel);
      return panelMatches(panel) && scopeMatches(item) && statusMatches(item) && originMatches(item, panel.id) && updateMatches(item);
    });
    const matchedPluginKeys = new Set<string>();
    const registerKey = (value: unknown): void => {
      const key = normalizeName(value);
      if (key) matchedPluginKeys.add(key);
    };
    const panelMemory = panelMemoryRef.current;
    const livePanelKeys = new Set<string>();
    const itemIdentities = (item: PluginInventoryItem): string[] => {
      const values = [item.entryId, item.key, item.moduleName].map((value) => normalizeName(value));
      return values.filter((value, index) => value && values.indexOf(value) === index);
    };
    for (const panel of panels) {
      const item = findInventory(panel);
      if (!item) continue;
      const memory: PluginPanelMemory = {
        panelId: panel.id,
        label: panel.label || panel.id,
        component: panel.component,
      };
      for (const identity of itemIdentities(item)) {
        livePanelKeys.add(identity);
        panelMemory.set(identity, memory);
      }
      registerKey(item.key);
      registerKey(item.moduleName);
      registerKey(item.entryId);
    }
    if (bridge && typeof bridge.rememberPanels === 'function') {
      const plain: Record<string, { panelId: string; label: string }> = {};
      panelMemory.forEach((value, key) => {
        if (!value) return;
        plain[key] = { panelId: value.panelId, label: value.label };
      });
      const serialized = JSON.stringify(plain);
      if (serialized !== panelMemoryJsonRef.current) {
        panelMemoryJsonRef.current = serialized;
        bridge.rememberPanels(plain);
      }
    }
    const orphanPanels: Array<{ item: PluginInventoryItem; memory: PluginPanelMemory }> = [];
    const seenOrphans = new Set<string>();
    for (const item of inventoryItems) {
      if (item.enabled !== false) continue;
      const identities = itemIdentities(item);
      if (identities.length === 0) continue;
      if (identities.some((identity) => livePanelKeys.has(identity) || seenOrphans.has(identity))) continue;
      const memory = identities.map((identity) => panelMemory.get(identity)).find(Boolean);
      if (!memory) continue;
      if (!pluginMatches(item) || !scopeMatches(item) || !statusMatches(item) || !originMatches(item)) continue;
      if (!updateMatches(item)) continue;
      for (const identity of identities) seenOrphans.add(identity);
      orphanPanels.push({ item, memory });
      registerKey(item.key);
      registerKey(item.moduleName);
      registerKey(item.entryId);
    }
    const seenOtherKeys = new Set<string>();
    const otherPlugins = inventoryItems.filter((item) => {
      if (
        matchedPluginKeys.has(normalizeName(item.key)) ||
        matchedPluginKeys.has(normalizeName(item.moduleName)) ||
        matchedPluginKeys.has(normalizeName(item.entryId))
      ) {
        return false;
      }
      if (!Boolean(normalizeName(item.moduleName || item.entryId)) || !pluginMatches(item)) return false;
      if (!scopeMatches(item)) return false;
      if (!statusMatches(item)) return false;
      if (!originMatches(item)) return false;
      if (!updateMatches(item)) return false;
      const identity = normalizeName(item.entryId || item.key || item.moduleName);
      if (!identity || seenOtherKeys.has(identity)) return false;
      seenOtherKeys.add(identity);
      return true;
    });
    const pendingUpdates = ((pluginUpdates && pluginUpdates.items) || []).filter(
      (row) => row && row.updateAvailable,
    );
    const pendingUpdateRows = pendingUpdates.map((row) => {
      const item =
        inventoryItems.find((entry) => entry.entryId === row.entryId) ||
        inventoryItems.find((entry) => entry.moduleName === row.moduleName);
      return {
        key: row.entryId || row.moduleName,
        name: item ? pluginDisplayName(item) : row.moduleName || '—',
        current: row.current,
        latest: row.latest,
        moduleName: row.moduleName,
        entryId: row.entryId,
      };
    });
    // 批量更新只收有包名的行；多入口同包由更新队列再按顶层包名去重。
    const updateAllTargets = pendingUpdateRows
      .filter((row) => Boolean(row.moduleName))
      .map((row) => ({
        moduleName: row.moduleName as string,
        entryId: row.entryId,
        name: row.name,
        current: row.current,
        latest: row.latest,
      }));
    const noMatches =
      filtering && visiblePanels.length === 0 && otherPlugins.length === 0 && orphanPanels.length === 0;
    const inventoryBroken = Boolean(inventory && inventory.supported === false);
    const duplicates = new Map<string, number>();
    for (const panel of panels) {
      const label = panel.label || panel.id;
      duplicates.set(label, (duplicates.get(label) ?? 0) + 1);
    }
    const conflicts = [...duplicates.entries()].filter(([, count]) => count > 1).map(([label]) => label);
    const togglePanel = (id: string): void => {
      const next = new Set(hiddenIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveHidden(next);
    };
    const presetLean = (): void => {
      const next = new Set([MORE_PANEL_ID, MORE_ROW_BROWSE, MORE_ROW_CREATE]);
      for (const panel of panels) {
        if (panel.id !== PANEL_ID) next.add(panel.id);
      }
      saveHidden(next);
    };
    const presetAll = (): void => saveHidden(new Set<string>());
    // 宿主在 panellist 之外渲染的固定侧栏项：固定的插件入口，以及带两个快捷
    // 子项的「更多」菜单。宿主没提供可见性开关，只能用注入的 CSS 隐藏。
    const fixedRow = (
      id: string,
      label: string,
      meta: unknown,
      glyph: unknown,
      sub: boolean,
      tags?: PluginInlineTag[] | null,
      options?: PluginFixedRowOptions | null,
    ): unknown => {
      const override: PluginFixedRowOptions = options && typeof options === 'object' ? options : {};
      const tagNodes = (Array.isArray(tags) ? tags : []).map((tag, index) =>
        React.createElement(
          'span',
          {
            key: 'tag' + index,
            className: 'ss-tag scope-global',
            title: tag && tag.title ? tag.title : undefined,
          },
          tag && tag.text ? tag.text : '',
        ),
      );
      return React.createElement(
        'div',
        { key: id, className: 'ss-panelitem' },
        React.createElement(
          'div',
          { className: sub ? 'ss-panelrow ss-subrow' : 'ss-panelrow' },
          React.createElement('span', { className: 'ss-panelglyph' }, glyph),
          React.createElement(
            'div',
            { className: 'ss-panelmain', style: { cursor: 'default' } },
            React.createElement('span', { className: 'ss-panellabel' }, label),
            React.createElement('span', { className: 'ss-meta' }, meta),
          ),
          ...tagNodes,
          React.createElement(Switch, {
            checked:
              typeof override.checked === 'boolean' ? override.checked : !hiddenIds.has(id),
            label: t('panelEntryToggle').replace('{name}', label),
            title: override.title || t('panelEntryHint'),
            disabled: busy || override.disabled === true,
            onChange: () => togglePanel(id),
          }),
          React.createElement('span', { className: 'ss-expand-spacer', 'aria-hidden': 'true' }),
        ),
      );
    };
    const builtinTag = (): PluginInlineTag => ({ text: t('tagBuiltin'), title: t('builtinTagHint') });
    // 方案 A：当「更多」的所有快捷项都被隐藏、也没有别的插件往该菜单注册行时，
    // 入口已无内容可显示，自动隐藏。任一快捷项重新打开，它会跟着回来。
    const moreChildrenVisible =
      !hiddenIds.has(MORE_ROW_BROWSE) || !hiddenIds.has(MORE_ROW_CREATE);
    const foreignMoreRows =
      bridge && typeof bridge.hasForeignMoreRows === 'function'
        ? bridge.hasForeignMoreRows()
        : false;
    const moreAutoHidden =
      !hiddenIds.has(MORE_PANEL_ID) && !moreChildrenVisible && !foreignMoreRows;
    const fixedEntryRows = (): unknown[] => {
      const rows: unknown[] = [
        fixedRow(
          MORE_PANEL_ID,
          t('moreMenu'),
          t('moreMenuMeta'),
          React.createElement(MoreAppsIcon, { size: 15 }),
          false,
          [
            builtinTag(),
            moreAutoHidden
              ? { text: t('autoHiddenTag'), title: t('autoHiddenHint') }
              : { text: t('menuTag'), title: t('menuTagHint') },
          ],
          {
            checked: !hiddenIds.has(MORE_PANEL_ID) && !moreAutoHidden,
            disabled: moreAutoHidden,
            title: moreAutoHidden ? t('autoHiddenHint') : undefined,
          },
        ),
      ];
      if (!hiddenIds.has(MORE_PANEL_ID)) {
        // 两个快捷子项从属于「更多」菜单：缩进显示，并用树形引导线连到父行。
        rows.push(
          React.createElement(
            'div',
            { className: 'ss-subtree', key: 'more-subtree' },
            fixedRow(
              MORE_ROW_BROWSE,
              t('moreBrowse'),
              t('moreRowsHint'),
              React.createElement(PinwheelIcon, { size: 14 }),
              true,
              [
                builtinTag(),
                { text: t('shortcutTag'), title: t('shortcutTagHint') },
              ],
            ),
            fixedRow(
              MORE_ROW_CREATE,
              t('moreCreate'),
              t('moreRowsHint'),
              React.createElement(PlusIcon, { size: 14 }),
              true,
              [
                builtinTag(),
                { text: t('shortcutTag'), title: t('shortcutTagHint') },
              ],
            ),
          ),
        );
      }
      return rows;
    };
    const otherRows: Array<{ item: PluginInventoryItem; stateKey: string }> = [];
    const usedOtherKeys = new Set<string>();
    for (const item of otherPlugins) {
      const identity = item.entryId || item.key || item.moduleName || '';
      const baseKey = 'other:' + (identity || 'row' + otherRows.length);
      const stateKey = usedOtherKeys.has(baseKey) ? baseKey + '#' + otherRows.length : baseKey;
      usedOtherKeys.add(stateKey);
      otherRows.push({ item, stateKey });
    }
    // 「其它已安装插件」刻意沿用侧栏官方插件面板的图标（用户决定）：
    // 每行的默认图标都是随包下发的「插件」入口图标，而不是我们自己画的兜底图形。
    const officialPluginsGlyph = (() => {
      const entry = panels.find((panel) => panel.id === 'plugins');
      return entry && entry.component ? entry.component : null;
    })();
    // 面板已消失的记忆行（孤儿行）按标识作 key。详情 key 列表与渲染路径
    // 必须共用这一个 helper，否则「全部展开」够不到这些行。
    const orphanRowKey = (item: PluginInventoryItem): string =>
      'orphan:' + normalizeName(item.entryId || item.key || item.moduleName);
    // 一个开关统管本页所有可渲染的详情块：侧栏面板行、记忆/禁用行，
    // 以及「其它已加载插件」行。
    const detailKeys = [
      ...visiblePanels.map((panel) => panel.id),
      ...orphanPanels.map(({ item }) => orphanRowKey(item)),
      ...otherRows.map(({ stateKey }) => stateKey),
    ];
    // 只要有展开项，这个控件就先执行收起，手动关掉单独一行也不会把标签翻成
    // 「全部展开」。「其它已加载插件」区也算展开项，因为它的折角会露出同样
    // 由此控件管辖的行。
    const otherSectionOpen = othersOpen && otherRows.length > 0;
    const anyDetailsExpanded = otherSectionOpen || detailKeys.some((key) => expandedPanels.has(key));
    const toggleAllDetails = (): void => {
      const opening = !anyDetailsExpanded;
      // 「其它已加载插件」区默认收起；「全部展开」也驱动该区自身状态，
      // 让页面上所有可展开行服从同一条命令。
      if (opening) {
        detailTimersRef.current.forEach((timer) => clearTimeout(timer));
        detailTimersRef.current.clear();
        detailNodeRefs.current.forEach((node) => {
          if (node && node.style) node.style.height = '';
        });
        setClosingDetails(new Set<string>());
        setOthersOpen(true);
        setExpandedPanels(new Set(detailKeys));
        return;
      }
      const openKeys = detailKeys.filter((key) => expandedPanels.has(key));
      // 只有已经展开的「其它已加载插件」区需要在其行收起动画期间保持挂载。
      // 本来就收起的就让它保持收起，避免折角上出现「先开再关」的闪烁。
      const keepOthersOpen = othersExpanded;
      if (keepOthersOpen) setOthersOpen(true);
      openKeys.forEach((key) => collapseDetail(key));
      clearDetailTimer('__all__');
      if (!keepOthersOpen) return;
      const timer = setTimeout(() => {
        detailTimersRef.current.delete('__all__');
        setOthersOpen(false);
      }, DETAIL_ANIM_MS + 20);
      detailTimersRef.current.set('__all__', timer);
    };
    return React.createElement(
      'div',
      { className: 'ss-panels' },
      React.createElement(
        'div',
        { className: 'ss-panelshead' },
        React.createElement('div', { className: 'ss-hint', style: { marginBottom: 12 } }, t('panelsHint')),
      conflicts.length > 0
        ? React.createElement(
            'div',
            { className: 'ss-banner' },
            React.createElement('span', null, `${t('conflictTitle')}：${t('conflictBody').replace('{names}', conflicts.join('、'))}`),
          )
        : null,
      inventoryBroken
        ? React.createElement(
            'div',
            { className: 'ss-banner' },
            React.createElement('span', null, t('panelInventoryRestart')),
          )
        : inventory && inventory.warning
          ? React.createElement(
              'div',
              { className: 'ss-banner' },
              React.createElement('span', null, `${t('panelInventoryUnavailable')} ${String(inventory.warning)}`),
            )
          : null,
      React.createElement(
        'div',
        { className: 'ss-toolbar' },
        React.createElement('button', { type: 'button', className: 'ss-btn', disabled: busy, onClick: presetLean }, t('presetLean')),
        React.createElement('button', { type: 'button', className: 'ss-btn', disabled: busy, onClick: presetAll }, t('presetAll')),
        hiddenIds.has(PLUGINS_PANEL_ID)
          ? React.createElement(
              'button',
              { type: 'button', className: 'ss-chip', onClick: () => bridge.openPanel(PLUGINS_PANEL_ID) },
              t('openPluginsPanel'),
            )
          : null,
      ),
      ),
      React.createElement(
        'div',
        { className: 'ss-panelslist', ref: panelsListRef, onScroll: handleRootScroll },
        React.createElement(
          'div',
          { className: 'ss-plugintoolbar' },
          React.createElement(
            'div',
            { className: 'ss-plugintoolbarcard' },
          React.createElement(
            'div',
            { className: 'ss-searchrow' },
            React.createElement('input', {
              className: 'ss-input',
              type: 'search',
              value: panelQuery,
              placeholder: t('panelsSearchPlaceholder'),
              'aria-label': t('panelsSearchPlaceholder'),
              onChange: (event: PluginInputEventLike) => {
                if (updatesOnly) exitUpdatesOnly(false);
                setPanelQuery(event.target.value);
              },
            }),
          ),
          React.createElement(
            'div',
            { className: 'ss-filterbar' },
            React.createElement(
              'div',
              { className: 'ss-scopefilter', role: 'group', 'aria-label': t('scopeFilterLabel') },
              ([
                ['all', 'scopeAll'],
                ['global', 'scopeGlobal'],
                ['session', 'scopeSession'],
              ] as [string, string][]).map(([id, key]) =>
                React.createElement(
                  'button',
                  {
                    key: id,
                    type: 'button',
                    className: scopeFilter === id ? 'ss-chip active' : 'ss-chip',
                    'aria-pressed': scopeFilter === id ? 'true' : 'false',
                    onClick: () => {
                      if (updatesOnly) exitUpdatesOnly(false);
                      setScopeFilter(id);
                    },
                  },
                  t(key),
                ),
              ),
              React.createElement('span', { className: 'ss-filterdivider', 'aria-hidden': 'true' }),
              ([
                ['enabled', 'statusEnabled'],
                ['disabled', 'statusDisabled'],
              ] as [string, string][]).map(([id, key]) =>
                React.createElement(
                  'button',
                  {
                    key: id,
                    type: 'button',
                    className: statusFilter === id ? 'ss-chip active' : 'ss-chip',
                    'aria-pressed': statusFilter === id ? 'true' : 'false',
                    onClick: () => {
                      if (updatesOnly) exitUpdatesOnly(false);
                      setStatusFilter((current) => (current === id ? 'all' : id));
                    },
                  },
                  t(key),
                ),
              ),
              React.createElement('span', { className: 'ss-filterdivider', 'aria-hidden': 'true' }),
              ([
                ['all', 'originAll'],
                ['builtin', 'panelBuiltin'],
                ['official', 'panelOfficial'],
                ['thirdparty', 'panelThirdParty'],
                ['local', 'panelLocal'],
                ['preset', 'panelPreset'],
              ] as [string, string][]).map(([id, key]) =>
                React.createElement(
                  'button',
                  {
                    key: 'origin-' + id,
                    type: 'button',
                    className: originFilter === id ? 'ss-chip active' : 'ss-chip',
                    'aria-pressed': originFilter === id ? 'true' : 'false',
                    onClick: () => {
                      if (updatesOnly) exitUpdatesOnly(false);
                      setOriginFilter(id);
                    },
                  },
                  t(key),
                ),
              ),
            ),
            React.createElement(
              Tip,
              { text: updatesError || t('panelUpdateCheckHint') },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-chip ss-checkupdates' + (updatesBusy ? ' busy' : ''),
                  disabled: updatesBusy || inventoryBroken,
                  onClick: runUpdateCheck,
                },
                React.createElement(RefreshIcon, { size: 14, className: 'ss-checkupdates-icon' }),
                t(updatesBusy ? 'panelUpdatesChecking' : 'panelCheckUpdates'),
              ),
            ),
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'ss-chip ss-expandall',
                disabled: detailKeys.length === 0,
                'aria-pressed': anyDetailsExpanded ? 'true' : 'false',
                onClick: toggleAllDetails,
              },
              t(anyDetailsExpanded ? 'collapseAllDetails' : 'expandAllDetails'),
            ),
          ),
        ),
        ),
        pendingUpdates.length > 0 && !updatesBannerClosed
          ? React.createElement(UpdateBanner, {
              t,
              rows: pendingUpdateRows,
              filtered: updatesOnly,
              updateAllBusy,
              onUpdateAll: () => updateAllPlugins(updateAllTargets),
              onShowAll: () => exitUpdatesOnly(true),
              onClose: () => {
                setUpdatesBannerClosed(true);
                if (updatesOnly) exitUpdatesOnly(true);
              },
            })
          : null,
        React.createElement(
        'div',
        { className: cx('ss-card ss-plugincard', !othersExpanded && otherPlugins.length > 0 && 'ss-plugincard-collapsed') },
        !filtering || visiblePanels.length + orphanPanels.length > 0
          ? React.createElement(
              'div',
              { className: 'ss-sectiontitle' },
              t('enabledPanelsTitle') + '（' + (visiblePanels.length + orphanPanels.length) + '）',
            )
          : null,
        panels.length === 0 && orphanPanels.length === 0
          ? React.createElement('div', { className: 'ss-empty' }, t('loading'))
          : visiblePanels.length === 0 && orphanPanels.length === 0
            ? noMatches
              ? React.createElement('div', { className: 'ss-empty' }, t('panelsSearchEmpty'))
              : filtering
                ? null
                : React.createElement('div', { className: 'ss-empty' }, t('loading'))
            : visiblePanels.map((panel) => {
              const item = findInventory(panel);
              const expanded = expandedPanels.has(panel.id);
              const tagHovered = Boolean(updateTagKeyOf(panel.id, item)) && updateTagHoverKey === updateTagKeyOf(panel.id, item);
              const row = React.createElement(
                'div',
                { className: 'ss-panelrow' },
                React.createElement('span', { className: 'ss-panelglyph' }, React.createElement(PanelGlyph, { component: panel.component, size: 15 })),
                React.createElement(
                  Tip,
                  { text: expanded ? t('panelCollapse') : t('panelExpand'), followPointer: true, muted: tagHovered },
                  React.createElement(
                    'div',
                    {
                      className: 'ss-panelmain',
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => togglePanelDetails(panel.id),
                      onKeyDown: (event: PluginKeyEventLike) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          togglePanelDetails(panel.id);
                        }
                      },
                    },
                    React.createElement('span', { className: 'ss-panellabel' }, panel.label || panel.id),
                    renderPanelInlineMeta(panel.id, item),
                    effectTagOf(item),
                  ),
                ),
                ...managementControls(item, panel.id),
                React.createElement(Switch, {
                  checked: !hiddenIds.has(panel.id),
                  label: t('panelEntryToggle').replace('{name}', panel.label || panel.id),
                  title: t('panelEntryHint'),
                  disabled: busy,
                  onChange: () => togglePanel(panel.id),
                }),
                React.createElement(
                  Tip,
                  { text: expanded ? t('panelCollapse') : t('panelExpand') },
                  React.createElement(
                    'button',
                    {
                      type: 'button',
                      className: 'ss-expand',
                      'aria-expanded': expanded ? 'true' : 'false',
                      onClick: (event: PluginClickEventLike | null) => {
                        if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
                        togglePanelDetails(panel.id);
                      },
                    },
                    React.createElement(ChevronDownIcon, { className: expanded ? 'ss-expand-icon open' : 'ss-expand-icon' }),
                  ),
                ),
              );
              return React.createElement(
                'div',
                { key: panel.id, className: 'ss-panelitem' },
                row,
                renderDetailBlock(panel.id, () => panelDetails(panel, item)),
              );
            }),
        orphanPanels.map(({ item, memory }) => {
          const rowKey = orphanRowKey(item);
          const expanded = expandedPanels.has(rowKey);
          const tagHovered = Boolean(updateTagKeyOf(null, item)) && updateTagHoverKey === updateTagKeyOf(null, item);
          const row = React.createElement(
            'div',
            { className: 'ss-panelrow' },
            React.createElement(
              'span',
              { className: 'ss-panelglyph' },
              React.createElement(PanelGlyph, { component: memory.component, size: 15 }),
            ),
            React.createElement(
              Tip,
              { text: expanded ? t('panelCollapse') : t('panelExpand'), followPointer: true, muted: tagHovered },
              React.createElement(
                'div',
                {
                  className: 'ss-panelmain',
                  role: 'button',
                  tabIndex: 0,
                  onClick: () => togglePanelDetails(rowKey),
                  onKeyDown: (event: PluginKeyEventLike) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      togglePanelDetails(rowKey);
                    }
                  },
                },
                React.createElement('span', { className: 'ss-panellabel' }, memory.label || pluginDisplayName(item)),
                renderPanelInlineMeta(null, item),
                effectTagOf(item),
              ),
            ),
            ...managementControls(item, null),
            React.createElement(
              Tip,
              { text: expanded ? t('panelCollapse') : t('panelExpand') },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-expand',
                  'aria-expanded': expanded ? 'true' : 'false',
                  onClick: (event: PluginClickEventLike | null) => {
                    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
                    togglePanelDetails(rowKey);
                  },
                },
                React.createElement(ChevronDownIcon, { className: expanded ? 'ss-expand-icon open' : 'ss-expand-icon' }),
              ),
            ),
          );
          return React.createElement(
            'div',
            { key: rowKey, className: 'ss-panelitem' },
            row,
            renderDetailBlock(rowKey, () => pluginDetails(item)),
          );
        }),
        !filtering ? fixedEntryRows() : null,
        otherPlugins.length > 0
          ? React.createElement(
              React.Fragment,
              { key: 'others' },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-sectiontitle ss-sectiontoggle',
                  'aria-expanded': othersExpanded ? 'true' : 'false',
                  onClick: () => setOthersOpen((open) => !open),
                },
                React.createElement('span', null, t('othersTitle') + '（' + otherPlugins.length + '）'),
                React.createElement(ChevronDownIcon, { className: othersExpanded ? 'ss-expand-icon open' : 'ss-expand-icon' }),
              ),
              othersExpanded ? otherRows.map(({ item, stateKey }, index) => {
                const rowKey = stateKey;
                const expanded = expandedPanels.has(rowKey);
                const tagHovered = Boolean(updateTagKeyOf(null, item)) && updateTagHoverKey === updateTagKeyOf(null, item);
                const row = React.createElement(
                  'div',
                  { className: 'ss-panelrow' },
                  React.createElement('span', { className: 'ss-panelglyph' }, React.createElement(PanelGlyph, { component: officialPluginsGlyph, size: 15 })),
                  React.createElement(
                    Tip,
                    { text: expanded ? t('panelCollapse') : t('panelExpand'), followPointer: true, muted: tagHovered },
                    React.createElement(
                      'div',
                      {
                        className: 'ss-panelmain',
                        role: 'button',
                        tabIndex: 0,
                        onClick: () => togglePanelDetails(rowKey),
                        onKeyDown: (event: PluginKeyEventLike) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            togglePanelDetails(rowKey);
                          }
                        },
                      },
                      React.createElement('span', { className: 'ss-panellabel' }, pluginDisplayName(item)),
                      renderPanelInlineMeta(null, item),
                      effectTagOf(item),
                    ),
                  ),
                  ...managementControls(item, null),
                  React.createElement(
                    Tip,
                    { text: expanded ? t('panelCollapse') : t('panelExpand') },
                    React.createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'ss-expand',
                        'aria-expanded': expanded ? 'true' : 'false',
                        onClick: (event: PluginClickEventLike | null) => {
                          if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
                          togglePanelDetails(rowKey);
                        },
                      },
                      React.createElement(ChevronDownIcon, { className: expanded ? 'ss-expand-icon open' : 'ss-expand-icon' }),
                    ),
                  ),
                );
                return React.createElement(
                  'div',
                  { key: rowKey, className: 'ss-panelitem ss-panelitem-lazy' },
                  row,
                  renderDetailBlock(rowKey, () => pluginDetails(item)),
                );
              }) : null,
            )
          : null,
        ),
      ),
    );
  };

  return { renderPanelsTab };
}

/** 清单页工厂的返回值。 */
export type PluginsTab = ReturnType<typeof createPluginsTab>;
