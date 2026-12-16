// @ts-check
//! 对话区滚到哪（`ui/follow.js`，蓝图 `web.md`「对话区」的「滚动」）：拿一个假的滚动层照浏览器的样子夹滚动位置、一帧一帧走，
//! 量跟着最新的时视口停在哪、底下垫多高。`anchor.test.js` 测算数的纯函数，这里测它们和滚动层接在一起以后的样子。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';

loadRes();

/** 假的时钟、动画帧、定时器：`run(ms)` 一帧 16ms 往前走，到点的定时器、排着的帧照先后叫 */
let clock = 10_000;
/** @type {Array<(now: number) => void>} */
let frames = [];
/** @type {Array<{at: number, fn: () => void, id: number}>} */
let timers = [];
let ids = 0;
/** @type {Array<{fn: () => void}>} */
const observers = [];
performance.now = () => clock;
Object.assign(globalThis, {
  requestAnimationFrame: (/** @type {(now: number) => void} */ fn) => { frames.push(fn); return frames.length; },
  window: { setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) => { timers.push({ at: clock + ms, fn, id: ++ids }); return ids; } },
  document: { addEventListener() {}, visibilityState: 'visible' },
  ResizeObserver: class { constructor(/** @type {any} */ fn) { const self = { fn: () => fn([]) }; observers.push(self); } observe() {} },
  matchMedia: () => ({ matches: false }),
  getComputedStyle: () => ({ getPropertyValue: () => 'cubic-bezier(0.2, 0, 0, 1)' }),
});

const { Follow } = await import('../src/ui/follow.js');

/**
 * 假的对话区：内容是几块的高加起来（`parts`），视口 `view` 高。`lack` 是浏览器真能滚到的最深处比照 `offsetHeight`、`clientHeight`
 * 算的浅多少（Firefox：内容、视口的真高带小数，这两个数取了整，2026-12-01 量出来差 0.5～0.95px）。
 * @param {Record<string, number>} parts @param {number} view @param {number} [lack]
 */
function stage(parts, view, lack = 0) {
  const spacer = { style: { height: '0px' }, get offsetHeight() { return parseFloat(this.style.height) || 0; } };
  const list = { get offsetHeight() { return Object.values(parts).reduce((a, b) => a + b, 0); } };
  let top = 0;
  const el = {
    clientHeight: view,
    get scrollHeight() { return list.offsetHeight + spacer.offsetHeight; },
    // 滚动范围变小了，滚动位置跟着夹回来（浏览器在排版时夹）
    get scrollTop() { top = Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight - lack)); return top; },
    set scrollTop(v) { top = v; },
    addEventListener() {},
    getBoundingClientRect: () => ({ top: 0 }),
  };
  const follow = new Follow(/** @type {any} */ (el), /** @type {any} */ (list), /** @type {any} */ (spacer));
  follow.idle = false;
  const ro = observers.at(-1);
  // 同 ResizeObserver：内容的高变了才报
  let seen = list.offsetHeight;
  const resized = () => {
    if (list.offsetHeight === seen) return;
    seen = list.offsetHeight;
    ro?.fn();
  };
  /** 内容里 `name` 那一块顶上的一行（点开、收起时钉住的那一行）：在屏幕上的位置照滚动位置算 @param {string} name */
  const row = (name) => {
    const names = Object.keys(parts);
    const at = () => names.slice(0, names.indexOf(name)).reduce((a, k) => a + parts[k], 0);
    return { getBoundingClientRect: () => ({ top: at() - el.scrollTop }), closest: () => ({}) };
  };
  return { el, list, spacer, follow, parts, resized, row };
}

/** 往前走 `ms`：一帧 16ms，先叫到点的定时器，再叫这一帧排着的；`each` 每帧先叫（改高度、报尺寸变了） @param {number} ms @param {() => void} [each] */
function run(ms, each) {
  const end = clock + ms;
  while (clock < end) {
    clock += 16;
    each?.();
    const due = timers.filter((t) => t.at <= clock);
    timers = timers.filter((t) => t.at > clock);
    for (const t of due) t.fn();
    const now = frames;
    frames = [];
    for (const fn of now) fn(clock);
  }
}

test('浏览器能滚到的比算的浅一点（Firefox）：流着参数、一直在对，垫的空白不一点点被吃掉 (W-1300)', () => {
  // 跟着最新的到了底，一段收起、内容矮 119px：底下垫上 119px
  const s = stage({ body: 1500 }, 600, 0.95);
  s.follow.anchor();
  run(1000);
  s.parts.body = 1381;
  s.resized();
  run(500);
  const floor = s.follow.floor;
  const pad = s.spacer.offsetHeight;
  assert.ok(pad > 110, `垫上了：${pad}`);
  // 准备中的那一步参数在流：每来一段画一次、对一次（实测一秒三十来次），三秒
  for (let i = 0; i < 90; i++) {
    s.follow.anchor();
    run(32);
  }
  assert.ok(s.follow.floor >= floor - 2, `到过的最深处退了 ${(floor - s.follow.floor).toFixed(1)}px`);
  assert.ok(s.spacer.offsetHeight >= pad - 2, `垫的空白从 ${pad} 少到 ${s.spacer.offsetHeight}`);
});

