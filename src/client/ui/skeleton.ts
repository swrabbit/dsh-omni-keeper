/**
 * 骨架屏、Logo、图标错误边界与更新提示条。
 */
import { React } from '../core/react.js';
import { CloseIcon, PanelIcon, type IconProps } from './icons.js';
import { Tip } from './tip.js';
import { VersionRange, maxVersionLength } from './version-range.js';

/** 提示条里的一行：插件显示名 + 当前/最新版本；moduleName/entryId 供批量更新回传。 */
export interface UpdateBannerRow {
  key?: string | number;
  name: string;
  current?: string | null;
  latest?: string | null;
  moduleName?: string;
  entryId?: string | null;
}

/** 更新提示条入参：`filtered` 表示当前是筛选后的视图，可给「显示全部」入口。 */
export interface UpdateBannerProps {
  t: (key: string) => string;
  rows?: UpdateBannerRow[];
  filtered?: boolean;
  /** 点击「全部更新」；批量排队与执行逻辑接入前可以不传。 */
  onUpdateAll?: () => void;
  /** 批量更新进行中时禁用按钮。 */
  updateAllBusy?: boolean;
  onClose?: () => void;
  onShowAll?: () => void;
}

/** 更新提示条：一行文案汇总可更新数量与名字，悬停给出逐包的版本对比。 */
export function UpdateBanner(props: UpdateBannerProps = { t: (key: string) => key }) {
  const { t, rows, onClose, filtered, onShowAll, onUpdateAll, updateAllBusy } = props;
  const list = Array.isArray(rows) ? rows : [];
  // 新旧版本列按最长项固定宽度，让气泡里所有箭头纵向对齐。
  const fromWidthCh = maxVersionLength(list.map((row) => row.current));
  const toWidthCh = maxVersionLength(list.map((row) => row.latest));
  const names = list.map((row) => row.name).join('、');
  const line = (filtered ? t('panelUpdatesShowing') : t('panelUpdatesBanner'))
    .replace('{n}', String(list.length))
    .replace('{names}', names);
  const tip = [
    t('panelUpdatesFound').replace('{n}', String(list.length)),
    ...list.map((row) => row.name + '  v' + String(row.current || '?') + ' → v' + String(row.latest || '?')),
    t('panelUpdatesManualHint'),
  ].join('\n');
  const bubble = React.createElement(
    'div',
    { className: 'ss-updatepopbody' },
    React.createElement('div', { className: 'ss-updatepophead' }, t('panelUpdatesFound').replace('{n}', String(list.length))),
    React.createElement(
      'div',
      { className: 'ss-updatepoplist' },
      list.map((row) =>
        React.createElement(
          'div',
          { key: row.key, className: 'ss-updatepoprow' },
          React.createElement('span', { className: 'ss-updatepopname' }, row.name),
          React.createElement(
            'span',
            { className: 'ss-updatepopvers' },
            React.createElement(VersionRange, {
              current: row.current,
              latest: row.latest,
              fromWidthCh,
              toWidthCh,
            }),
          ),
        ),
      ),
    ),
    React.createElement('div', { className: 'ss-updatepophint' }, t('panelUpdatesManualHint')),
  );
  return React.createElement(
    Tip,
    { text: tip, bubbleClass: 'ss-updatepop', bubbleContent: bubble },
    React.createElement(
      'div',
      { className: 'ss-updatebanner' },
      React.createElement(
        'span',
        { className: 'ss-updatebannerbody' },
        React.createElement('span', { className: 'ss-updatebannertext' }, line),
        filtered
          ? null
          : React.createElement(
              'span',
              { className: 'ss-updatebannertail' },
              t('panelUpdatesBannerTail'),
            ),
      ),
      filtered && onShowAll
        ? React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-updatebannerlink',
              onClick: (event: { stopPropagation(): void }) => {
                event.stopPropagation();
                onShowAll();
              },
            },
            t('panelUpdatesShowAll'),
          )
        : null,
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'ss-updatebannerlink',
          disabled: updateAllBusy === true,
          onClick: (event: { stopPropagation(): void }) => {
            event.stopPropagation();
            if (onUpdateAll) onUpdateAll();
          },
        },
        t('panelUpdateAll'),
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'ss-updateclose',
          title: t('close'),
          'aria-label': t('close'),
          onClick: (event: { stopPropagation(): void }) => {
            event.stopPropagation();
            if (onClose) onClose();
          },
        },
        React.createElement(CloseIcon, { size: 12 }),
      ),
    ),
  );
}

