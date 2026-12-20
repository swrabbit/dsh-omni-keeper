/**
 * 插件入口装配：locale 注册、样式注入、隐藏面板规则、侧栏与设置页槽位注册、
 * 快速跳转快捷键、通知轮询。由 src/client/main.ts 的 ModuleLoader 工厂调用。
 *
 * 只负责「把东西挂到宿主上」，不持有界面状态；界面组件由调用方传入。
 */

import { SettingsPage } from './views/settings.js';
import { startNotifier } from './views/notify/notifier.js';
import { migrateLegacyStorage } from './state/prefs.js';
import { makeStyles } from './ui/download.js';
import { loadBootstrap } from './state/bridge.js';
import { createQuickJump, QUICK_JUMP_ID } from './views/quickjump/quick-jump.js';
import { CSS } from './styles/index.js';
import { DICT } from './core/dict.js';
import { resolveLabel, cssAttr, asRecord } from './core/format.js';
import { React } from './core/react.js';
import { PanelIcon } from './ui/icons.js';
import { TIP_DELAY, computeTipLayout } from './ui/tip.js';
import { API_BASE, MORE_PANEL_ID, MORE_ROW_BROWSE, MORE_ROW_CREATE, MORE_ROW_MARKER, NS, PANEL_ID, PLUGINS_PANEL_ID } from '../shared/constants.js';

/** 入口装配时由调用方传入的界面组件：`main.ts` 给的就是这两个。 */
export interface ApplyComponents {
  MainPanel: (props: any) => any;
  SidebarLauncher: (props: any) => any;
}

