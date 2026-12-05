// @ts-check
//! 仪表盘的纯逻辑（软件包 `dashboard`，蓝图 `web.md`「仪表盘」第 4、5 条）：后台任务的树怎么挂、怎么摊成一行行（收起、兄弟太多收成
//! 「(N)」、做完的顶层收成「✓ (N)」）、哪些在等人；编辑、写入按文件归在一起；待办露哪几项；差异的一行行带新旧行号。不碰 DOM。

import { tasksFromStatus } from '../../src/lib/jobs.js';
import { inputOf } from '../../src/lib/context.js';

/**
 * 一个任务，连它下面挂着的。`owner` 是派它的会话（停它照它），`attention` 是它自己的会话在等人确认（`confirm`）、在问人（`ask`）。
 * @typedef {import('../../src/lib/jobs.js').Task & {key: string, owner: string, attention: 'confirm'|'ask'|null, tokens?: number|null, kids: Node[]}} Node
 */

/** 在跑的（停在半路等人说话的也算） @param {Node} x */
export const live = (x) => x.state === 'running' || x.state === 'paused' || !!x.attention;
/**
 * 一个任务连同它下面的都结束了（收进「已完成」照这个：子代理做完了、它起的后台命令还在跑的不算，2026-10-26 项目主人）
 * @param {{state: string, attention?: any, kids?: any[]}} x @returns {boolean}
 */
export const settled = (x) => !live(x) && (x.kids ?? []).every(settled);

/** 一个会话的会话状态里在等人的：确认在前 @param {any} status @returns {'confirm'|'ask'|null} */
export function attentionOf(status) {
  const waiting = Array.isArray(status?.waiting) ? status.waiting : [];
  if (waiting.some((/** @type {any} */ w) => w?.what === 'approve')) return 'confirm';
  if (waiting.some((/** @type {any} */ w) => w?.what === 'ask')) return 'ask';
  return null;
}

/**
 * 一棵树：照会话状态的任务表（`tasksFromStatus`），子代理照它自己的会话状态往下挂（读进来了的，同一个不走两遍）。
 * @param {string} owner @param {any} status @param {(session: string) => any} statusOf @param {Set<string>} [seen]
 * @returns {Node[]}
 */
export function taskTree(owner, status, statusOf, seen = new Set([owner])) {
  return tasksFromStatus(status?.jobs).map((x) => {
    const own = x.what === 'agent' && x.session && !seen.has(x.session) ? statusOf(x.session) : null;
    const kids = own ? taskTree(/** @type {string} */ (x.session), own, statusOf, new Set([...seen, /** @type {string} */ (x.session)])) : [];
    return { ...x, key: `${owner}:${x.job}`, owner, attention: x.state === 'running' || x.state === 'paused' ? attentionOf(own) : null, tokens: tokensOf(own), kids };
  });
}

/**
 * 子代理自己的会话用了多少 token（输入加输出，同框下面那一格：`usage_tree`，旧核心照 `usage`）；没读进来的、还没用过的 `null`
 * @param {any} status
 */
