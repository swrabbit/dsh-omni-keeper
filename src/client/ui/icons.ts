/**
 * 全部内联 SVG 图标（纯展示组件，不发起请求）。
 */
import { React } from '../core/react.js';

/** 图标统一入参：`size` 决定宽高（缺省按各图标自己的默认值），`className` 透传到 `svg`。 */
export interface IconProps {
  size?: number | string;
  className?: string;
}

/** 侧栏磁贴标识：面板框内两条列表加一颗星。 */
export function PanelIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    React.createElement('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 4.5 }),
    React.createElement('rect', { x: 5.5, y: 14.9, width: 13, height: 3, rx: 1.5 }),
    React.createElement('rect', { x: 7.2, y: 7.9, width: 9.3, height: 3, rx: 1.5 }),
    React.createElement('path', {
      d: 'M18.4 8.1 Q18.4 9.8 20.1 9.8 Q18.4 9.8 18.4 11.5 Q18.4 9.8 16.7 9.8 Q18.4 9.8 18.4 8.1 Z',
      fill: 'currentColor',
      stroke: 'none',
    }),
  );
}

/** 回收站空态插图：大号垃圾桶。 */
export function TrashEmptyIcon(props?: IconProps) {
  const size = Number(props?.size) || 40;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M4 6.5h16' }),
    React.createElement('path', { d: 'M9.2 6.5V4.6h5.6v1.9' }),
    React.createElement('path', { d: 'M6.6 6.5l.9 13.2h9l.9-13.2' }),
    React.createElement('path', { d: 'M10.2 10v6' }),
    React.createElement('path', { d: 'M13.8 10v6' }),
  );
}

/** 展开与收起用的向下箭头。 */
export function ChevronDownIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M6 9.5l6 6 6-6' }),
  );
}

/** 回到顶部用的向上箭头。 */
export function ArrowUpIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M12 19V5' }),
    React.createElement('path', { d: 'M6 11l6-6 6 6' }),
  );
}

/** 深色主题。 */
export function MoonIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M20.7 13.1A8.6 8.6 0 1 1 10.9 3.3a6.7 6.7 0 0 0 9.8 9.8Z' }),
  );
}

/** 通知已静音。 */
export function BellOffIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M8.7 3.4A6 6 0 0 1 18 8.6c0 3.3.7 5.4 1.4 6.5' }),
    React.createElement('path', { d: 'M17 17H4.6a2 2 0 0 1-1.4-3.4A2 2 0 0 0 3.7 12V8.6a6 6 0 0 1 .6-2.6' }),
    React.createElement('path', { d: 'M3 3l18 18' }),
    React.createElement('path', { d: 'M10.3 21a2 2 0 0 0 3.4 0' }),
  );
}

/** 未绑定工作区。 */
export function FolderOffIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', {
      d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
    }),
    React.createElement('path', { d: 'M2 2l20 20' }),
  );
}

/** 通知。 */
export function BellIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', {
      d: 'M18 8.6a6 6 0 0 0-12 0c0 3.4-.7 5.5-1.4 6.6a1 1 0 0 0 .9 1.5h13a1 1 0 0 0 .9-1.5c-.7-1.1-1.4-3.2-1.4-6.6Z',
    }),
    React.createElement('path', { d: 'M10.3 21a2 2 0 0 0 3.4 0' }),
  );
}

/** 顶部横幅提示。 */
export function BannerIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('rect', { x: 3, y: 5, width: 18, height: 13, rx: 2 }),
    React.createElement('path', { d: 'M3 9h18' }),
  );
}

/** 提示音与音量。 */
export function SpeakerIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M3 9h4.2L12 5.6v12.8L7.2 15H3z' }),
    React.createElement('path', { d: 'M15.6 8.7a5 5 0 0 1 0 6.6' }),
    React.createElement('path', { d: 'M18 6.5a7.8 7.8 0 0 1 0 11' }),
  );
}

/** 外部链接。 */
export function ExternalLinkIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M14 4h6v6' }),
    React.createElement('path', { d: 'M20 4l-9 9' }),
    React.createElement('path', { d: 'M18.5 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4.5' }),
  );
}