/** 把插件挂到宿主：注册文案与样式、挂隐藏面板规则、注册侧栏与设置页槽位、绑快速跳转键、起通知轮询。 */
export function applyPlugin(ctx: DshCtx, components: ApplyComponents) {
  const { MainPanel, SidebarLauncher } = components;
  migrateLegacyStorage();
  const t = ctx.locale.bind(NS);
  ctx.effect(() => ctx.locale.register(NS, DICT), 'dsh-omni-keeper: dictionaries');
  ctx.effect(() => {
    if (typeof window === 'undefined') return undefined;
    const write = (kind: string, value: unknown) => {
      try {
        const stack = asRecord(value).stack;
        const text = stack ? stack : typeof value === 'string' ? value : JSON.stringify(value);
        void bridge.api('debugLog', { message: `client-${kind}: ${String(text).slice(0, 1800)}` });
      } catch (error) {
        /* ignore */
      }
    };
    const onError = (event: ErrorEvent) => write('error', event.error || event.message);
    const onRejection = (event: PromiseRejectionEvent) => write('rejection', event.reason);
    const origError = console.error;
    console.error = (...args) => {
      try {
        write('console', args.map((arg) => (arg && arg.stack) || String(arg)).join(' '));
      } finally {
        origError.apply(console, args);
      }
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      console.error = origError;
    };
  }, 'dsh-omni-keeper: client error log');

  ctx.effect(
    () => {
      const style = document.createElement('style');
      style.id = 'dsh-omni-keeper-style';
      style.textContent = CSS;
      document.head.appendChild(style);
      return () => style.remove();
    },
    'dsh-omni-keeper: styles',
  );

  const hideStyle = document.createElement('style');
  hideStyle.id = 'dsh-omni-keeper-hide';
  document.head.appendChild(hideStyle);
  ctx.effect(
    () => () => {
      hideStyle.remove();
    },
    'dsh-omni-keeper: hide styles',
  );

  // 设置页导航图标现在走 slot：`settings.section.icon` 是设置外壳按小节 id
  // 索引的列表（DSH >= 0.2.2），用它渲染对应注册项，替代通用的齿轮兜底。

  const setHideRules = (rules?: readonly unknown[] | null) => {
    hideStyle.textContent = [...new Set((rules ?? []).filter(Boolean))].join('\n');
  };

  const rowRule = (selector: string, label: unknown) =>
    `${selector}[aria-label="${cssAttr(label)}"]{display:none!important}`;

  // 别的插件也可能往「更多」菜单里注册行；那些行不归我们管，
  // 所以自动隐藏「更多」会把它们一起埋掉。
  const hasForeignMoreRows = () => {
    try {
      if (!ctx.slots || typeof ctx.slots.entriesOfSlot !== 'function') return false;
      const entries = ctx.slots.entriesOfSlot('sidebar.panellist.actions') ?? [];
      return entries.some((entry: unknown) => {
        const options = entry && typeof entry === 'object' && (entry as { options?: unknown }).options ? (entry as { options?: unknown }).options : entry;
        const id = String(asRecord(options).id ?? '');
        return id !== '' && id !== 'entry-customization';
      });
    } catch {
      return false;
    }
  };

  const registerMoreMenuRowMarkers = () => {
    const labelsFor = () => ({
      browse: [t('moreBrowse'), 'Browse other plugins', '浏览更多插件'],
      create: [t('moreCreate'), 'Create your plugin', '创建你的插件'],
    });
    const norm = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    let frame = 0;
    const sync = () => {
      frame = 0;
      const labels = labelsFor();
      const nodes = document.querySelectorAll(
        '[class*="moreMenu"] button, [class*="moreMenu"] [role="menuitem"]',
      );
      nodes.forEach((node) => {
        const text = norm(node.textContent);
        let row = '';
        if (labels.browse.some((label) => text.includes(norm(label)))) row = 'browse';
        else if (labels.create.some((label) => text.includes(norm(label)))) row = 'create';
        if (row) node.setAttribute(MORE_ROW_MARKER, row);
        else node.removeAttribute(MORE_ROW_MARKER);
      });
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(sync);
    };
    sync();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    const offLocale = typeof ctx.locale.subscribe === 'function' ? ctx.locale.subscribe(schedule) : () => {};
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      try {
        offLocale();
      } catch {
        /* ignore */
      }
      document.querySelectorAll(`[${MORE_ROW_MARKER}]`).forEach((el) => el.removeAttribute(MORE_ROW_MARKER));
    };
  };
  ctx.effect(() => registerMoreMenuRowMarkers(), 'dsh-omni-keeper: more menu row markers');

  // 有些控件仍带原生 `title`（标签、开关、禁用按钮）。用同一套气泡替换浏览器
  // 自带的提示，延时（TIP_DELAY）和位置算法都与 React Tip 组件一致。
  const registerNativeTitleTips = () => {
    if (typeof document === 'undefined' || !document.body) return () => {};
    // 气泡放在独立的固定定位层里，layer 用 contain:strict 与文档布局/绘制彻底隔离：
    // 气泡文本与尺寸怎么变，都不会让页面重排或重绘，避免贴底时整页被挤动。
    const layer = document.createElement('div');
    layer.id = 'ss-tip-layer';
    document.body.appendChild(layer);
    const bubble = document.createElement('div');
    bubble.className = 'ss-tip';
    bubble.setAttribute('role', 'tooltip');
    bubble.setAttribute('data-side', 'top');
    bubble.style.position = 'absolute';
    bubble.style.visibility = 'hidden';
    layer.appendChild(bubble);
    let active: HTMLElement | null = null;
    let frame = 0;
    let timer = 0;
    let shown = false;

    // 贴底时滚动位置正好落在最大值上，气泡显示/隐藏引起的任何 1px 重排
    // 都会被浏览器夹到新的上限，看上去就是整页轻微下移。这里在改动前后
    // 比对滚动位置，只在 4px 以内的抖动时还原，不影响用户主动滚动。
    const tabScroller = () => document.querySelector('.ss-tabscroll') as HTMLElement | null;
    const markScroll = () => {
      const tab = tabScroller();
      return tab ? Math.round(tab.scrollTop) : null;
    };
    const guardScroll = (base: number | null) => {
      if (base === null) return;
      const tab = tabScroller();
      if (!tab) return;
      let frames = 0;
      const tick = () => {
        const now = Math.round(tab.scrollTop);
        if (now !== base) {
          // 偏差很小判为重排引起的夹取，还原；偏差大说明用户在主动滚动，放行。
          if (Math.abs(now - base) > 4) return;
          tab.scrollTop = base;
        }
        if (++frames < 15) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    const restore = () => {
      if (!active) return;
      const saved = active.getAttribute('data-ss-saved-title');
      if (saved !== null) {
        active.setAttribute('title', saved);
        active.removeAttribute('data-ss-saved-title');
      }
    };
    const hide = () => {
      const base = markScroll();
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      bubble.style.visibility = 'hidden';
      bubble.textContent = '';
      shown = false;
      restore();
      active = null;
      guardScroll(base);
    };
    const place = () => {
      frame = 0;
      const base = markScroll();
      if (!shown || !active || !bubble.textContent) return;
      const layout = computeTipLayout(active.getBoundingClientRect(), bubble);
      bubble.setAttribute('data-side', layout.side);
      bubble.style.left = `${layout.left}px`;
      bubble.style.top = `${layout.top}px`;
      bubble.style.visibility = 'visible';
      guardScroll(base);
    };
    const schedule = () => {
      if (!shown || frame) return;
      frame = requestAnimationFrame(place);
    };
    const closestTitle = (target: unknown) =>
      target && typeof (target as Element).closest === 'function' ? (target as Element).closest('[title]') : null;
    const arm = (node: HTMLElement) => {
      const text = node.getAttribute('title');
      if (!text) return;
      const base = markScroll();
      active = node;
      node.setAttribute('data-ss-saved-title', text);
      node.removeAttribute('title');
      bubble.textContent = text;
      shown = false;
      if (timer) clearTimeout(timer);
      guardScroll(base);
      timer = setTimeout(() => {
        timer = 0;
        shown = true;
        place();
      }, TIP_DELAY);
    };
    const over = (event: MouseEvent) => {
      const node = closestTitle(event.target);
      if (!node || node.closest('[data-tip]') || !node.closest('.ss-root')) return;
      if (node === active) return;
      hide();
      arm(node as HTMLElement);
    };
    const out = (event: MouseEvent | FocusEvent) => {
      if (!active) return;
      const target = event.relatedTarget as Node | null;
      if (target && typeof active.contains === 'function' && active.contains(target)) return;
      hide();
    };
    const onfocus = (event: FocusEvent) => {
      const node = closestTitle(event.target);
      if (!node || node.closest('[data-tip]') || !node.closest('.ss-root')) return;
      hide();
      arm(node as HTMLElement);
    };
    document.addEventListener('mouseover', over, true);
    document.addEventListener('mouseout', out, true);
    document.addEventListener('focusin', onfocus, true);
    document.addEventListener('focusout', out, true);
    window.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('mouseover', over, true);
      document.removeEventListener('mouseout', out, true);
      document.removeEventListener('focusin', onfocus, true);
      document.removeEventListener('focusout', out, true);
      window.removeEventListener('scroll', hide, true);
      if (frame) cancelAnimationFrame(frame);
      hide();
      bubble.remove();
      layer.remove();
    };
  };
  ctx.effect(() => registerNativeTitleTips(), 'dsh-omni-keeper: native title tooltips');

  const getLocaleId = () => {
    try {
      const snapshot = ctx.locale.getSnapshot();
      const id =
        snapshot?.active ??
        snapshot?.id ??
        snapshot?.locale ??
        snapshot?.lang ??
        snapshot?.language;
      if (typeof id === 'string' && id) return id;
    } catch {
      /* 继续往下走 */
    }
    try {
      const locale = typeof ctx.locale.getLocale === 'function' ? ctx.locale.getLocale() : null;
      const id = typeof locale === 'string' ? locale : asRecord(locale).active;
      if (typeof id === 'string' && id) return id;
    } catch {
      /* 继续往下走 */
    }
    return 'en';
  };

  const listPanels = () => {
    let entries: any[] = [];
    try {
      if (ctx.slots && typeof ctx.slots.entriesOfSlot === 'function') {
        entries = ctx.slots.entriesOfSlot('sidebar.panellist') ?? [];
      }
    } catch {
      entries = [];
    }
    const locale = getLocaleId();
    // entriesOfSlot 返回 StoredEntry 记录（{component, options, ...}）；
    // 老版本直接给平铺的 options，两种形状都要接受。
    return entries
      .map((entry: any) => {
        const options = entry && typeof entry === 'object' && entry.options ? entry.options : entry;
        return {
          id: String(options?.id ?? ''),
          order: Number(options?.order ?? 100),
          label: resolveLabel(options, t, locale),
          component: entry && entry.component ? entry.component : null,
          registrant: entry && typeof entry.registrant === 'string' ? entry.registrant : '',
          // `registrant` 对内 bundle 只是压缩后的变量名；`module` 才是提供该面板
          // 的真实包名，用来反查清单。
          module: entry && typeof entry.module === 'string' ? entry.module : '',
        };
      })
      .filter((panel) => panel.id !== '')
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  };

  const listSettingsSections = () => {
    let entries: any[] = [];
    try {
      if (ctx.slots && typeof ctx.slots.entries === 'function') {
        entries = ctx.slots.entries('settings.section') ?? [];
      }
    } catch {
      entries = [];
    }
    if ((!Array.isArray(entries) || entries.length === 0) && ctx.slots && typeof ctx.slots.entriesOfSlot === 'function') {
      try {
        entries = ctx.slots.entriesOfSlot('settings.section') ?? [];
      } catch {
        entries = [];
      }
    }
    const locale = getLocaleId();
    return entries
      .map((entry) => {
        const options = entry && typeof entry === 'object' && entry.options ? entry.options : entry;
        const id = String(options?.id ?? '');
        return {
          id,
          order: Number(options?.order ?? 100),
          label: resolveLabel(options, t, locale) || id,
        };
      })
      .filter((section) => section.id !== '')
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  };

  let lastHidden: string[] = [];

  const applyHide = (hiddenIds?: unknown, panels?: unknown) => {
    const set = new Set((Array.isArray(hiddenIds) ? hiddenIds : []).filter((id): id is string => typeof id === 'string'));
    lastHidden = [...set];
    const rules: string[] = [];
    const list = Array.isArray(panels) ? panels : listPanels();
    for (const panel of list as Array<{ id: string; label: string }>) {
      if (set.has(panel.id)) {
        rules.push(rowRule('button[class*="panelRow"]', panel.label || panel.id));
      }
    }
    const moreChildrenVisible = !set.has(MORE_ROW_BROWSE) || !set.has(MORE_ROW_CREATE);
    const moreHidden =
      set.has(MORE_PANEL_ID) || (!moreChildrenVisible && !hasForeignMoreRows());
    if (moreHidden) {
      // 「更多」入口沿用侧栏自己的本地化标签。
      for (const label of ['更多', 'More']) {
        rules.push(rowRule('button[class*="panelRow"]', label));
      }
    }
    if (set.has(MORE_ROW_BROWSE)) {
      rules.push(`[${MORE_ROW_MARKER}="browse"]{display:none!important}`);
    }
    if (set.has(MORE_ROW_CREATE)) {
      rules.push(`[${MORE_ROW_MARKER}="create"]{display:none!important}`);
    }
    setHideRules(rules);
  };

  const subscribePanels = (callback: () => void) => {
    const offs: Array<() => void> = [];
    const wrap = (register: () => unknown) => {
      try {
        const off = register();
        if (typeof off === 'function') offs.push(off as () => void);
      } catch {
        /* slot 与 locale 订阅可选 */
      }
    };
    wrap(() => ctx.slots.subscribe('sidebar.panellist', callback));
    wrap(() => ctx.slots.subscribe('sidebar.panellist.actions', callback));
    wrap(() => ctx.locale.subscribe(callback));
    return () => {
      for (const off of offs) {
        try {
          off();
        } catch {
          /* ignore */
        }
      }
    };
  };

  const api = async (method: string, payload?: Record<string, unknown>) => {
    let url: string;
    try {
      url = new URL(`${API_BASE}${method}`, document.baseURI).toString();
    } catch {
      url = `${API_BASE}${method}`;
    }
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`HTTP ${response.status}`);
    }
    if (!data || data.ok !== true) {
      throw new Error(data?.error?.message || `HTTP ${response.status}`);
    }
    return data.value;
  };

  const openSession = async (sessionId: string) => {
    try {
      if (ctx.uiWorkspace && typeof ctx.uiWorkspace.openSession === 'function') {
        const result = ctx.uiWorkspace.openSession(sessionId);
        if (result && typeof result.then === 'function') await result;
        return true;
      }
    } catch (error) {
      console.warn('[dsh-omni-keeper] openSession failed:', error);
    }
    /* 绝不退化为选中会话面板：那样会显示一个新的空白会话，
    而不是用户要的那个。 */
    return false;
  };

  const openPanel = (panelId: string) => {
    try {
      if (ctx.layout && typeof ctx.layout.selectPanel === 'function') {
        ctx.layout.selectPanel(panelId);
        return true;
      }
    } catch {
      /* ignore */
    }
    return false;
  };

  const copyText = async (text: unknown) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(String(text));
      }
    } catch {
      /* 剪贴板可选 */
    }
  };

  /**
  * 打开宿主设置弹窗并定位到本插件的小节。弹窗状态由 slot 作用域内的 store
  * 持有（`sidebar.settings` → `store.actions.openSection`），没有对外暴露
  * 客户端服务，所以只能从 slot host 面拿这个 store；内部结构一旦变动，
  * 就改点宿主自己的侧栏触发按钮，等弹窗挂载后选中我们标记过的导航行。
  * 两条路都不存在时返回 false，由调用方退化为提示气泡。
  */
  const openSettings = () => {
    try {
      const slots = ctx.slots;
      const entries = slots && typeof slots.entriesOfSlot === 'function' ? slots.entriesOfSlot('sidebar.settings') : null;
      const entry = (entries || []).find((candidate: any) => candidate && candidate.store !== undefined);
      const host = slots && typeof slots.hostFace === 'function' ? slots.hostFace() : null;
      const store = host && typeof host.storeOf === 'function' && entry ? host.storeOf(entry) : null;
      const actions = store && store.actions;
      if (actions && typeof actions.openSection === 'function') {
        actions.openSection(PANEL_ID);
        return true;
      }
      if (actions && typeof actions.open === 'function') {
        actions.open();
        return true;
      }
    } catch (error) {
      console.warn('[dsh-omni-keeper] settings store route unavailable:', error);
    }

    try {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
      const trigger =
        document.querySelector('[class*="settingsArea"] button[aria-haspopup="dialog"]') ||
        document.querySelector('button[aria-haspopup="dialog"][aria-keyshortcuts]');
      const triggerButton = trigger as HTMLElement | null;
      if (!triggerButton || typeof triggerButton.click !== 'function') return false;
      triggerButton.click();
      let attempts = 0;
      const focusSection = () => {
        if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
        if (!document.querySelector('[role="dialog"]')) {
          attempts += 1;
          if (attempts < 40 && typeof requestAnimationFrame === 'function') requestAnimationFrame(focusSection);
          return;
        }
        const wanted = String(t('settingsNav') ?? '').replace(/\s+/g, '');
        let nav: HTMLElement | null = null;
        document.querySelectorAll('[role="dialog"] nav button').forEach((button) => {
          if (wanted !== '' && String(button.textContent ?? '').replace(/\s+/g, '').endsWith(wanted)) {
            nav = button as HTMLElement;
          }
        });
        const navButton = nav as HTMLElement | null;
        if (navButton && typeof navButton.click === 'function') {
          navButton.click();
          return;
        }
        attempts += 1;
        if (attempts < 40 && typeof requestAnimationFrame === 'function') requestAnimationFrame(focusSection);
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusSection);
      return true;
    } catch (error) {
      console.warn('[dsh-omni-keeper] settings trigger fallback unavailable:', error);
      return false;
    }
  };

  const openSettingsSection = (sectionId: unknown) => {
    const id = String(sectionId || '');
    if (!id) return false;
    try {
      const slots = ctx.slots;
      const entries = slots && typeof slots.entriesOfSlot === 'function' ? slots.entriesOfSlot('sidebar.settings') : null;
      const entry = (entries || []).find((candidate: any) => candidate && candidate.store !== undefined);
      const host = slots && typeof slots.hostFace === 'function' ? slots.hostFace() : null;
      const store = host && typeof host.storeOf === 'function' && entry ? host.storeOf(entry) : null;
      const actions = store && store.actions;
      if (actions && typeof actions.openSection === 'function') {
        actions.openSection(id);
        return true;
      }
      if (actions && typeof actions.open === 'function') {
        actions.open();
        return true;
      }
    } catch (error) {
      console.warn('[dsh-omni-keeper] settings section route unavailable:', error);
    }
    return false;
  };

  // 记住哪些插件拥有侧栏面板：插件在运行时被禁用后，刷新页面也还能保留
  // 该行和「启用」按钮。
  const PANEL_MEMORY_KEY = 'dsh-omni-keeper:panel-memory';
  const readPanelMemory = () => {
    try {
      const raw = window.localStorage.getItem(PANEL_MEMORY_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  };
  const writePanelMemory = (entries: Record<string, unknown>) => {
    try {
      window.localStorage.setItem(PANEL_MEMORY_KEY, JSON.stringify(entries));
    } catch (error) {
      // 尽力而为：内存里的映射在本次会话内仍然可用。
    }
  };

  let quickJump: ReturnType<typeof createQuickJump> | null = null;
  let quickJumpShortcuts: Record<string, any> | null = null;
  let quickJumpShortcutError = '';
  let quickJumpRecording = false;
let pendingTabSwitch: Record<string, unknown> | null = null;
  const quickJumpKeyListeners = new Set<(keys: string[]) => void>();
  const readQuickJumpKeys = () => {
    try {
      const entries = quickJumpShortcuts && typeof quickJumpShortcuts.catalog?.getSnapshot === 'function'
        ? quickJumpShortcuts.catalog.getSnapshot()
        : null;
      const row = Array.isArray(entries) ? entries.find((entry) => entry && entry.id === QUICK_JUMP_ID) : null;
      return Array.isArray(row?.keys) ? row.keys : [];
    } catch (error) {
      return [];
    }
  };
  const publishQuickJumpKeys = () => {
    const keys = readQuickJumpKeys();
    for (const listener of quickJumpKeyListeners) {
      try {
        listener(keys);
      } catch (error) {
        /* 忽略监听器异常 */
      }
    }
  };

  const bridge = {
    api,
    listPanels,
    listSettingsSections,
    getLocaleId,
    openPanel,
    openSettingsSection,
    setPendingTab: (payload?: unknown) => {
      pendingTabSwitch = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    },
    takePendingTab: () => {
      const value = pendingTabSwitch;
      pendingTabSwitch = null;
      return value;
    },
    openSettings,
    copyText,
    applyHide,
    subscribePanels,
    hasForeignMoreRows,
    openSession,
    quickJump: () => {
      if (quickJump) quickJump.toggle();
    },
    shortcutKeys: readQuickJumpKeys,
    shortcutError: () => quickJumpShortcutError,
    shortcutPlatform: () => {
      try {
        return quickJumpShortcuts && typeof quickJumpShortcuts.platform === 'string'
          ? quickJumpShortcuts.platform
          : 'windows';
      } catch (error) {
        return 'windows';
      }
    },
    describeShortcut: (binding: unknown) => {
      try {
        if (!quickJumpShortcuts || typeof quickJumpShortcuts.describeBinding !== 'function') return null;
        const info = quickJumpShortcuts.describeBinding(binding);
        if (!info) return null;
        const conflicts = Array.isArray(info.conflicts)
          ? info.conflicts.filter((id: unknown) => id !== QUICK_JUMP_ID)
          : [];
        return { ...info, conflicts };
      } catch (error) {
        return null;
      }
    },
    saveShortcut: async (binding: unknown) => {
      const shortcuts = quickJumpShortcuts;
      if (!shortcuts || typeof shortcuts.edit !== 'function') throw new Error('shortcut service unavailable');
      const snapshot = shortcuts.config && typeof shortcuts.config.getSnapshot === 'function'
        ? shortcuts.config.getSnapshot()
        : null;
      if (!snapshot || snapshot.revision === undefined) throw new Error('shortcut config unavailable');
      const result = await shortcuts.edit({ type: 'set', id: QUICK_JUMP_ID, binding }, snapshot.revision);
      if (result && result.status === 'saved') return result;
      const reason = result && result.issue
        ? String(result.issue)
        : result && Array.isArray(result.conflicts) && result.conflicts.length > 0
          ? result.conflicts.join(',')
          : String((result && result.status) || 'unknown');
      throw new Error(reason);
    },
    resetShortcut: async () => {
      if (!quickJumpShortcuts || typeof quickJumpShortcuts.edit !== 'function') {
        throw new Error(quickJumpShortcutError || 'shortcut service unavailable');
      }
      const snapshot = quickJumpShortcuts.config?.getSnapshot?.();
      const revision = snapshot?.revision;
      if (revision === undefined) throw new Error('shortcut config not ready');
      const result = await quickJumpShortcuts.edit({ type: 'reset', id: QUICK_JUMP_ID }, revision);
      if (!result || result.status !== 'saved') {
        throw new Error(
          result?.issue
            ?? (result?.conflicts?.length ? `conflicts: ${result.conflicts.join(', ')}` : result?.status ?? 'reset failed'),
        );
      }
      return result;
    },
    setShortcutRecording: (active: unknown) => {
      quickJumpRecording = active === true;
      try {
        if (quickJumpShortcuts && typeof quickJumpShortcuts.recording === 'function') {
          return Promise.resolve(quickJumpShortcuts.recording(active === true)).catch(() => {});
        }
      } catch (error) {
        /* ignore */
      }
      return Promise.resolve();
    },
    subscribeShortcutKeys: (listener: unknown) => {
      if (typeof listener !== 'function') return () => {};
      quickJumpKeyListeners.add(listener as (keys: string[]) => void);
      (listener as (keys: string[]) => void)(readQuickJumpKeys());
      return () => quickJumpKeyListeners.delete(listener as (keys: string[]) => void);
    },
    panelMemory: readPanelMemory(),
    rememberPanels: writePanelMemory,
    ...makeStyles(),
  };
  quickJump = createQuickJump(bridge, t);

  // 会话级快速跳转：桌面端为 Ctrl+Alt+K（macOS 为 Cmd+Option+K）。
  // Web 端宿主把 Ctrl+Alt+K 用于侧栏搜索，所以 Web 改用 Ctrl+Alt+J 避开冲突。
  // Web/Linux 只接受 Slash/Comma/Period 这类默认键，因此不单独声明 web:linux。
  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['shortcuts'], (scope) => {
        scope.effect(() => {
          const shortcuts = scope.shortcuts;
          if (!shortcuts || typeof shortcuts.register !== 'function') return () => {};
          quickJumpShortcuts = shortcuts;
          const defaults = {
            'desktop:macos': { code: 'KeyK', modifiers: ['primary', 'alt'] },
            'desktop:windows': { code: 'KeyK', modifiers: ['primary', 'alt'] },
            'desktop:linux': { code: 'KeyK', modifiers: ['primary', 'alt'] },
            'web:macos': { code: 'KeyJ', modifiers: ['primary', 'alt'] },
            'web:windows': { code: 'KeyJ', modifiers: ['primary', 'alt'] },
          };
          let dispose = () => {};
          try {
            dispose = shortcuts.register({
              id: QUICK_JUMP_ID,
              label: () => t('quickJump'),
              aliases: ['jump', 'quick jump', '快速跳转', 'palette'],
              defaults,
              regions: ['page', 'editable'],
              modals: [],
              resolve: () => (quickJumpRecording
                ? { status: 'pass' }
                : {
                    status: 'handled',
                    run: () => {
                      if (quickJump) quickJump.toggle();
                    },
                  }),
            });
            quickJumpShortcutError = '';
          } catch (error) {
            const reason = asRecord(error).message;
            quickJumpShortcutError = String(reason ?? error);
            console.warn('[dsh-omni-keeper] quick jump shortcut registration failed:', error);
          }
          const offCatalog = shortcuts.catalog && typeof shortcuts.catalog.subscribe === 'function'
            ? shortcuts.catalog.subscribe(() => publishQuickJumpKeys())
            : () => {};
          publishQuickJumpKeys();
          return () => {
            try {
              dispose();
            } catch (error) {
              /* ignore */
            }
            try {
              offCatalog();
            } catch (error) {
              /* ignore */
            }
            quickJumpShortcuts = null;
          };
        }, 'dsh-omni-keeper: quick jump shortcut');
      });
    }
  } catch (error) {
    console.warn('[dsh-omni-keeper] quick jump shortcut unavailable:', error);
  }

  /** 注册时若宿主缺少某个 slot，也不让整个插件挂掉。 */
  const safeRegister = (options: Record<string, unknown>, component: unknown) => {
    try {
      return ctx.slots.register(options, component);
    } catch (error) {
      console.warn('[dsh-omni-keeper] slot registration failed:', options?.name, error);
      return () => {};
    }
  };

  ctx.effect(
    () =>
      safeRegister(
        {
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 2,
          label: () => t('panelName'),
          locale: NS,
        },
        (owner?: { size?: number; active?: unknown } | null) => React.createElement(SidebarLauncher, {
          size: owner?.size ?? 16,
          active: Boolean(owner?.active),
          t,
        }),
      ),
    'dsh-omni-keeper: panel launcher',
  );

  ctx.effect(
    () =>
      safeRegister(
        {
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({
            t,
            bridge,
            getSessions: () => ctx.sessions,
            pickDirectory: () =>
              ctx.uiWorkspace && typeof ctx.uiWorkspace.pickDirectory === 'function'
                ? ctx.uiWorkspace.pickDirectory()
                : Promise.reject(new Error('directory picker is unavailable')),
          }),
        },
        MainPanel,
      ),
    'dsh-omni-keeper: main panel',
  );

  ctx.effect(
    () =>
      safeRegister(
        {
          name: 'settings.section',
          id: 'dsh-omni-keeper',
          order: 60,
          label: () => t('settingsNav'),
          locale: NS,
          inject: () => ({
            t,
            bridge,
            pickDirectory: () =>
              ctx.uiWorkspace && typeof ctx.uiWorkspace.pickDirectory === 'function'
                ? ctx.uiWorkspace.pickDirectory()
                : Promise.reject(new Error('directory picker is unavailable')),
          }),
        },
        SettingsPage,
      ),
    'dsh-omni-keeper: settings page',
  );

  // DSH >= 0.2.2：设置外壳通过 `settings.section.icon` 取行图标，并按对应的
  // settings.section id 过滤。用与侧栏启动项相同的图标，不必再改 DOM。
  ctx.effect(
    () =>
      safeRegister(
        {
          name: 'settings.section.icon',
          id: 'dsh-omni-keeper',
          locale: NS,
        },
        (owner?: { size?: number; active?: unknown } | null) => React.createElement(PanelIcon, { size: owner?.size ?? 16, active: Boolean(owner?.active) }),
      ),
    'dsh-omni-keeper: settings section icon',
  );

  ctx.effect(() => {
    const reapply = () => applyHide(lastHidden, listPanels());
    const off = subscribePanels(reapply);
    // 在面板首次打开前预热门级快照缓存，隐藏面板的 CSS 也能用同一次响应
    // 立即生效。
    loadBootstrap(bridge)
      .then((value) => {
        lastHidden = Array.isArray(value?.state?.hiddenPanels) ? value.state.hiddenPanels : [];
        reapply();
      })
      .catch(() => {
        /* 读不到状态时面板列表保持可见 */
      });
    return off;
  }, 'dsh-omni-keeper: hidden panel state');

  // 整个应用会话期间都运行，不只在插件页挂载时。
  ctx.effect(() => startNotifier(bridge, t, ctx), 'dsh-omni-keeper: notification notifier');
}
