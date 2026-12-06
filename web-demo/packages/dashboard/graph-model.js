// @ts-check
//! 子代理图的数（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：从后台任务那棵树里挑出子代理、起名字、数、照这一块的大小摆。纯函数，
//! 树状、卡里的排位置在 `graph-tree.js`，关系图的力仿真在 `graph-force.js`，画在 `graph.js`。

import { compareJobs } from '../../src/lib/jobs.js';

/** 根（这个会话自己）的编号 */
export const ROOT = '';

/**
 * 图上的一个子代理：`status` 是画成什么样（等人的、停在半路的都算 `waiting`），`elapsed` 是用了多少毫秒（跑着的照 `now` 算），
 * `tokens` 是它自己的会话的用量（没读进来的 `null`）。`title` 是它真有的标题（没起名字的空），`name` 是图上写的那一截（没起名字的
 * `null`，照 `n` 写「子代理 N」），`n` 是它在兄弟里第几个派出去的（从 1 起）。
 * @typedef {{key: string, job: string, title: string, name: string|null, n: number, session: string|null, status: Status, state: string,
 *   attention: string|null, fork: boolean, since: number|null, duration: number|null, tokens: number|null, step: Step|null, kids: GNode[]}} GNode
 * @typedef {{kind: 'thinking'|'writing'}|{kind: 'tool', text: string}} Step 此刻在做的那一步（`model.js` 的 `currentStep`）
 * @typedef {'running'|'waiting'|'done'|'failed'|'stopped'} Status
 */

/**
 * 只留子代理（后台命令不画；子代理下面的后台命令也不画，它派的子代理照样往下挂）。兄弟照派出去的先后排（后台任务卡是在跑的在前、
 * 新的在前，图上照那样排，一个做完了就挪位置；2026-12-07 子代理多了换行以后挪得更显眼），`n` 照这个先后编。
 * @param {any[]} tree 后台任务那棵树（`taskTree`）
 * @param {(session: string) => Step|null} [stepOf] 一个子代理的会话此刻在做哪一步（在跑、等人的才问）
 * @returns {GNode[]}
 */
export function agentForest(tree, stepOf) {
  return (tree ?? []).filter((x) => x?.what === 'agent').map((x) => ({ x, since: typeof x.since === 'number' ? x.since : null, job: String(x.job ?? '') }))
    .sort(sentFirst)
    .map(({ x, since, job }, i) => {
      const title = isPlaceholder(x.title, job, x.session) ? '' : String(x.title).trim();
      return {
        key: String(x.key), job, title, name: title ? clipName(title) : null, n: i + 1, session: x.session ?? null,
        status: statusOf(x), state: String(x.state ?? ''), attention: x.attention ?? null, fork: x.fork === true,
        since, duration: typeof x.duration === 'number' ? x.duration : null,
        tokens: typeof x.tokens === 'number' ? x.tokens : null,
        step: stepOf && x.session && (x.state === 'running' || x.state === 'paused') ? stepOf(x.session) : null,
        kids: agentForest(x.kids, stepOf),
      };
    });
}

/** 任务编号的写法（`j2`、`j2.1`；同 `lib/jobs.js`），场所的并行支线的编号是会话编号 */
const JOB_ID = /^j\d+(\.\d+)*$/;

/** 先派的在前：两个都是任务编号的照编号，不然照开始的时刻（没有时刻的排后面） @param {{since: number|null, job: string}} a @param {typeof a} b */
function sentFirst(a, b) {
  if (JOB_ID.test(a.job) && JOB_ID.test(b.job)) return compareJobs(a.job, b.job);
  return (a.since ?? Infinity) - (b.since ?? Infinity) || 0;
}

/**
 * 标题算不算没起名字：空的、就是任务编号（`j3`）、就是会话编号（`01a2477c-5ca7-…`，场所的支线没有标题时任务表里只有它）。
 * 2026-12-07 主人看 20 个子代理的图：有的名字是会话编号「01a24…」。
 * @param {any} title @param {string} job @param {any} session
 */
export function isPlaceholder(title, job, session) {
  const s = typeof title === 'string' ? title.trim() : '';
  if (!s || s === job || s === session || JOB_ID.test(s)) return true;
  // 整个的、截过的（`01a2477c-5ca7…`）、不带横线的一长串十六进制
  return /^[0-9a-f]{8}(-[0-9a-f]{1,12})+…?$/i.test(s) || /^[0-9a-f]{8}…$/i.test(s) || /^[0-9a-f]{24,}$/i.test(s);
}

/** 图上的名字最多多宽：中日文一个字算 2、英文一个字母算 1，约 16 个汉字（2026-12-07 主人：有的名字是一整句话） */
export const NAME_WIDTH = 32;

/** 一个字占几格：中日韩、全角、表情算 2，别的算 1 @param {number} cp */
const cellOf = (cp) => (
  (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff)
  || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff)
  || (cp >= 0x20000 && cp <= 0x3fffd) ? 2 : 1);

/** 一串字多宽（照 `cellOf`） @param {string} s */
export const textWidth = (s) => [...s].reduce((n, c) => n + cellOf(/** @type {number} */ (c.codePointAt(0))), 0);

/**
 * 名字截到 `max` 那么宽：只要第一行、连着的空白并成一个，放不下的截掉、末尾接「…」（全名在悬停提示里）。
 * @param {string} title @param {number} [max]
 */
