// @ts-check
//! 时间线的一段里转圈的那一步（`tui.md`「时间线」第 19 条）：段和步照核心的条目拼（`model/entries.js`）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRes } from './support.js';
import { itemsOf } from '../src/model/entries.js';
import { active, segmentExpanded, headStep } from '../src/model/timeline.js';

loadRes();

const AT = '2026-10-10T04:02:00.000Z';
const segment = (steps) => {
  const entries = [
    { id: 'm1', kind: 'user', text: '跑一下', turn: 1, at: AT },
    { id: 'g2', kind: 'group', turn: 1, open: true, steps: steps.map((s) => s.id), at: AT },
    ...steps.map((s) => ({ group: 'g2', turn: 1, at: AT, ...s })),
  ];
  return itemsOf(entries, { state: 'running', since: AT }).items.find((it) => it.type === 'steps');
};

test('在跑的：参数写完了等结果的，转最前面那个没结果的，后面的排队', () => {
  const seg = segment([
    { id: 'b1', kind: 'thought', text: '想一想', took_ms: 300 },
    { id: 'b2', kind: 'tool', name: 'shell', state: 'running', args: '{"command":"ls"}' },
    { id: 'b3', kind: 'tool', name: 'shell', state: 'running', args: '{"command":"pwd"}' },
  ]);
  assert.equal(seg.finished, false);
  assert.deepEqual(seg.steps.map((s) => s.state), ['done', 'running', 'running']);
  assert.equal(active(seg), 1);
});

test('她还在写的（在想、在写参数）转最后那一步；都有结果了不转', () => {
  const writing = segment([
    { id: 'b1', kind: 'thought', text: '想一想', took_ms: 300 },
    { id: 'b2', kind: 'tool', name: 'shell', state: 'preparing', args: '{"command":"l' },
  ]);
  assert.equal(active(writing), 1);
  const thinking = segment([{ id: 'b1', kind: 'thought', text: '想', open: true }]);
  assert.equal(active(thinking), 0);
  const done = segment([{ id: 'b1', kind: 'tool', name: 'shell', state: 'ok', args: '{}', took_ms: 10 }]);
  assert.equal(active(done), null);
});

test('用时、计数那两格不用布局隔离（2026-12-06 主人：「准备写入 · 10.6 s」文字上下错位）：加了 layout 的盒子没有文字基线，和名字按基线对齐时错开', () => {
  const css = readFileSync(new URL('../styles/timeline.css', import.meta.url), 'utf8');
  const rule = css.match(/\.tl-time, \.tl-count \{[^}]*\}/)?.[0] ?? '';
  assert.ok(rule, '找得到那一条');
  assert.match(rule, /contain: paint style;/);
  assert.doesNotMatch(rule, /contain:[^;]*layout/);
});

test('一段展不展开：人点过收起那一行的照人；段里点开过一步的不再自动收起（2026-12-11 主人：看着看着时间线突然收起）；都没点过的进行中展开、做完收起', () => {
  assert.equal(segmentExpanded({ open: null, touched: false, finished: false, fold: true }), true, '进行中展开');
  assert.equal(segmentExpanded({ open: null, touched: false, finished: true, fold: true }), false, '做完收起');
  assert.equal(segmentExpanded({ open: null, touched: true, finished: true, fold: true }), true, '点开过段里一步的：做完也不收');
  assert.equal(segmentExpanded({ open: false, touched: true, finished: true, fold: true }), false, '人点了收起那一行：照人');
  assert.equal(segmentExpanded({ open: null, touched: false, finished: true, fold: false }), true, '设置不收起的照旧');
});

test('一行的写法（`timeline.json` 的 `line`，照 LiteMiyu 安卓 12-05）：没碰过的进行中也收着；人点过、碰过一步的照人', () => {
  const o = { open: null, touched: false, fold: true, line: true };
  assert.equal(segmentExpanded({ ...o, finished: false }), false, '进行中收着，只画正在做的那一步');
  assert.equal(segmentExpanded({ ...o, finished: true }), false);
  assert.equal(segmentExpanded({ ...o, finished: false, open: true }), true, '人点开了照人');
  assert.equal(segmentExpanded({ ...o, finished: true, touched: true }), true, '点过一步的做完也不收');
  assert.equal(segmentExpanded({ ...o, finished: false, line: false }), true, '原来的写法：进行中展开');
});

test('收着那一行写哪一步：没做完的里排在最后的；都做完了留最后一步，不闪成空的', () => {
  const step = (state) => ({ key: state, kind: 'tool', state });
  assert.equal(headStep({ type: 'steps', key: 's', turn: 1, finished: false, steps: [] }), null);
  assert.equal(headStep({ type: 'steps', key: 's', turn: 1, finished: false, steps: [step('done'), step('running'), step('done')] }), 1);
  assert.equal(headStep({ type: 'steps', key: 's', turn: 1, finished: false, steps: [step('running'), step('running')] }), 1, '同时在跑的写最晚开始的');
  assert.equal(headStep({ type: 'steps', key: 's', turn: 1, finished: false, steps: [step('done'), step('done')] }), 1, '两步之间的空当留最后那一步');
});

test('收起那一行的每种 tone 都有颜色（核心 view.md：added、removed、error；2026-12-15 主人报「2 err」不标红）', () => {
  const css = readFileSync(new URL('../styles/timeline.css', import.meta.url), 'utf8');
  for (const tone of ['added', 'removed', 'error']) assert.match(css, new RegExp(`\\.tl-${tone} \\{ color: var\\(--`), tone);
});