/** 删除。 */
export function TrashIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M4 6h16' }),
    React.createElement('path', { d: 'M9.5 6V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V6' }),
    React.createElement('path', { d: 'M6.5 6l.9 13.1a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 6' }),
    React.createElement('path', { d: 'M10 11v5M14 11v5' }),
  );
}

/** 自保护与权限。 */
export function ShieldIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M12 3l7 3v5.2c0 4.4-3 7.7-7 9.8-4-2.1-7-5.4-7-9.8V6z' }),
    React.createElement('path', { d: 'M9 11.6l2.1 2.1 4-4' }),
  );
}

/** 侧边栏。 */
export function SidebarIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('rect', { x: 3, y: 4.5, width: 18, height: 15, rx: 2 }),
    React.createElement('path', { d: 'M9 4.5v15' }),
  );
}

/** 导出文件。 */
export function ExportFileIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z' }),
    React.createElement('path', { d: 'M13 3v6h6' }),
    React.createElement('path', { d: 'M12 12.5v5.5M9.5 15.5L12 18l2.5-2.5' }),
  );
}

/** 清除记录。 */
export function EraserIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M5 19.5h14' }),
    React.createElement('path', { d: 'M7 18l-3-3a1.5 1.5 0 0 1 0-2.1l8-8a1.5 1.5 0 0 1 2.1 0l4 4a1.5 1.5 0 0 1 0 2.1l-7 7z' }),
    React.createElement('path', { d: 'M9.5 6.5l8 8' }),
  );
}

/** 警告三角。 */
export function AlertIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M12 3.5 21 20H3z' }),
    React.createElement('path', { d: 'M12 9.5v4.5' }),
    React.createElement('path', { d: 'M12 17.4v.1' }),
  );
}

/** 工作区与目录。 */
export function FolderIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }),
  );
}

/** 查看与预览。 */
export function EyeIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6z' }),
    React.createElement('circle', { cx: '12', cy: '12', r: '2.6' }),
  );
}

/** 快捷键。 */
export function KeyboardIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('rect', { x: 3, y: 7, width: 18, height: 10, rx: 2 }),
    React.createElement('path', { d: 'M6.6 10.3h.01M9.6 10.3h.01M12.6 10.3h.01M15.6 10.3h.01M17.4 10.3h.01M8 13.7h8' }),
  );
}

/** 图标加文字的行前缀，图标固定走 `ss-fieldicon` 样式。 */
export function iconLabel(icon: unknown, text: unknown) {
  return React.createElement('span', { className: 'ss-fieldicon' }, icon, text);
}

/** 卸载插件。 */
export function PackageMinusIcon(props?: IconProps) {
  const size = Number(props?.size) || 14;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M12 3 4 7v10l8 4 8-4V7l-8-4Z' }),
    React.createElement('path', { d: 'm4 7 8 4 8-4' }),
    React.createElement('path', { d: 'M12 11v10' }),
    React.createElement('path', { d: 'M8 13.5h8', strokeWidth: 2 }),
  );
}

/** 设置。 */
export function GearIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('circle', { cx: 12, cy: 12, r: 3.1 }),
    React.createElement('path', {
      d: 'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z',
    }),
  );
}

/**
 * 备份与恢复：三段数据库盘 + 右下双向环形箭头。
 * 原图是 1024 网格的实心稿，路径体较长，单独提成常量，组件只负责外壳。
 */