export function tokensOf(status) {
  const u = (status?.usage_tree ?? status?.usage)?.usage;
  if (!u) return null;
  const n = inputOf(u) + (u.output ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * 一个会话此刻在做哪一步（子代理图上写的，2026-12-05 主人：「还有当前的最近一步？」）：照会话状态的 `doing`——在想、在写回答，
 * 在调工具的照那一步条目的 `title`（核心给的显示名和对象，「执行命令 · 跑测试」）；没在做的、条目没读进来的 `null`。
 * @param {any} status @param {any[]|null|undefined} entries
 * @returns {{kind: 'thinking'|'writing'}|{kind: 'tool', text: string}|null}
 */
export function currentStep(status, entries) {
  const d = status?.doing;
  if (d?.what === 'thinking' || d?.what === 'writing') return { kind: d.what };
  if (d?.what !== 'tool') return null;
  const list = Array.isArray(entries) ? entries : [];
  let e = null;
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.id === d.entry) { e = list[i]; break; }
  const t = e?.title;
  const name = typeof t?.name === 'string' && t.name ? t.name : typeof e?.name === 'string' ? e.name : '';
  if (!name) return null;
  return { kind: 'tool', text: typeof t?.object === 'string' && t.object ? `${name} · ${t.object}` : name };
}

/** 整棵树摊平 @param {Node[]} tree @returns {Node[]} */
export const flat = (tree) => tree.flatMap((x) => [x, ...flat(x.kids)]);

/** 在跑的有几个、在等人的有几个（连子任务） @param {Node[]} tree */
export function counts(tree) {
  const all = flat(tree);
  return { running: all.filter((x) => x.state === 'running' || x.state === 'paused').length, waiting: all.filter((x) => x.attention).length };
}

/**
 * 右栏开关上的提醒点（第 3 条）：开着的不画；等人的橙色在先，来了新展示没看的 accent 圆点其次，有在跑的转圈最后。
 * @param {{running: number, waiting: number}} n @param {{open: boolean, fresh: boolean}} at
 * @returns {'waiting'|'new'|'running'|null}
 */
export function badgeOf(n, { open, fresh }) {
  if (open) return null;
  if (n.waiting > 0) return 'waiting';
  if (fresh) return 'new';
  return n.running > 0 ? 'running' : null;
}

/** 只留子代理（子代理卡的「全部停止」只停子代理，不停后台命令） @param {Node[]} tree @returns {Node[]} */
export const agentsOnly = (tree) => tree.filter((x) => x.what === 'agent').map((x) => ({ ...x, kids: agentsOnly(x.kids) }));

/** 全部停止停哪几个：停一个子代理连它派的一起停，它下面的不再单停 @param {Node[]} tree @returns {Node[]} */
export const stoppable = (tree) => tree.flatMap((x) => (x.state === 'running' || x.state === 'paused' ? [x] : stoppable(x.kids)));

/**
 * 一行：一个任务（`depth` 第几层，`guides` 上面每一层还没完的要不要穿一道竖线，`last` 是不是这一层最后一个），收起来的兄弟（`more`），
 * 展开了的兄弟最后那一行「收起」（`less`），做完的顶层（`done`，开着的时候它后面接着那几个）。
 * @typedef {{type: 'task', node: Node, depth: number, guides: boolean[], last: boolean, hasKids: boolean, open: boolean}
 *   | {type: 'more', parent: string, depth: number, guides: boolean[], count: number, running: boolean}
 *   | {type: 'less', parent: string, depth: number, guides: boolean[]}
 *   | {type: 'done', count: number, open: boolean}} Row
 */

/** 同一层兄弟多于这么多才收；收的时候露前几个 */
export const SIBLINGS_MAX = 3;
export const SIBLINGS_SHOWN = 2;

/**
 * 摊成一行行（第 4 条）：在跑的顶层照先后，做完的顶层收在最后一行「✓ 已完成（N）」（`doneOpen` 的接着列出来）；子任务挂在下面，人收起了的
 * （`collapsed`）不露；同一层兄弟多于 3 个、没被展开（`expanded`）的只露前 2 个，剩下的收成一行；展开了的最后一行「收起」（2026-10-24 项目主人：
 * 展开了收不回）。
 * @param {Node[]} tree @param {{collapsed?: Set<string>, expanded?: Set<string>, doneOpen?: boolean}} [opts]
 * @returns {Row[]}
 */
export function rowsOf(tree, { collapsed = new Set(), expanded = new Set(), doneOpen = false } = {}) {
  /** @type {Row[]} */
  const out = [];
  /** @param {Node[]} list @param {number} depth @param {boolean[]} guides @param {string} parent */
  const walk = (list, depth, guides, parent) => {
    const many = depth > 0 && list.length > SIBLINGS_MAX;
    const fold = many && !expanded.has(parent);
    const shown = fold ? list.slice(0, SIBLINGS_SHOWN) : list;
    shown.forEach((node, i) => {
      // 后面还有收起来的那一行、「收起」那一行的，不是这一层最后一个
      const last = !many && i === shown.length - 1;
      const hasKids = node.kids.length > 0;
      const open = hasKids && !collapsed.has(node.key);
      out.push({ type: 'task', node, depth, guides, last, hasKids, open });
      if (open) walk(node.kids, depth + 1, [...guides, !last], node.key);
    });
    if (fold) {
      const rest = list.slice(SIBLINGS_SHOWN);
      out.push({ type: 'more', parent, depth, guides, count: rest.length, running: rest.some((x) => !settled(x)) });
    } else if (many) out.push({ type: 'less', parent, depth, guides });
  };
  // 它和它下面的都结束了才收进「已完成」：做完的子代理还有在跑的孩子的照常列在上面
  const top = tree.filter((x) => !settled(x));
  const done = tree.filter(settled);
  walk(top, 0, [], '');
  if (done.length) {
    out.push({ type: 'done', count: done.length, open: doneOpen });
    if (doneOpen) walk(done, 0, [], '');
  }
  return out;
}

/**
 * 一个文件改了什么：路径、一共加减几行、照先后的几次调用（取差异用）、是不是新建的。
 * @typedef {{path: string, added: number, removed: number, calls: string[], created: boolean, trashed: boolean}} FileChange
 */

/**
 * 这个会话改过的文件（第 4 条「文件修改」）：视图条目里做成了的、带 `diff` 的工具那几步（编辑、写入），按路径归在一起，先改的在前。
 * 命令行改的没有这一格，不算。撤掉的那一轮（`hidden`）不算。
 * @param {any[]} entries @returns {FileChange[]}
 */
export function fileChanges(entries) {
  /** @type {Map<string, FileChange>} */
  const by = new Map();
  for (const e of entries ?? []) {
    if (e?.kind !== 'tool' || e.hidden || e.state !== 'ok') continue;
    // 删到回收站的（条目的 `files` 里 `action: trashed`，没有差异）：也算一样，记成删了（2026-12-06 主人：「删除文件不进文件编辑卡片」）
    const trashed = Array.isArray(e.files) ? e.files.filter((/** @type {any} */ f) => f?.action === 'trashed' && typeof f.path === 'string' && f.path) : [];
    for (const f of trashed) {
      const x = by.get(f.path) ?? { path: f.path, added: 0, removed: 0, calls: [], created: false, trashed: false };
      x.trashed = true;
      by.set(f.path, x);
    }
    if (!e.diff || typeof e.diff !== 'object') continue;
    const path = pathOf(e.args);
    if (!path) continue;
    const created = Array.isArray(e.files) && e.files.some((/** @type {any} */ f) => f?.action === 'created');
    const had = by.get(path);
    const x = had ?? { path, added: 0, removed: 0, calls: [], created, trashed: false };
    // 删了以后又写出来的：不再算删了
    if (x.trashed) {
      x.trashed = false;
      x.created = created;
    }
    x.added += Number(e.diff.added) || 0;
    x.removed += Number(e.diff.removed) || 0;
    if (typeof e.call === 'string') x.calls.push(e.call);
    by.set(path, x);
  }
  return [...by.values()];
}

/** 参数里改的是哪个文件 @param {any} args @returns {string|null} */
function pathOf(args) {
  let parsed = args;
  if (typeof args === 'string') {
    try {
      parsed = JSON.parse(args);
    } catch (err) {
      return null;
    }
  }
  const path = parsed?.file_path ?? parsed?.path;
  return typeof path === 'string' && path ? path : null;
}

/**
 * 文件名和暗字的目录：工作区里的写相对目录，家目录写 `~`。
 * @param {string} path @param {{workdir?: string|null, home?: string|null}} [where]
 */
export function splitPath(path, { workdir = null, home = null } = {}) {
  const at = path.lastIndexOf('/');
  const name = at < 0 ? path : path.slice(at + 1);
  let dir = at < 0 ? '' : path.slice(0, at);
  if (workdir && (dir === workdir || dir.startsWith(`${workdir}/`))) dir = dir.slice(workdir.length + 1);
  else if (home && (dir === home || dir.startsWith(`${home}/`))) dir = `~${dir.slice(home.length)}`;
  return { name, dir };
}

/**
 * 待办露哪几项（第 4 条）：没做完的照先后最多露 `max` 项（在做的、没做的），剩下的数（`more`，收成「还有 N 项」）；人展开了（`open`）的
 * 全露，`fold` 说要不要「收起」那一行；做完的数，人展开了（`doneOpen`）的列在 `finished`。
 * @param {{content: string, status: string}[]} todos @param {number} max @param {{open?: boolean, doneOpen?: boolean}} [opts]
 */
export function todoView(todos, max, { open = false, doneOpen = false } = {}) {
  const list = Array.isArray(todos) ? todos : [];
  const left = list.filter((x) => x?.status !== 'completed');
  const finished = list.filter((x) => x?.status === 'completed');
  const many = left.length > max;
  return {
    total: list.length, done: finished.length, shown: many && !open ? left.slice(0, max) : left, more: many && !open ? left.length - max : 0,
    fold: many && open, finished: doneOpen ? finished : [],
  };
}

/**
 * 统一格式的差异（核心 `view.detail` 的 `files[].diff`）摊成一行行：段头（`@@ -1,3 +1,4 @@ …`）、加、删、没动的，带新旧行号。
 * @param {string[]} lines
 * @returns {Array<{kind: 'hunk', text: string} | {kind: 'add'|'del'|'same', old: number|null, now: number|null, text: string}>}
 */
export function diffRows(lines) {
  /** @type {any[]} */
  const out = [];
  let old = 0;
  let now = 0;
  for (const line of lines ?? []) {
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (head) {
      old = Number(head[1]);
      now = Number(head[2]);
      out.push({ kind: 'hunk', text: line });
      continue;
    }
    const mark = line[0];
    const text = line.slice(1);
    if (mark === '+') out.push({ kind: 'add', old: null, now: now++, text });
    else if (mark === '-') out.push({ kind: 'del', old: old++, now: null, text });
    else if (mark === '\\') continue;
    else out.push({ kind: 'same', old: old++, now: now++, text });
  }
  return out;
}

/** 右栏卡片的出厂先后（同清单 `cards` 的出厂值）：设置里还是这一串的当人没排过 */
export const DEFAULT_CARDS = ['todo', 'tasks', 'agents', 'files', 'shown'];

/**
 * 右栏的卡片照什么先后排（蓝图「仪表盘」第 4 条）：设置 `cards` 里写了的照它的先后在前，没写的照各自的 `order`（一样的照 `id`）接在后面；
 * `cards_off` 里的不出。同一个 `id` 挂了几次的，挂载位已经只留后来的那一个。
 * @template {{id: string, order?: number}} T
 * @param {T[]} entries @param {{order?: string[], off?: string[]}} [opts]
 * @returns {T[]}
 */
export function arrange(entries, { order = [], off = [] } = {}) {
  // 还是出厂那一串（人没排过）：全照各自的 `order`，别的包挂的卡能排到出厂的前面（2026-12-05 主人：「可以排到出场卡前面」；
  // 自带的五张是 20～50，照 order 排和出厂那一串一样）
  const factory = order.length === DEFAULT_CARDS.length && order.every((id, i) => id === DEFAULT_CARDS[i]);
  const at = new Map(factory ? [] : order.map((id, i) => [id, i]));
  const hidden = new Set(off);
  return entries
    .filter((e) => !hidden.has(e.id))
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const x = at.get(a.e.id);
      const y = at.get(b.e.id);
      if (x != null && y != null) return x - y;
      if (x != null) return -1;
      if (y != null) return 1;
      return (a.e.order ?? 0) - (b.e.order ?? 0) || String(a.e.id).localeCompare(String(b.e.id)) || a.i - b.i;
    })
    .map(({ e }) => e);
}

/**
 * 「全部会话」「项目」那一页开、关时右栏怎么办（2026-11-30 主人：从运行中的会话点「全部会话」，切过去还有右侧边栏）：开的时候记下原来开着的
 * 样子（右栏的 `mode`；只开着它点进去的工作区的当窄栏），右栏让出来；关的时候照记下的开回去，窗口窄了放不下一栏的盖在上面。
 * @param {boolean} on 那一页开着
 * @param {{mode: string|null, workOpen: boolean, fits: boolean}} now 右栏现在的样子、窗口放不放得下一栏
 * @param {string|null} kept 开那一页时记下的
 * @returns {{kept: string|null, open: string|null}} 要记下的、要开成的（`null` 是不开）
 */
export function pageYield(on, now, kept) {
  if (on) return { kept: now.mode ?? (now.workOpen ? 'narrow' : null), open: null };
  if (!kept) return { kept: null, open: null };
  return { kept: null, open: kept === 'overlay' || !now.fits ? 'overlay' : kept };
}
