// @ts-check
//! 关系图上的名字摆在哪（蓝图 `web.md`「仪表盘」第 4 条「子代理」的关系图）：纯函数，坐标全是屏幕上的（这一块里的 px），画在 `graph.js`。
//!
//! 2026-12-07 网页验收：长名字被面板右边切掉（「Review the websocket reconne」）、有的名字第一个字被别的圆点盖住、已完成的绿点名字时有时无。
//! 现在：每个名字先试点的正下方，压到别的名字、别的圆点上的换到正上方、右边、左边；靠边的往里挪，不出这一块；四个地方都放不下的不露
//! （排在最前面的，指针停着的那一个，照正下方硬放）。

/** 名字离点的边多远、离这一块的边至少多远、别的圆点四周再让出多少（px） */
export const LABEL = { gap: 3, edge: 4, pad: 2 };

/**
 * @typedef {{x0: number, y0: number, x1: number, y1: number}} Rect
 * @typedef {{key: string, x: number, y: number, r: number, w: number, h: number, must?: boolean}} Want 一个要露的名字：点的中心、点的半径、名字多宽多高
 * @typedef {{x: number, y: number, r: number}} Dot 一个圆点（挡着名字的）
 */

/**
 * 照先后一个个放（先放的占住，排在前面的是指针停着的、它的父子、选中的、根、等人的、在跑的，再是结束了的）。交回放下的那几个名字的左上角
 * 离它的点的中心多远。
 * @param {Want[]} wants @param {Dot[]} dots 图上所有的圆点（连名字自己的点） @param {{w: number, h: number}} box 这一块多大
 * @returns {Map<string, {x: number, y: number}>}
 */
export function placeLabels(wants, dots, box) {
  /** @type {Rect[]} */
  const taken = [];
  /** @type {Map<string, {x: number, y: number}>} */
  const out = new Map();
  for (const a of wants) {
    // 点在这一块外面（拖、缩放以后）的名字不露，不硬挪进来
    if (a.x < 0 || a.y < 0 || a.x > box.w || a.y > box.h) continue;
    const spots = spotsOf(a).map((s) => inside(s, a, box));
    const free = spots.find((r) => !taken.some((b) => overlaps(r, b)) && !dots.some((d) => hitsDot(r, d)));
    const pick = free ?? (a.must ? spots[0] : null);
    if (!pick) continue;
    taken.push(pick);
    out.set(a.key, { x: pick.x0 - a.x, y: pick.y0 - a.y });
  }
  return out;
}

/** 一个名字能放的四个地方（先后：正下方、正上方、右边、左边），没挪进这一块之前 @param {Want} a @returns {Rect[]} */
function spotsOf(a) {
  const off = a.r + LABEL.gap;
  const mid = a.y - a.h / 2;
  return [
    { x0: a.x - a.w / 2, y0: a.y + off },
    { x0: a.x - a.w / 2, y0: a.y - off - a.h },
    { x0: a.x + off, y0: mid },
    { x0: a.x - off - a.w, y0: mid },
  ].map((p) => ({ ...p, x1: p.x0 + a.w, y1: p.y0 + a.h }));
}

/** 靠边的往里挪（左右、上下都留 `LABEL.edge`）；比这一块还宽的贴左边 @param {Rect} r @param {Want} a @param {{w: number, h: number}} box @returns {Rect} */
function inside(r, a, box) {
  const e = LABEL.edge;
  const x0 = Math.max(e, Math.min(box.w - e - a.w, r.x0));
  const y0 = Math.max(e, Math.min(box.h - e - a.h, r.y0));
  return { x0, y0, x1: x0 + a.w, y1: y0 + a.h };
}

/** 两个名字叠在一起 @param {Rect} a @param {Rect} b */
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** 名字压在一个圆点上（圆点四周再让出 `LABEL.pad`） @param {Rect} r @param {Dot} d */
function hitsDot(r, d) {
  const nx = Math.max(r.x0, Math.min(d.x, r.x1));
  const ny = Math.max(r.y0, Math.min(d.y, r.y1));
  const rr = d.r + LABEL.pad;
  return (nx - d.x) ** 2 + (ny - d.y) ** 2 < rr * rr;
}