const BACKUP_DB_PATH =
  'M495.36 869.248c18.176 58.88 54.208 110.592 103.04 148.032a626.176 626.176 0 0 1-109.44 6.4h-25.216c-212.608 0-386.56-57.92-457.344-141.568v-155.008c70.848 84.288 244.736 142.08 450.752 142.08h38.208v0.064zM457.152 431.36c-206.08 0-386.368-57.856-450.752-141.632V141.632C77.248 57.984 251.136 0 463.744 0h25.856c212.224 0 386.112 57.984 456.896 141.632v148.032C875.712 373.504 701.824 431.36 495.36 431.36h-38.208z m0 296.256c-212.48-0.448-386.368-57.984-457.024-141.632V431.296c70.784 83.84 244.672 141.632 450.688 141.632H515.2a330.88 330.88 0 0 0-45.12 154.176h-12.928v0.448z m109.44-25.728a229.504 229.504 0 0 1 225.408-206.528 226.368 226.368 0 0 1 173.888 83.648l44.992-32.256 12.8 193.152-180.544-70.272 44.992-32.256c-25.6-30.08-63.552-46.72-102.976-44.992a145.216 145.216 0 0 0-141.696 115.904h-76.8v-6.4z m225.408 180.288a145.216 145.216 0 0 0 141.632-115.904h90.112a229.504 229.504 0 0 1-225.28 206.016 225.728 225.728 0 0 1-180.352-90.112l-45.056 25.728-6.4-180.736 160.576 77.632-38.72 25.856a134.4 134.4 0 0 0 103.04 51.52h0.448z';

/** 备份与恢复入口按钮。 */
export function BackupIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 1024 1024',
      fill: 'currentColor',
      stroke: 'none',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: BACKUP_DB_PATH }),
  );
}

/** 更多应用：宫格加一个加号。 */
export function MoreAppsIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1,
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('rect', { x: 2.25, y: 2.25, width: 4, height: 4, rx: 1 }),
    React.createElement('rect', { x: 2.25, y: 9.75, width: 4, height: 4, rx: 1 }),
    React.createElement('rect', { x: 9.75, y: 9.75, width: 4, height: 4, rx: 1 }),
    React.createElement('path', { d: 'M11.75 1.75v5M9.25 4.25h5' }),
  );
}

/** 风车装饰图形。 */
export function PinwheelIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1,
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', {
      d: 'M7.84457 5.06199C11.6605 4.93876 14.7962 6.14848 14.8484 7.76397C14.8875 8.97461 13.1838 10.0696 10.7215 10.5942',
    }),
    React.createElement('path', {
      d: 'M5.12742 8.07731C5.00419 4.26138 6.21391 1.12568 7.8294 1.07351C9.04004 1.03441 10.135 2.73808 10.6596 5.20037',
    }),
    React.createElement('path', {
      d: 'M8.02457 10.6802C4.20865 10.8034 1.07294 9.5937 1.02077 7.97821C0.981678 6.76758 2.68535 5.67262 5.14763 5.14798',
    }),
    React.createElement('path', {
      d: 'M10.7476 7.89535C10.8708 11.7113 9.66109 14.847 8.0456 14.8991C6.83496 14.9382 5.74 13.2346 5.21536 10.7723',
    }),
  );
}

/** 新增。 */
export function PlusIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1,
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M8 2V14' }),
    React.createElement('path', { d: 'M2 8H14' }),
  );
}

/** 菜单项的选中勾。 */
export function MenuCheckIcon(props?: IconProps) {
  const size = Number(props?.size) || 14;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M5 12.5l4.5 4.5L19 7.5' }),
  );
}

/** 关闭叉的两条线段：viewBox 16 内 3.75→12.25，几何对称，跨 8.5 单位。 */
const CLOSE_PATHS = ['M3.75 3.75L12.25 12.25', 'M12.25 3.75L3.75 12.25'];

/** 关闭叉。用几何线条而不是字体里的 `×`，避免不同字体下字形偏出正中。 */
export function CloseIcon(props?: IconProps) {
  const size = Number(props?.size) || 14;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    ...CLOSE_PATHS.map((d) => React.createElement('path', { key: d, d })),
  );
}

/** 原生 DOM 场景用的同款关闭叉（快速跳转面板等非 React 节点）。 */
export function closeIconMarkup(size = 12): string {
  const paths = CLOSE_PATHS.map((d) => `<path d="${d}"/>`).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true">${paths}</svg>`;
}