export function clipName(title, max = NAME_WIDTH) {
  const s = String(title).trim().split('\n')[0].replace(/\s+/g, ' ').trim();
  if (textWidth(s) <= max) return s;
  let out = '';
  let w = 0;
  for (const c of s) {
    const cw = cellOf(/** @type {number} */ (c.codePointAt(0)));
    if (w + cw > max - 1) break;
    out += c;
    w += cw;
  }
  return `${out.trimEnd()}…`;
}

/** 画成什么样：等人确认、在问人、停在半路的是 `waiting` @param {any} x @returns {Status} */
export function statusOf(x) {
  if (x?.attention || x?.state === 'paused') return 'waiting';
  if (x?.state === 'running') return 'running';
  if (x?.state === 'done') return 'done';
  if (x?.state === 'failed') return 'failed';
  return 'stopped';
}

/** 用了多少毫秒：跑着的照 `now - since`，结束的照 `duration` @param {GNode} n @param {number} now */
export function elapsedOf(n, now) {
  if (n.status === 'running' || n.status === 'waiting') return n.since != null ? Math.max(0, now - n.since) : null;
  return n.duration;
}

/** 整棵摊平 @param {GNode[]} forest @returns {GNode[]} */
export const flatGraph = (forest) => forest.flatMap((x) => [x, ...flatGraph(x.kids)]);

/**
 * 头一行、底下一行的数：几个、几个在跑、几个等人、几层、总用量（没有一个读到用量的 `null`）
 * @param {GNode[]} forest
 */
export function graphTotals(forest) {
  const all = flatGraph(forest);
  const depth = (/** @type {GNode[]} */ xs) => (xs.length ? 1 + Math.max(...xs.map((x) => depth(x.kids))) : 0);
  const known = all.filter((x) => x.tokens != null);
  return {
    all: all.length,
    running: all.filter((x) => x.status === 'running').length,
    waiting: all.filter((x) => x.status === 'waiting').length,
    depth: depth(forest),
    tokens: known.length ? known.reduce((s, x) => s + /** @type {number} */ (x.tokens), 0) : null,
  };
}

/** 它下面一共派了几个（连下面的） @param {GNode} n */
export const descendants = (n) => flatGraph(n.kids).length;

/** 滚轮缩放的上下限（实际画出来的倍数） */
export const ZOOM = { min: 0.3, max: 2.5 };

/**
 * 照这一块的大小自动摆（2026-12-07 主人：子代理多了「特别宽，而不是利用可用区域」）：居中、缩放到整张放得下（四边留 `pad`），
 * 小的最多放大到 `max`（树状 1 倍、关系图的点小 1.5 倍，少的时候别放得过大），大的最小缩到 `min`（再放不下的拖着看、滚轮缩放）。
 * @param {{x0: number, y0: number, x1: number, y1: number}} box @param {number} w @param {number} h @param {'mini'|'tree'|'force'} mode
 * @returns {View}
 */
export function fitGraph(box, w, h, mode) {
  const f = FIT[mode];
  const bw = Math.max(1, box.x1 - box.x0);
  const bh = Math.max(1, box.y1 - box.y0);
  const s = Math.max(f.min, Math.min(f.max, (w - 2 * f.pad) / bw, (h - 2 * f.pad) / bh));
  return { s, x: w / 2 - (box.x0 + bw / 2) * s, y: h / 2 - (box.y0 + bh / 2) * s };
}

/** @typedef {{s: number, x: number, y: number}} View 镜头：缩放倍数、世界原点画在这一块的哪里 */

/** 三种画法自动摆的边距、上下限 */
export const FIT = {
  mini: { pad: 12, min: 0.2, max: 1 },
  tree: { pad: 28, min: ZOOM.min, max: 1 },
  force: { pad: 40, min: ZOOM.min, max: 1.5 },
};

/**
 * 在 `at`（这一块里的坐标）滚一下轮子：缩放乘 `factor`（夹在 `ZOOM` 里），指针底下那一点不动。
 * @param {View} view @param {{x: number, y: number}} at @param {number} factor @returns {View}
 */
export function zoomAt(view, at, factor) {
  const s = Math.min(ZOOM.max, Math.max(ZOOM.min, view.s * factor));
  const k = s / view.s;
  return { s, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k };
}

/**
 * 卡里那棵树多高：照宽缩到放得下以后实际多高（上下各留 12px），最矮 64、最高 `MINI_MAX`；子代理多、整棵缩得很扁时不空出一大片
 * @param {{x0: number, y0: number, x1: number, y1: number}} box @param {number} w 卡里这一块多宽
 */
export function miniHeight(box, w) {
  const bw = Math.max(1, box.x1 - box.x0);
  const s = Math.min(1, (w - 24) / bw);
  return Math.round(Math.min(MINI_MAX, Math.max(64, (box.y1 - box.y0) * s + 24)));
}

/** 卡里那棵树最高多高（px） */
export const MINI_MAX = 232;

/**
 * 这一回和上一回比：新派出去的（要从父那一点长出来）、刚交回报告的（在跑、等人的变成做完的，要送一个点回去）。
 * @param {Map<string, Status>} before @param {GNode[]} forest
 * @returns {{born: string[], reported: string[]}}
 */
export function graphChanges(before, forest) {
  const born = [];
  const reported = [];
  for (const n of flatGraph(forest)) {
    const was = before.get(n.key);
    if (was === undefined) born.push(n.key);
    else if ((was === 'running' || was === 'waiting') && n.status === 'done') reported.push(n.key);
  }
  return { born, reported };
}
