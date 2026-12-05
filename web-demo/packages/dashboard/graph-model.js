// @ts-check
//! 子代理图的数（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：从后台任务那棵树里挑出子代理、排位置、连线。纯函数，画在 `graph.js`。

/** 根（这个会话自己）的编号 */
export const ROOT = '';

/** 卡里一层多高、一个点占多宽；放大看树状一层多宽、一行多高、名牌多宽；放射一层的半径（px，同 `style.css`） */
export const MINI = { row: 44, col: 36 };
/** 树状从上往下（2026-12-05 主人：「改成竖着的吧」）：`col` 一格多宽（兄弟之间），`row` 一层多高，名牌照正中摆 */
export const TREE = { col: 172, row: 112, chip: 152, rootChip: 168, half: 31 };
export const RADIAL = { ring: 128, arc: 110, grow: 1.5 };

/**
 * 图上的一个子代理：`status` 是画成什么样（等人的、停在半路的都算 `waiting`），`elapsed` 是用了多少毫秒（跑着的照 `now` 算），
 * `tokens` 是它自己的会话的用量（没读进来的 `null`）
 * @typedef {{key: string, job: string, title: string, session: string|null, status: Status, state: string, attention: string|null, fork: boolean,
 *   since: number|null, duration: number|null, tokens: number|null, step: Step|null, kids: GNode[]}} GNode
 * @typedef {{kind: 'thinking'|'writing'}|{kind: 'tool', text: string}} Step 此刻在做的那一步（`model.js` 的 `currentStep`）
 * @typedef {'running'|'waiting'|'done'|'failed'|'stopped'} Status
 */

/**
 * 只留子代理（后台命令不画；子代理下面的后台命令也不画，它派的子代理照样往下挂）。
 * @param {any[]} tree 后台任务那棵树（`taskTree`）
 * @param {(session: string) => Step|null} [stepOf] 一个子代理的会话此刻在做哪一步（在跑、等人的才问）
 * @returns {GNode[]}
 */