/** 复制。 */
export function CopyIcon(props?: IconProps) {
  const size = Number(props?.size) || 13;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('rect', { x: 5.5, y: 5.5, width: 8, height: 8, rx: 1.6 }),
    React.createElement('path', { d: 'M10.5 3.5H4.1A1.6 1.6 0 0 0 2.5 5.1v6.4' }),
  );
}

/** 会话与笔记。 */
export function NoteIcon(props?: IconProps) {
  const size = Number(props?.size) || 14;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M6.2 11.6V4.4l6-1.2v7.2' }),
    React.createElement('circle', { cx: 4.4, cy: 11.7, r: 1.8 }),
    React.createElement('circle', { cx: 10.4, cy: 10.4, r: 1.8 }),
  );
}

/** 恢复与继续。 */
export function PlayIcon(props?: IconProps) {
  const size = Number(props?.size) || 12;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M5.4 3.6 12 8l-6.6 4.4z' }),
  );
}

/** 停用图标：圆圈中间一横。 */
export function BanIcon(props?: IconProps) {
  const size = Number(props?.size) || 12;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.35,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('circle', { cx: 8, cy: 8, r: 5.8 }),
    React.createElement('path', { d: 'M5.4 8h5.2' }),
  );
}

/** 成功勾选。 */
export function CheckCircleIcon(props?: IconProps) {
  const size = Number(props?.size) || 12;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.35,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('circle', { cx: 8, cy: 8, r: 5.8 }),
    React.createElement('path', { d: 'M5.4 8.2 7.3 10.1 10.7 6.5' }),
  );
}

/** 上传。 */
export function UploadIcon(props?: IconProps) {
  const size = Number(props?.size) || 12;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M8 10.6V2.8' }),
    React.createElement('path', { d: 'M5.1 5.6 8 2.7l2.9 2.9' }),
    React.createElement('path', { d: 'M3.2 10.2v2.1c0 .5.4.9.9.9h7.8c.5 0 .9-.4.9-.9v-2.1' }),
  );
}

/** 重置。 */
export function ResetIcon(props?: IconProps) {
  const size = Number(props?.size) || 12;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M3.4 8a4.6 4.6 0 1 0 1.5-3.4' }),
    React.createElement('path', { d: 'M2.8 2.9v3h3' }),
  );
}

/** 转圈加载：只提供 `ss-modalspin` 钩子，动画在样式里。 */
export function SpinnerIcon(props?: IconProps) {
  const size = Number(props?.size) || 16;
  return React.createElement('span', {
    className: 'ss-modalspin',
    style: { width: size, height: size },
    'aria-hidden': 'true',
  });
}

/** 刷新与检查更新。 */
export function RefreshIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8' }),
    React.createElement('path', { d: 'M21 3v5h-5' }),
  );
}

/** 快速跳转：圆内的闪电。 */
export function JumpIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('circle', { cx: 12, cy: 12, r: 8.5 }),
    React.createElement('path', {
      d: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
      transform: 'translate(3.84 3.84) scale(0.68)',
    }),
  );
}

/** 自动整理：星芒，表示由规则自动处理。 */
export function SparklesIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M9.6 4.6 11.2 9.3 15.9 10.9 11.2 12.5 9.6 17.2 8 12.5 3.3 10.9 8 9.3Z' }),
    React.createElement('path', { d: 'M18.2 3.4v3.4M16.5 5.1h3.4' }),
    React.createElement('path', { d: 'M18.6 15.4v2.8M17.2 16.8h2.8' }),
  );
}

/** 统计：柱状图。 */
export function ChartIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('path', { d: 'M4 20V11' }),
    React.createElement('path', { d: 'M10 20V5' }),
    React.createElement('path', { d: 'M16 20v-6' }),
    React.createElement('path', { d: 'M22 20V8' }),
  );
}

/** 搜索。 */
export function SearchIcon(props?: IconProps) {
  const size = Number(props?.size) || 15;
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: props?.className,
      'aria-hidden': 'true',
    },
    React.createElement('circle', { cx: 10.5, cy: 10.5, r: 6.5 }),
    React.createElement('path', { d: 'm19.5 19.5-4-4' }),
  );
}