/** 错误边界实例：只暴露渲染与 state。 */
export interface IconBoundaryInstance {
  state: { failed: boolean };
  props: { fallback?: unknown; children?: unknown };
  render(): unknown;
}

/** 错误边界类：契约与 class 表达式一致。 */
export type IconBoundaryClass = new (props: {
  fallback?: unknown;
  children?: unknown;
}) => IconBoundaryInstance;

/** 错误边界类缓存，首次用到时才构造。 */
export let iconBoundary: IconBoundaryClass | null = null;

/** 取错误边界类（懒建）：图标渲染抛错就换成兜底图形，别把整块面板带走。 */
export function getIconBoundary(): IconBoundaryClass {
  if (!iconBoundary) {
    const Boundary = class extends React.Component {
      constructor(inner: { fallback?: unknown; children?: unknown }) {
        super(inner);
        this.state = { failed: false };
      }
      static getDerivedStateFromError() {
        return { failed: true };
      }
      componentDidCatch() {
        /* 保住管理面板，图标位置交给通用字形 */
      }
      render() {
        return this.state.failed ? this.props.fallback : this.props.children;
      }
    };
    // React 句柄是 any，类表达式的类型无法与接口对齐，这里只做一次边界断言。
    iconBoundary = Boundary as unknown as IconBoundaryClass;
  }
  return iconBoundary;
}

/** 品牌标：圆角底加面板图标，尺寸按比例缩放。 */
export function Logo(props?: IconProps) {
  const size = Number(props?.size) || 34;
  return React.createElement(
    'span',
    {
      style: {
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${Math.round(size * 0.28)}px`,
        background: 'var(--ss-logobg, var(--ss-surface, var(--dsw-alias-bg-layer-2)))',
        border: 'var(--ss-line-w, 0.5px) solid var(--ss-line, var(--dsw-alias-border-l2))',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--dsw-alias-brand-primary)',
        flex: 'none',
      },
    },
    React.createElement(PanelIcon, { size: Math.round(size * 0.55) }),
  );
}

/** 首屏骨架屏：几条占位线模拟列表，`aria-busy` 标记加载中。 */
export function BootstrapSkeleton() {
  return React.createElement(
    'div',
    { className: 'ss-pane ss-pane-main ss-skeleton', 'aria-busy': 'true' },
    React.createElement(
      'div',
      { className: 'ss-skelmeta' },
      React.createElement('span', { className: 'ss-skel ss-skel-line', style: { width: 78 } }),
      React.createElement('span', { className: 'ss-skel ss-skel-line', style: { width: 44 } }),
    ),
    React.createElement('div', { className: 'ss-skel ss-skel-group' }),
    [0, 1, 2].map((index) =>
      React.createElement(
        'div',
        { key: index, className: 'ss-skelrow' },
        React.createElement('span', { className: 'ss-skel ss-skel-circle' }),
        React.createElement(
          'span',
          { className: 'ss-skellines' },
          React.createElement('span', {
            className: 'ss-skel ss-skel-line',
            style: { width: index === 1 ? '46%' : '58%' },
          }),
          React.createElement('span', {
            className: 'ss-skel ss-skel-line small',
            style: { width: '34%' },
          }),
        ),
      ),
    ),
  );
}