test('一轮结束、一段收起的时候上面的内容长高了（右栏打开、正文那一列变窄重排）：收完以后照旧到底，不停在半截 (W-1300)', () => {
  // 跟着最新的到了底：上面的正文、开着的一段（450px）、展示的卡片和这一轮末尾那一行
  const s = stage({ above: 1500, wrap: 450, tail: 140 }, 600);
  s.follow.anchor();
  run(1000);
  assert.equal(s.el.scrollTop, 1490);
  // 一轮结束：这一段收起（`timeline.js` 先发 `tl-fold`，`.tl-wrap` 的高在 `fold_ms` 里收到 0），运行状态行跟着收、垫的照规矩慢慢收
  const wrap = { isConnected: true, get offsetHeight() { return s.parts.wrap; } };
  const ms = 380;
  const start = clock;
  s.follow.folding(/** @type {any} */ (wrap));
  s.follow.idle = true;
  s.follow.release();
  // 收到 150ms 的时候上面的正文长高 600px（比收起垫出来的空白多）
  run(1500, () => {
    const k = Math.min(1, (clock - start) / ms);
    s.parts.wrap = Math.round(450 * (1 - k));
    if (clock - start >= 150) s.parts.above = 2100;
    s.resized();
  });
  const gap = s.list.offsetHeight - (s.el.scrollTop + s.el.clientHeight);
  assert.ok(gap <= 1, `收完以后最新的内容还有 ${gap}px 在视口底下`);
  assert.equal(s.follow.follow, true);
});

test('一段收起、上面不长：视口照收起刚开始算好的终点缓过去，收完那一下不跳，之后垫的照常慢慢收到底 (W-1300)', () => {
  const s = stage({ above: 1500, wrap: 450, tail: 140 }, 600);
  s.follow.anchor();
  run(1000);
  const wrap = { isConnected: true, get offsetHeight() { return s.parts.wrap; } };
  const start = clock;
  s.follow.folding(/** @type {any} */ (wrap));
  s.follow.idle = true;
  s.follow.release();
  /** @type {number[]} */
  const tops = [];
  run(1500, () => {
    s.parts.wrap = Math.round(450 * (1 - Math.min(1, (clock - start) / 380)));
    s.resized();
    if (clock - start <= 400) tops.push(s.el.scrollTop);
  });
  // 收完以后正文剩 1640px：最新的底边留在视口四成（240px）的地方，视口停在 1400，一路只往上走、最后一帧不跳
  assert.ok(Math.abs(/** @type {number} */ (tops.at(-1)) - 1400) <= 1, `收完停在 ${tops.at(-1)}`);
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] <= tops[i - 1] + 0.5, `第 ${i} 帧往回跳：${tops[i - 1]} → ${tops[i]}`);
  // 一轮结束了：垫的慢慢收掉，到底
  assert.equal(s.el.scrollTop, 1040);
});

/** 点了一步收起：那一步的内容（`name`）在 `step_ms` 里收到 0，每帧报一次尺寸变了 @param {ReturnType<typeof stage>} s @param {string} name */
function collapse(s, name) {
  const from = s.parts[name];
  const start = clock;
  const ms = 180;
  return () => {
    s.parts[name] = Math.round(from * (1 - Math.min(1, (clock - start) / ms)));
    s.resized();
  };
}

test('滚到一段长思考的末尾点正文收起（它是最后一段，好几屏长）：那一行落到视口上沿看得见，钉完以后不留一屏空白（2026-12-16 lite2 报）', () => {
  const s = stage({ above: 2000, head: 30, body: 3000 }, 800);
  s.follow.anchor();
  run(1000);
  assert.equal(s.el.scrollTop, 4230);
  s.follow.idle = true;
  const head = s.row('head');
  s.follow.toggled(/** @type {any} */ (head));
  const shrink = collapse(s, 'body');
  /** @type {number[]} */
  const seen = [];
  run(200, () => { shrink(); seen.push(head.getBoundingClientRect().top); });
  assert.ok(seen.every((y) => y >= 0 && y < 800), `收的时候被点的那一行在视口里：${seen.slice(0, 3)}…`);
  run(1500);
  const gap = s.el.scrollTop + s.el.clientHeight - s.list.offsetHeight;
  assert.ok(gap <= 1, `钉完以后底下还垫着 ${gap}px 空白`);
  assert.equal(s.follow.follow, true);
});

test('收起的那一段后面还有几轮：那一行落到视口上沿，收完视口不在空白里（2026-12-16 lite2 报）', () => {
  const s = stage({ above: 1000, head: 30, body: 1000, after: 400 }, 762);
  s.follow.anchor();
  run(1000);
  // 人往上滚到那段思考的末尾
  s.el.scrollTop = 1430;
  s.follow.leave();
  s.follow.idle = true;
  const head = s.row('head');
  s.follow.toggled(/** @type {any} */ (head));
  const shrink = collapse(s, 'body');
  run(200, shrink);
  const y = head.getBoundingClientRect().top;
  assert.ok(y >= 0 && y < 762, `被点的那一行在视口里：${y}`);
  run(1500);
  const gap = s.el.scrollTop + s.el.clientHeight - s.list.offsetHeight;
  assert.ok(gap <= 1, `钉完以后底下还垫着 ${gap}px 空白`);
});
