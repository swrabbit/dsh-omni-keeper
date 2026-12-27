/**
 * 版本变化区间：旧版本 → 新版本。
 *
 * 版本号统一用等宽字体，箭头两侧留白由 flex gap 固定。同一列表传入按最长
 * 版本号算出的 `fromWidthCh` / `toWidthCh` 后，新旧版本各自成列、左对齐，
 * 所有行的箭头落在同一竖线上；否则箭头会随版本号位数左右漂移。
 */
import { React } from '../core/react.js';

export interface VersionRangeProps {
  current?: string | null;
  latest?: string | null;
  /** 旧版本列宽（等宽字符数），同一列表传相同值。 */
  fromWidthCh?: number;
  /** 新版本列宽（等宽字符数），同一列表传相同值。 */
  toWidthCh?: number;
}

/** 统一补 `v` 前缀并兜底未知版本。 */
function versionText(value?: string | null): string {
  return 'v' + String(value || '?');
}

/** 计算一组版本号在等宽字体下的最大字符长度，用作列宽（ch）。 */
export function maxVersionLength(values: Array<string | null | undefined>): number {
  return values.reduce((max, value) => Math.max(max, versionText(value).length), 0);
}

export function VersionRange(props: VersionRangeProps) {
  const from = versionText(props.current);
  const to = versionText(props.latest);
  const fromStyle = props.fromWidthCh ? { width: `${props.fromWidthCh}ch` } : undefined;
  const toStyle = props.toWidthCh ? { width: `${props.toWidthCh}ch` } : undefined;
  return React.createElement(
    'span',
    { className: 'ss-verrange' },
    React.createElement('span', { className: 'ss-verrange-from', style: fromStyle }, from),
    React.createElement(
      'span',
      { className: 'ss-verrange-arrow', 'aria-hidden': 'true' },
      '→',
    ),
    React.createElement('span', { className: 'ss-verrange-to', style: toStyle }, to),
  );
}
