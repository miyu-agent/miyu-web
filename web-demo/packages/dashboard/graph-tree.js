// @ts-check
//! 子代理图的树状排法（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：卡里的小树（`mini`）、放大看的树状（`tree`）都从上往下长。
//! 2026-12-07 主人看 20 个子代理：「树状会全部排在一行，导致特别宽，而不是利用可用区域」——一层兄弟一行放不下的换行，排成几行格子挂在
//! 父亲下面；照这一块的宽高挑一个换行的宽，让整张缩放下来最大。纯函数，画在 `graph.js`。

import { ROOT, FIT, MINI_MAX, fitGraph } from './graph-model.js';

/**
 * 卡里、树状的尺寸（px，同 `style.css`）：`col` 一个占多宽（兄弟之间），`row` 一层多高，`wrap` 同一层换行以后下一行多高，
 * `half` 点、名牌的半高（线从这里接），`spine` 换了行的一组左边留给竖线的那一条，`r` 线拐弯的圆角
 */
export const MINI = { col: 36, row: 44, wrap: 40, half: 7, spine: 12, r: 4 };
/** 树状从上往下（2026-12-05 主人：「改成竖着的吧」）：名牌照正中摆 */
export const TREE = { col: 172, row: 112, wrap: 100, half: 31, spine: 16, r: 8, chip: 152, rootChip: 168 };

/**
 * 一条线怎么走（都是相对父的位置，父挪的时候跟着挪）：从父底下往下到 `bus0` 那条横线；换到第二行往后的，沿横线到左边那条竖线
 * （`spine`，`null` 是第一行），顺竖线下到这一行上面那条横线（`bus`），再横着到它正上方、往下接它的顶边。
 * @typedef {{bus0: number, bus: number, spine: number|null}} Edge
 * @typedef {{x: number, y: number, d: number, parent: string|null, edge: Edge|null}} Pos
 * @typedef {{pos: Map<string, Pos>, box: {x0: number, y0: number, x1: number, y1: number}, depth: number, leaves: number, budget: number}} Layout
 */

/** 树状里名牌多宽（根宽一点） @param {string} key */
export const chipWidth = (key) => (key === ROOT ? TREE.rootChip : TREE.chip);

/**
 * 排位置：一层兄弟照先后从左往右排，一行排不下 `budget` 那么宽的换行（每行匀一点）；父在第一行的正中上方，没换行的就是在孩子们正中，
 * 只有一个孩子的在它正上方。父的排在子的前面（画线时父的已经在了）。`box` 是画出来占的地方（连名牌、竖线）。
 * @param {import('./graph-model.js').GNode[]} forest @param {'mini'|'tree'} mode @param {number} [budget] 一行最多多宽（不给的不换行）
 * @returns {Layout}
 */
export function layoutTree(forest, mode, budget = Infinity) {
  const M = mode === 'mini' ? MINI : TREE;
  let leaves = 0;
  let depth = 0;
  /**
   * 量一棵：多宽、多深（最底下那一个的中心到它自己的中心）、它自己在这一块里的哪个横坐标；孩子们排成几行
   * @typedef {{key: string, d: number, parent: string|null, w: number, h: number, ax: number, spine: number|null,
   *   rows: {y: number, items: {b: Block, x: number}[]}[]}} Block
   * @param {string} key @param {import('./graph-model.js').GNode[]} kids @param {number} d @param {string|null} parent @returns {Block}
   */
  const measure = (key, kids, d, parent) => {
    depth = Math.max(depth, d);
    if (!kids.length) {
      leaves++;
      return { key, d, parent, w: M.col, h: 0, ax: M.col / 2, spine: null, rows: [] };
    }
    const subs = kids.map((k) => measure(k.key, k.kids, d + 1, key));
    const packed = packRows(subs.map((b) => b.w), budget - M.spine);
    const left = packed.length > 1 ? M.spine : 0;
    let y = M.row;
    let wide = 0;
    let h = 0;
    const rows = packed.map((idx) => {
      let x = left;
      let tall = 0;
      const items = idx.map((i) => {
        const it = { b: subs[i], x };
        x += subs[i].w;
        tall = Math.max(tall, subs[i].h);
        return it;
      });
      const row = { y, items };
      wide = Math.max(wide, x);
      h = y + tall;
      y += tall + M.wrap;
      return row;
    });
    const first = rows[0].items;
    const a = first[0].x + first[0].b.ax;
    const z = /** @type {{b: Block, x: number}} */ (first.at(-1)).x + /** @type {{b: Block, x: number}} */ (first.at(-1)).b.ax;
    const ax = (a + z) / 2;
    return { key, d, parent, w: Math.max(wide, ax + M.col / 2), h, ax, spine: left ? left / 2 : null, rows };
  };
  const root = measure(ROOT, forest, 0, null);

  /** @type {Map<string, Pos>} */
  const pos = new Map();
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => {
    box.x0 = Math.min(box.x0, x0); box.y0 = Math.min(box.y0, y0); box.x1 = Math.max(box.x1, x1); box.y1 = Math.max(box.y1, y1);
  };
  /** @param {Block} b @param {number} x0 @param {number} y0 @param {Edge|null} edge */
  const place = (b, x0, y0, edge) => {
    const x = x0 + b.ax;
    pos.set(b.key, { x, y: y0, d: b.d, parent: b.parent, edge });
    const half = mode === 'mini' ? 12 : chipWidth(b.key) / 2;
    grow(x - half, y0 - M.half - 2, x + half, y0 + M.half + 2);
    if (b.spine != null) grow(x0 + b.spine - 2, y0, x0 + b.spine + 2, y0);
    const bus0 = M.row / 2;
    b.rows.forEach((row, r) => {
      const e = { bus0, bus: r === 0 ? bus0 : row.y - M.wrap / 2, spine: r === 0 || b.spine == null ? null : x0 + b.spine - x };
      for (const it of row.items) place(it.b, x0 + it.x, y0 + row.y, e);
    });
  };
  place(root, 0, 0, null);
  // 原点放在根上（同原来：根在 (0, 0)，测试、动画都照它）
  const rx = /** @type {Pos} */ (pos.get(ROOT)).x;
  for (const p of pos.values()) p.x -= rx;
  box.x0 -= rx;
  box.x1 -= rx;
  return { pos, box, depth, leaves, budget };
}

