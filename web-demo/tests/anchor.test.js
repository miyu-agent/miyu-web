// @ts-check
//! 对话区跟着最新的时停在哪（蓝图 `web.md`「对话区」的滚动那一行）：内容变长往下走，变短不往回退、底下垫上。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorAt, atBottom, followAfter, clampedScroll, heldFloor, padFor, pinAt } from '../src/model/anchor.js';

test('内容变长：停到内容底边，不垫', () => {
  assert.deepEqual(anchorAt(200, 500, 900), { top: 400, pad: 0 });
});

test('内容变短（一段收起）：停在到过的最深处，差的垫在底下', () => {
  assert.deepEqual(anchorAt(400, 500, 820), { top: 400, pad: 80 });
});

test('垫的被新的字填上：垫的跟着少，填满了不垫', () => {
  assert.deepEqual(anchorAt(400, 500, 860), { top: 400, pad: 40 });
  assert.deepEqual(anchorAt(400, 500, 950), { top: 450, pad: 0 });
});

test('内容还没一屏高：停在顶上，不垫', () => {
  assert.deepEqual(anchorAt(0, 500, 300), { top: 0, pad: 0 });
});

test('收得少（最新的底边还在视口四成往下）：照旧停在到过的最深处', () => {
  assert.deepEqual(anchorAt(400, 500, 820, 200), { top: 400, pad: 80 });
});

test('收得多、最新的内容要整个退到视口上面去（长的时间线收起）：视口跟着往上走，最新的底边留在视口四成的地方（2026-10-01）', () => {
  assert.deepEqual(anchorAt(400, 500, 300, 200), { top: 100, pad: 300 });
  assert.deepEqual(anchorAt(3000, 500, 1200, 200), { top: 1000, pad: 300 });
});

test('清空过的：跟着往上走也不越过「上下文已清空」那一行', () => {
  assert.deepEqual(anchorAt(400, 500, 300, 200, 350), { top: 350, pad: 550 });
});

test('离底边够近才算在底下', () => {
  assert.equal(atBottom({ scrollHeight: 1000, scrollTop: 460, clientHeight: 500 }, 48), true);
  assert.equal(atBottom({ scrollHeight: 1000, scrollTop: 400, clientHeight: 500 }, 48), false);
});

test('滚了一下以后跟不跟：往上的不跟，没在跟着的要往下滚到底才接着跟（W-1076）', () => {
  // 往上滚：在跟着的也不跟了
  assert.equal(followAfter(true, -25, true), false);
  // 在跟着、还在底下：接着跟（浏览器多报一次、挪了不到一像素的也算）
  assert.equal(followAfter(true, 0, true), true);
  assert.equal(followAfter(true, 30, true), true);
  // 没在跟着：垫的收到视口底边以后停在哪都算在底下，Firefox 多报的那一下没往下，不算回到底
  assert.equal(followAfter(false, 0, true), false);
  assert.equal(followAfter(false, 1, true), false);
  // 真往下滚到了底才接着跟
  assert.equal(followAfter(false, 40, true), true);
  assert.equal(followAfter(false, 40, false), false);
});

test('她的一段正文长过视口：第一行顶到视口最上面（留一点边）就停住', () => {
  // 正文从 1000 起、留 16px：视口到 984 就停
  assert.deepEqual(pinAt(900, 1000, 16), { top: 900, pinned: false }, '还没顶到');
  assert.deepEqual(pinAt(1200, 1000, 16), { top: 984, pinned: true }, '顶到了：停在正文开头上面一点');
  assert.deepEqual(pinAt(1200, null, 16), { top: 1200, pinned: false }, '没有在写的正文');
});

test('内容变矮、浏览器把滚动位置夹回底上的那一下不算人往上滚；人往上滚的不会正好停在底上（2026-11-30 检查）', () => {
  // 内容从 3000 矮到 2600，视口 800：滚动位置从 2200 夹到 1800，正好在底上
  assert.equal(clampedScroll(-400, { scrollHeight: 2600, scrollTop: 1800, clientHeight: 800 }), true);
  // 人往上滚了 120：离底还有 120
  assert.equal(clampedScroll(-120, { scrollHeight: 3000, scrollTop: 2080, clientHeight: 800 }), false);
  // 夹回来落的位置带小数（实测离底 1.18px）照样算；离底 3px 的是人滚的（人慢慢往上滚的第一下）
  assert.equal(clampedScroll(-300, { scrollHeight: 2600, scrollTop: 1798.82, clientHeight: 800 }), true);
  assert.equal(clampedScroll(-3, { scrollHeight: 3000, scrollTop: 2197, clientHeight: 800 }), false);
  // 往下的、没挪的不算
  assert.equal(clampedScroll(40, { scrollHeight: 3000, scrollTop: 2200, clientHeight: 800 }), false);
  assert.equal(clampedScroll(0, { scrollHeight: 3000, scrollTop: 2200, clientHeight: 800 }), false);
});

test('从哪算起：真到的比到过的最深处浅 2px 以上的照真到的，浅不到 2px 的（浏览器取整夹浅的）照到过的最深处 (W-1300)', () => {
  assert.equal(heldFloor(900, 900), 900);
  assert.equal(heldFloor(900, 960), 900, '比到过的深（还没对）：照到过的');
  assert.equal(heldFloor(900, 899.05), 900, '夹浅了 0.95px：不算往回退');
  assert.equal(heldFloor(900, 860), 860, '缓着的时候内容变矮，真到的浅一截：停在真到的');
});

test('浏览器能滚到的总比算的浅 0.95px（Firefox，内容真高 1380.5、视口真高 600.45）：连着对 90 次，垫的空白不被一点点吃掉 (W-1300)', () => {
  const view = 600;
  const natural = 1381;
  let floor = 900;
  let at = floor;
  for (let i = 0; i < 90; i++) {
    const { top, pad } = anchorAt(heldFloor(floor, at), view, natural);
    // 浏览器：能滚到的最深处 = 真高加垫的减视口真高
    at = Math.min(top, natural - 0.5 + pad - (view + 0.45));
    floor = top;
  }
  assert.equal(floor, 900);
  assert.equal(padFor(floor, view, natural), 119);
});
