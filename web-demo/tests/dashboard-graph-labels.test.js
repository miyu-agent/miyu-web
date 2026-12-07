// @ts-check
//! 关系图上的名字摆在哪（软件包 `dashboard` 的 `graph-labels.js`，蓝图 `web.md`「仪表盘」第 4 条「子代理」）：2026-12-07 网页验收查出长名字被
//! 面板右边切掉、名字第一个字被别的圆点盖住、已完成的绿点名字时有时无。守住：正下方居中先放，叠了换上面、右边、左边；靠边往里挪；不压别的
//! 圆点；同样的输入摆出来一样。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeLabels, LABEL } from '../packages/dashboard/graph-labels.js';

/** 一个名字：点在 (x, y)、半径 6，名字 80×17 @param {string} key @param {number} x @param {number} y @param {any} [more] */
const want = (key, x, y, more = {}) => ({ key, x, y, r: 6, w: 80, h: 17, ...more });
const BOX = { w: 600, h: 400 };
/** 放下的名字在这一块里占哪 @param {Map<string, {x: number, y: number}>} got @param {any} a */
const labelRect = (got, a) => { const p = /** @type {{x: number, y: number}} */ (got.get(a.key)); return { x0: a.x + p.x, y0: a.y + p.y, x1: a.x + p.x + a.w, y1: a.y + p.y + a.h }; };

test('关系图的名字：先放正下方居中；照先后一个个放，叠在已经放下的名字上的换到上面、右边、左边；四处都放不下的不露', () => {
  const a = want('a', 100, 100);
  const got = placeLabels([a], [a], BOX);
  assert.deepEqual(got.get('a'), { x: -40, y: 6 + LABEL.gap }, '正下方、居中');
  // b 的名字放正下方会和 a 的名字叠着：换到它正上方
  const b = want('b', 150, 88);
  const two = placeLabels([a, b], [a, b], BOX);
  assert.deepEqual(two.get('b'), { x: -40, y: -6 - LABEL.gap - 17 });
  // 先放的占住：同样两个换个先后，b 在正下方
  const swapped = placeLabels([b, a], [a, b], BOX);
  assert.deepEqual(swapped.get('b'), { x: -40, y: 6 + LABEL.gap });
  assert.deepEqual(swapped.get('a'), { x: -40, y: -6 - LABEL.gap - 17 });
  // 四周都被占了的不露
  const crowd = [want('c', 300, 200), want('n', 300, 177), want('s', 300, 223), want('e', 386, 200), want('w', 214, 200), want('x', 300, 200)];
  const placed = placeLabels(crowd, crowd.slice(0, 5), BOX);
  assert.ok(!placed.has('x'), '和 c 同一处、四面都占了');
});

test('关系图的名字靠边往里挪，不出这一块（2026-12-07 网页验收：长名字被面板右边切掉「Review the websocket reconne」）', () => {
  const long = want('long', 590, 200, { w: 230 });
  const r = labelRect(placeLabels([long], [long], BOX), long);
  assert.ok(r.x1 <= BOX.w - LABEL.edge && r.x0 >= LABEL.edge, JSON.stringify(r));
  assert.ok(r.y0 > 200, '还在点的下面');
  const left = want('left', 3, 200);
  assert.ok(labelRect(placeLabels([left], [left], BOX), left).x0 >= LABEL.edge);
  // 贴着底边：下面放不下就往上挪，挪了会压到自己的点上的换到点的上面
  const low = want('low', 300, 395);
  const lr = labelRect(placeLabels([low], [low], BOX), low);
  assert.ok(lr.y1 <= BOX.h - LABEL.edge && lr.y1 <= 395 - 6, JSON.stringify(lr));
  // 点在这一块外面（拖走了）的不露，不硬挪进来
  assert.equal(placeLabels([want('out', 700, 200)], [], BOX).size, 0);
});

test('关系图的名字不压在别的圆点上（2026-12-07 网页验收：「看一遍日志里的报错」第一个字被一个绿点盖住）：换到另一边', () => {
  const a = want('a', 100, 100);
  // 一个圆点正好在 a 的名字左头上
  const dot = { x: 70, y: 115, r: 6 };
  const got = placeLabels([a], [a, dot], BOX);
  const r = labelRect(got, a);
  const nx = Math.max(r.x0, Math.min(dot.x, r.x1));
  const ny = Math.max(r.y0, Math.min(dot.y, r.y1));
  assert.ok((nx - dot.x) ** 2 + (ny - dot.y) ** 2 >= (dot.r + LABEL.pad) ** 2, JSON.stringify(r));
  assert.ok(r.y1 <= 100, '换到了上面');
  // 指针停着的（`must`）四处都放不下也露，照正下方
  const all = [{ x: 100, y: 120, r: 30 }, { x: 100, y: 80, r: 30 }, { x: 150, y: 100, r: 30 }, { x: 50, y: 100, r: 30 }];
  assert.ok(!placeLabels([a], all, BOX).has('a'));
  assert.deepEqual(placeLabels([{ ...a, must: true }], all, BOX).get('a'), { x: -40, y: 6 + LABEL.gap });
});

test('同样的输入摆出来一样（同样的状态同样显示）', () => {
  const list = Array.from({ length: 20 }, (_, i) => want(`k${i}`, 300 + 150 * Math.cos(i), 200 + 150 * Math.sin(i), { w: 40 + (i % 5) * 20 }));
  const one = [...placeLabels(list, list, BOX)];
  const two = [...placeLabels(list, list, BOX)];
  assert.deepEqual(one, two);
  assert.ok(one.length >= 15, `二十个散开的大多放得下：${one.length}`);
});