/**
 * 一组宽度照先后排成几行，每行不超过 `max`（一个就比 `max` 宽的自己一行）；排得开几行以后匀一点：同样的行数找最窄的那个上限
 * （20 个一行放 8 个排成 8、8、4，不如 7、7、6）。交回每行是第几个到第几个。
 * @param {number[]} widths @param {number} max @returns {number[][]}
 */
export function packRows(widths, max) {
  const greedy = (/** @type {number} */ lim) => {
    /** @type {number[][]} */
    const rows = [[]];
    let acc = 0;
    widths.forEach((w, i) => {
      const row = /** @type {number[]} */ (rows.at(-1));
      if (row.length && acc + w > lim + 1e-6) {
        rows.push([i]);
        acc = w;
      } else {
        row.push(i);
        acc += w;
      }
    });
    return rows;
  };
  const first = greedy(max);
  if (first.length <= 1) return first;
  const total = widths.reduce((a, b) => a + b, 0);
  const step = Math.max(1, Math.min(...widths) / 4);
  for (let lim = Math.max(Math.max(...widths), total / first.length); lim < max; lim += step) {
    const rows = greedy(lim);
    if (rows.length <= first.length) return rows;
  }
  return first;
}

/** 挑换行的宽时试的这几个缩放（照它算出一行多宽，排完看整张实际能放多大） */
const TRIES = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];

/**
 * 照这一块的宽高排：试几种一行多宽，挑整张放得最大的那个（一样大的挑最宽的，少的时候同原来一行排开）。卡里的高照最高 `MINI_MAX` 算。
 * @param {import('./graph-model.js').GNode[]} forest @param {'mini'|'tree'} mode @param {number} w @param {number} h
 * @returns {Layout}
 */
export function fitTree(forest, mode, w, h) {
  const f = FIT[mode];
  const hh = mode === 'mini' ? MINI_MAX : h;
  /** @type {Layout|null} */
  let best = null;
  let bestS = -1;
  for (const s of TRIES) {
    if (s > f.max) continue;
    const L = layoutTree(forest, mode, Math.max(1, (w - 2 * f.pad) / s));
    const got = fitGraph(L.box, w, hh, mode).s;
    if (got > bestS + 1e-6) {
      best = L;
      bestS = got;
    }
  }
  return /** @type {Layout} */ (best);
}

/**
 * 一条线（从派它的那一个到它）：顺着 `Edge` 横平竖直地走，拐弯处圆一点；关系图（`force`）是一条直线。
 * @param {'mini'|'tree'|'force'} mode @param {{x: number, y: number}} p 父 @param {{x: number, y: number}} c 子 @param {Edge|null} [e]
 */
export function edgePath(mode, p, c, e = null) {
  const f = (/** @type {number} */ n) => Math.round(n * 10) / 10;
  if (mode === 'force' || !e) return `M${f(p.x)} ${f(p.y)} L${f(c.x)} ${f(c.y)}`;
  const M = mode === 'mini' ? MINI : TREE;
  const pts = [{ x: p.x, y: p.y + M.half }, { x: p.x, y: p.y + e.bus0 }];
  if (e.spine != null) pts.push({ x: p.x + e.spine, y: p.y + e.bus0 }, { x: p.x + e.spine, y: p.y + e.bus });
  pts.push({ x: c.x, y: p.y + e.bus }, { x: c.x, y: c.y - M.half });
  return roundedPath(pts, M.r, f);
}

/**
 * 折线拐弯处换成小圆角（同一点、一条直线上的中间点去掉；圆角不超过两边各一半长）
 * @param {{x: number, y: number}[]} raw @param {number} r @param {(n: number) => number} f
 */
function roundedPath(raw, r, f) {
  /** @type {{x: number, y: number}[]} */
  const pts = [];
  for (const q of raw) {
    const last = pts.at(-1);
    if (last && Math.abs(last.x - q.x) < 0.05 && Math.abs(last.y - q.y) < 0.05) continue;
    const prev = pts.at(-2);
    // 和前两个在一条线上（都竖着或都横着）：中间那个不要
    if (prev && last && ((Math.abs(prev.x - last.x) < 0.05 && Math.abs(last.x - q.x) < 0.05) || (Math.abs(prev.y - last.y) < 0.05 && Math.abs(last.y - q.y) < 0.05))) pts.pop();
    pts.push(q);
  }
  if (pts.length < 2) return `M${f(raw[0].x)} ${f(raw[0].y)} L${f(raw[raw.length - 1].x)} ${f(raw[raw.length - 1].y)}`;
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const s = { x: b.x - ((b.x - a.x) / l1) * rr, y: b.y - ((b.y - a.y) / l1) * rr };
    const t = { x: b.x + ((c.x - b.x) / l2) * rr, y: b.y + ((c.y - b.y) / l2) * rr };
    d += ` L${f(s.x)} ${f(s.y)} Q${f(b.x)} ${f(b.y)} ${f(t.x)} ${f(t.y)}`;
  }
  const z = /** @type {{x: number, y: number}} */ (pts.at(-1));
  return `${d} L${f(z.x)} ${f(z.y)}`;
}
