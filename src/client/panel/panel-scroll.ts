/**
 * 面板滚动与「回到顶部」。
 *
 * 主面板有两类滚动容器：插件标签用的是 `.ss-panelswrap`，其他标签用的是 `.ss-tabscroll`。
 * 这里统一处理「滚动超过阈值就显示回顶按钮」以及「点按钮平滑回顶」两件事。
 */
import { React } from '../core/react.js';

/** 滚动超过该距离（px）后显示「回到顶部」按钮。 */
export const BACK_TO_TOP_THRESHOLD = 480;

/** 把给定区域里真正在滚动的那一层滚回顶部。 */
export function scrollNodeToTop(node: any): void {
  if (!node) return;
  // 面板的滚动层可能不是传入的那个节点（标签容器、外层、内层都可能），
  // 所以从面板根往下扫一遍，只回顶 scrollTop 已经大于 0 的容器。
  // 不用 scrollTo({behavior:'smooth'})：在这个 Electron 环境里它对嵌套滚动层不生效。
  const root = typeof node.closest === 'function' ? node.closest('.ss-root') || node : node;
  const targets: any[] = [];
  const collect = (el: any) => {
    if (!el || el.nodeType !== 1) return;
    if (el.scrollTop > 0) targets.push(el);
    const kids = el.children;
    for (let i = 0; kids && i < kids.length; i += 1) collect(kids[i]);
  };
  collect(root);
  if (!targets.length) {
    node.scrollTop = 0;
    return;
  }
  for (let i = 0; i < targets.length; i += 1) targets[i].scrollTop = 0;
}

/**
 * 「回到顶部」按钮的状态与行为。
 *
 * @param getNode 按当前标签返回需要滚动的容器，调用时机为点击按钮时
 * @returns show 是否显示按钮；handleScroll 容器的 onScroll；backToTop 回顶；
 *          reset 切换标签时把按钮收起
 */
export function useBackToTop(getNode: () => any): {
  show: boolean;
  handleScroll: (event: any) => void;
  backToTop: () => void;
  reset: () => void;
} {
  const [show, setShow] = React.useState(false);

  const handleScroll = (event: any) => {
    const top = event && event.currentTarget ? event.currentTarget.scrollTop : 0;
    const next = top > BACK_TO_TOP_THRESHOLD;
    if (next !== show) setShow(next);
  };

  const backToTop = () => scrollNodeToTop(getNode());

  const reset = () => setShow(false);

  return { show, handleScroll, backToTop, reset };
}
