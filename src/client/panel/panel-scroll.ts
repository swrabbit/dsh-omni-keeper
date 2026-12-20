/**
 * 面板滚动与「回到顶部」。
 *
 * 主面板有两类滚动容器：插件标签用的是 `.ss-panelswrap`，其他标签用的是 `.ss-tabscroll`。
 * 这里统一处理「滚动超过阈值就显示回顶按钮」以及「点按钮平滑回顶」两件事。
 */
import { React } from '../core/react.js';

/** 滚动超过该距离（px）后显示「回到顶部」按钮。 */
export const BACK_TO_TOP_THRESHOLD = 480;

/** 回顶动画的时长上限与下限（毫秒）；距离越远越接近上限，短距离不至于拖沓。 */
const BACK_TO_TOP_MAX_DURATION = 320;
const BACK_TO_TOP_MIN_DURATION = 150;

/** 正在播放的回顶动画帧句柄。 */
let backToTopFrame = 0;

/** 停下正在播放的回顶动画。 */
const stopBackToTop = () => {
  if (backToTopFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(backToTopFrame);
  backToTopFrame = 0;
};

/** 系统开了「减少动态效果」时不做回顶动画。 */
const reduceMotion = () => {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
};

/**
 * 逐帧把正在滚动的层推到顶部。
 *
 * 不用 scrollTo({behavior:'smooth'})：在这个 Electron 环境里它对嵌套滚动层不生效。
 * 每帧重新取一次滚动层：滚动过程中面板可能重渲染并换掉容器，抓旧引用会改到已脱离文档的节点上，
 * 表现就是滚到一半停住。动画期间用户一动滚轮或触摸就立刻停手，不与用户抢滚动。
 */
const easeToTop = (getTargets: () => any[]) => {
  const first = getTargets();
  if (!first.length) return;
  stopBackToTop();
  if (
    reduceMotion() ||
    typeof window === 'undefined' ||
    typeof requestAnimationFrame !== 'function'
  ) {
    const list = getTargets();
    for (let i = 0; i < list.length; i += 1) list[i].scrollTop = 0;
    return;
  }
  let far = 0;
  for (let i = 0; i < first.length; i += 1) {
    const from = first[i].scrollTop;
    if (from > far) far = from;
  }
  const duration = Math.min(
    BACK_TO_TOP_MAX_DURATION,
    Math.max(BACK_TO_TOP_MIN_DURATION, 140 + far * 0.18),
  );
  let begin = 0;
  let prev = 0;
  // 上一帧结束时看到的最大 scrollTop，用来判断位置是不是被外部往回推了
  let lastMax = far;
  const step = (now: number) => {
    if (!begin) begin = now;
    const t = Math.min(1, (now - begin) / duration);
    // ease-out：起步快、收尾轻。按「本帧相对上一帧的剩余比例」缩放，
    // 不依赖最初记下的距离，容器被换掉后也能接上。
    const p = 1 - Math.pow(1 - t, 3);
    const ratio = prev < 1 ? (1 - p) / (1 - prev) : 0;
    const list = getTargets();
    let top = 0;
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].scrollTop > top) top = list[i].scrollTop;
    }
    // 位置反而更靠下：用户自己滚了，或被重渲染恢复过，说明有人接管，直接停手
    if (top > lastMax + 12) {
      backToTopFrame = 0;
      return;
    }
    let rest = 0;
    for (let i = 0; i < list.length; i += 1) {
      const el = list[i];
      const cur = el.scrollTop;
      if (cur > 0) el.scrollTop = t >= 1 ? 0 : cur * ratio;
      if (el.scrollTop > rest) rest = el.scrollTop;
    }
    prev = p;
    lastMax = rest;
    if (t < 1 && rest >= 1) {
      backToTopFrame = requestAnimationFrame(step);
      return;
    }
    backToTopFrame = 0;
    const tail = getTargets();
    for (let i = 0; i < tail.length; i += 1) tail[i].scrollTop = 0;
  };
  backToTopFrame = requestAnimationFrame(step);
};

/** 把给定区域里真正在滚动的那一层滚回顶部。 */
export function scrollNodeToTop(node: any): void {
  if (!node) return;
  // 面板的滚动层可能不是传入的那个节点（标签容器、外层、内层都可能），
  // 所以从面板根往下扫一遍，只回顶 scrollTop 已经大于 0 的容器。
  const root = typeof node.closest === 'function' ? node.closest('.ss-root') || node : node;
  const collect = (): any[] => {
    const targets: any[] = [];
    const walk = (el: any) => {
      if (!el || el.nodeType !== 1) return;
      if (el.scrollTop > 0) targets.push(el);
      const kids = el.children;
      for (let i = 0; kids && i < kids.length; i += 1) walk(kids[i]);
    };
    walk(root);
    if (targets.length) return targets;
    return node.scrollTop > 0 ? [node] : [];
  };
  easeToTop(collect);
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