export function agentForest(tree, stepOf) {
  return (tree ?? []).filter((x) => x?.what === 'agent').map((x) => ({
    key: String(x.key), job: String(x.job ?? ''), title: String(x.title || x.job || ''), session: x.session ?? null,
    status: statusOf(x), state: String(x.state ?? ''), attention: x.attention ?? null, fork: x.fork === true,
    since: typeof x.since === 'number' ? x.since : null, duration: typeof x.duration === 'number' ? x.duration : null,
    tokens: typeof x.tokens === 'number' ? x.tokens : null,
    step: stepOf && x.session && (x.state === 'running' || x.state === 'paused') ? stepOf(x.session) : null,
    kids: agentForest(x.kids, stepOf),
  }));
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

/**
 * 排位置：叶子一个一格，有孩子的在第一个、最后一个孩子中间。`mode` 是卡里（`mini`，从上往下）、放大看树状（`tree`，也从上往下，`x`、`y` 是
 * 名牌正中）、放射（`radial`，根在正中，一层一圈，照它下面有几格占一段角度）。父的排在子的前面（画线时父的已经在了）。
 * `box` 是画出来占的地方（连名牌、名字）。
 * @param {GNode[]} forest @param {'mini'|'tree'|'radial'} mode
 * @returns {{pos: Map<string, {x: number, y: number, d: number, parent: string|null}>, box: {x0: number, y0: number, x1: number, y1: number}, depth: number, leaves: number}}
 */
export function layoutGraph(forest, mode) {
  /** @type {Map<string, {x: number, y: number, d: number, slot: number, parent: string|null}>} */
  const pos = new Map();
  let leaves = 0;
  let depth = 0;
  /** @param {string} key @param {GNode[]} kids @param {number} d @param {string|null} parent */
  const visit = (key, kids, d, parent) => {
    depth = Math.max(depth, d);
    const p = { x: 0, y: 0, d, slot: 0, parent };
    pos.set(key, p);
    if (!kids.length) p.slot = leaves++;
    else {
      const slots = kids.map((k) => visit(k.key, k.kids, d + 1, key));
      p.slot = (slots[0] + slots[slots.length - 1]) / 2;
    }
    return p.slot;
  };
  visit(ROOT, forest, 0, null);
  const angles = mode === 'radial' ? radialAngles(forest) : null;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => {
    box.x0 = Math.min(box.x0, x0); box.y0 = Math.min(box.y0, y0); box.x1 = Math.max(box.x1, x1); box.y1 = Math.max(box.y1, y1);
  };
  for (const [key, p] of pos) {
    if (mode === 'mini') {
      p.x = p.slot * MINI.col; p.y = p.d * MINI.row;
      grow(p.x - 12, p.y - 12, p.x + 12, p.y + 12);
    } else if (mode === 'tree') {
      p.x = p.slot * TREE.col; p.y = p.d * TREE.row;
      const half = chipWidth(key) / 2;
      grow(p.x - half, p.y - TREE.half - 2, p.x + half, p.y + TREE.half + 2);
    } else {
      const a = angles?.get(key) ?? 0;
      const r = p.d * RADIAL.ring;
      p.x = r * Math.cos(a); p.y = r * Math.sin(a);
      grow(p.x - 72, p.y - 14, p.x + 72, p.y + 62);
    }
  }
  // 放射：最外那一圈虚线也算进去（撑满这一页时不被边截掉）
  if (mode === 'radial' && depth) grow(-depth * RADIAL.ring, -depth * RADIAL.ring, depth * RADIAL.ring, depth * RADIAL.ring);
  const out = new Map();
  for (const [key, p] of pos) out.set(key, { x: p.x, y: p.y, d: p.d, parent: p.parent });
  return { pos: out, box, depth, leaves };
}

/**
 * 放射的角度（2026-12-05 主人：「这个放射状做的不是很好」——原来照叶子平分整圈，4 个叶子各占 90°，孙代理被拉到圆的两头、线绕大弯）：
 * 第一层平分整圈（从正上方起），再往下的围着父的方向扇开，相邻两个隔 `RADIAL.arc` 那么长的弧（也不超出父分到的那一段）。
 * @param {GNode[]} forest @returns {Map<string, number>}
 */
export function radialAngles(forest) {
  const out = new Map();
  /** @param {GNode} node @param {number} a @param {number} span @param {number} d */
  const place = (node, a, span, d) => {
    out.set(node.key, a);
    const k = node.kids.length;
    if (!k) return;
    const step = Math.min(span / k, RADIAL.arc / ((d + 1) * RADIAL.ring));
    node.kids.forEach((c, j) => place(c, a + (j - (k - 1) / 2) * step, step, d + 1));
  };
  const n = Math.max(1, forest.length);
  forest.forEach((c, i) => place(c, -Math.PI / 2 + (i * 2 * Math.PI) / n, (2 * Math.PI) / n, 1));
  return out;
}

/** 树状里名牌多宽（根宽一点） @param {string} key */
export const chipWidth = (key) => (key === ROOT ? TREE.rootChip : TREE.chip);

/**
 * 一条线（从派它的那一个到它）：卡里上下的圆滑曲线（从点的下沿到点的上沿），树状从名牌底边到下一层名牌顶边，放射照极坐标弯过去。
 * @param {'mini'|'tree'|'radial'} mode @param {{x: number, y: number}} p 父 @param {{x: number, y: number}} c 子 @param {string} parentKey
 */
export function edgePath(mode, p, c, parentKey) {
  const f = (/** @type {number} */ n) => Math.round(n * 10) / 10;
  if (mode === 'tree') {
    const ay = p.y + TREE.half;
    const by = c.y - TREE.half;
    const m = (by - ay) / 2;
    return `M${f(p.x)} ${f(ay)} C${f(p.x)} ${f(ay + m)}, ${f(c.x)} ${f(by - m)}, ${f(c.x)} ${f(by)}`;
  }
  if (mode === 'mini') {
    const ay = p.y + 7;
    const by = c.y - 7;
    const m = (by - ay) / 2;
    return `M${f(p.x)} ${f(ay)} C${f(p.x)} ${f(ay + m)}, ${f(c.x)} ${f(by - m)}, ${f(c.x)} ${f(by)}`;
  }
  const r0 = Math.hypot(p.x, p.y);
  const r1 = Math.hypot(c.x, c.y);
  const a1 = Math.atan2(c.y, c.x);
  const a0 = r0 < 1 ? a1 : Math.atan2(p.y, p.x);
  const rm = (r0 + r1) / 2;
  return `M${f(p.x)} ${f(p.y)} C${f(rm * Math.cos(a0))} ${f(rm * Math.sin(a0))}, ${f(rm * Math.cos(a1))} ${f(rm * Math.sin(a1))}, ${f(c.x)} ${f(c.y)}`;
}

/** 放大看里滚轮缩放的上下限（实际画出来的倍数） */
export const ZOOM = { min: 0.3, max: 2.5 };

/**
 * 照这一块的大小摆：居中，卡里缩到放得下，放大看最多缩到九成（再放不下的拖着看、滚轮缩小）。`zoom` 是放大看里滚轮缩放过的倍数（乘在上面）。
 * @param {{x0: number, y0: number, x1: number, y1: number}} box @param {number} w @param {number} h @param {'mini'|'tree'|'radial'} mode
 * @param {{x: number, y: number}} [pan] 放大看里拖过多少 @param {number} [zoom]
 */
export function fitGraph(box, w, h, mode, pan = { x: 0, y: 0 }, zoom = 1) {
  const pad = mode === 'mini' ? 12 : 28;
  const bw = Math.max(1, box.x1 - box.x0);
  const bh = Math.max(1, box.y1 - box.y0);
  const fit = Math.min(1, (w - 2 * pad) / bw, (h - 2 * pad) / bh);
  // 放射的点和字都小：小树放大到撑满这一页（最多 1.5 倍），不缩在正中一小块
  const fill = mode === 'radial' ? Math.min(RADIAL.grow, (w - 2 * pad) / bw, (h - 2 * pad) / bh) : fit;
  const s = (mode === 'mini' ? Math.max(0.2, fit) : Math.max(0.9, fill)) * zoom;
  return { s, x: w / 2 - (box.x0 + bw / 2) * s + pan.x, y: h / 2 - (box.y0 + bh / 2) * s + pan.y };
}

/**
 * 放大看里在 `at`（这一块里的坐标）滚一下轮子：缩放乘 `factor`（实际倍数夹在 `ZOOM` 里），指针底下那一点不动——交回新的缩放和拖过多少。
 * @param {{x0: number, y0: number, x1: number, y1: number}} box @param {number} w @param {number} h @param {'tree'|'radial'} mode
 * @param {{zoom: number, pan: {x: number, y: number}}} view @param {{x: number, y: number}} at @param {number} factor
 */
export function zoomAt(box, w, h, mode, view, at, factor) {
  const base = fitGraph(box, w, h, mode).s;
  const zoom = Math.min(ZOOM.max / base, Math.max(ZOOM.min / base, view.zoom * factor));
  const before = fitGraph(box, w, h, mode, view.pan, view.zoom);
  const after = fitGraph(box, w, h, mode, view.pan, zoom);
  const k = after.s / before.s;
  // 指针底下那一点：缩放前在 at，缩放后照新的倍数会挪到别处，差多少补进拖过的
  const x = at.x - (at.x - before.x) * k;
  const y = at.y - (at.y - before.y) * k;
  return { zoom, pan: { x: view.pan.x + x - after.x, y: view.pan.y + y - after.y } };
}

/**
 * 卡里那棵树多高：照宽缩到放得下以后实际多高（上下各留 12px），最矮 64、最高 232；子代理多、整棵缩得很扁时不空出一大片
 * @param {{x0: number, y0: number, x1: number, y1: number}} box @param {number} w 卡里这一块多宽
 */
export function miniHeight(box, w) {
  const bw = Math.max(1, box.x1 - box.x0);
  const s = Math.min(1, (w - 24) / bw);
  return Math.round(Math.min(232, Math.max(64, (box.y1 - box.y0) * s + 24)));
}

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
