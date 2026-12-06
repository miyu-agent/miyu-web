// @ts-check
//! 子代理多的时候的图（软件包 `dashboard`，蓝图 `web.md`「仪表盘」第 4 条「子代理」）：2026-12-07 主人看 20 个子代理的截图——「树状会全部
//! 排在一行，导致特别宽，而不是利用可用区域；放射则更是 broken 到没边了……类似 obsidian 那样的」。树状换行铺满、关系图的力仿真、名字规则。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOT, agentForest, isPlaceholder, clipName, textWidth, fitGraph, FIT, NAME_WIDTH } from '../packages/dashboard/graph-model.js';
import { TREE, MINI, layoutTree, fitTree, packRows, chipWidth } from '../packages/dashboard/graph-tree.js';
import { ForceSim, placeLabels } from '../packages/dashboard/graph-force.js';

const T0 = Date.parse('2026-12-07T10:00:00Z');
/** 任务树里的一个子代理（同 `taskTree` 交出来的样子） */
const agent = (owner, i, kids = [], extra = {}) => ({
  what: 'agent', key: `${owner}:j${i}`, job: `j${i}`, title: `活 ${owner}-${i}`, session: `${owner}-s${i}`, state: 'running', since: T0 + i * 1000, kids, ...extra,
});
/** 一层 `n` 个 */
const flat = (n) => agentForest(Array.from({ length: n }, (_, i) => agent('main', i + 1)));
/** 三层：8 个，第 2 个派 6 个（其中第 1 个又派 4 个），第 5 个派 3 个 */
const nested = () => agentForest(Array.from({ length: 8 }, (_, i) => {
  if (i === 1) return agent('main', 2, Array.from({ length: 6 }, (_, k) => agent('s2', k + 1, k === 0 ? Array.from({ length: 4 }, (_, m) => agent('s2-1', m + 1)) : [])));
  if (i === 4) return agent('main', 5, Array.from({ length: 3 }, (_, k) => agent('s5', k + 1)));
  return agent('main', i + 1);
}));

/** 放大看那一页大约多大（宽 1440 的窗口，右栏放大看） */
const PAGE = { w: 1100, h: 700 };

/** 一个点画出来占的方块 @param {'mini'|'tree'} mode @param {string} key @param {{x: number, y: number}} p */
const rectOf = (mode, key, p) => {
  const hw = mode === 'mini' ? MINI.half : chipWidth(key) / 2;
  const hh = mode === 'mini' ? MINI.half : TREE.half;
  return { x0: p.x - hw, x1: p.x + hw, y0: p.y - hh, y1: p.y + hh };
};

/** 一条线经过的那几段（同 `edgePath` 的走法，没有圆角） */
const segmentsOf = (mode, p, c, e) => {
  const M = mode === 'mini' ? MINI : TREE;
  const pts = [{ x: p.x, y: p.y + M.half }, { x: p.x, y: p.y + e.bus0 }];
  if (e.spine != null) pts.push({ x: p.x + e.spine, y: p.y + e.bus0 }, { x: p.x + e.spine, y: p.y + e.bus });
  pts.push({ x: c.x, y: p.y + e.bus }, { x: c.x, y: c.y - M.half });
  return pts.slice(1).map((q, i) => [pts[i], q]);
};

/** 横平竖直的一段穿不穿过一个方块（贴边不算） */
const crosses = ([a, b], r) => {
  const x0 = Math.min(a.x, b.x); const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y); const y1 = Math.max(a.y, b.y);
  return x1 > r.x0 + 0.5 && x0 < r.x1 - 0.5 && y1 > r.y0 + 0.5 && y0 < r.y1 - 0.5;
};

/** 查一张树状：名牌不重叠，线不穿过别的名牌 @param {'mini'|'tree'} mode @param {ReturnType<typeof layoutTree>} L */
function assertClean(mode, L, label) {
  const all = [...L.pos.entries()];
  for (let i = 0; i < all.length; i++) {
    const a = rectOf(mode, all[i][0], all[i][1]);
    for (let j = i + 1; j < all.length; j++) {
      const b = rectOf(mode, all[j][0], all[j][1]);
      const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      assert.ok(!overlap, `${label}：${all[i][0] || '根'} 和 ${all[j][0]} 叠在一起`);
    }
  }
  for (const [key, c] of L.pos) {
    if (c.parent == null || !c.edge) continue;
    const p = /** @type {any} */ (L.pos.get(c.parent));
    for (const seg of segmentsOf(mode, p, c, c.edge)) {
      for (const [other, q] of L.pos) {
        if (other === key || other === c.parent) continue;
        assert.ok(!crosses(seg, rectOf(mode, other, q)), `${label}：${key} 的线穿过了 ${other || '根'}`);
      }
    }
  }
}

test('树状：一层 20 个、60 个的换行排成几行格子，整张照这一页铺满，不再一行排得特别宽（2026-12-07 主人）', () => {
  for (const n of [20, 60]) {
    const forest = flat(n);
    const one = layoutTree(forest, 'tree');
    assert.equal(one.box.x1 - one.box.x0 >= n * TREE.col - 20, true, '不给宽的照旧一行');
    const L = fitTree(forest, 'tree', PAGE.w, PAGE.h);
    const rows = new Set([...L.pos.values()].filter((p) => p.d === 1).map((p) => p.y));
    assert.ok(rows.size > 1, `${n} 个：换了行`);
    const bw = L.box.x1 - L.box.x0;
    assert.ok(bw <= L.budget + TREE.col, `${n} 个：宽 ${bw} 不超出换行的宽 ${L.budget} 太多`);
    const s = fitGraph(L.box, PAGE.w, PAGE.h, 'tree').s;
    const s1 = fitGraph(one.box, PAGE.w, PAGE.h, 'tree').s;
    assert.ok(s > s1 * 1.8, `${n} 个：换行后放得大得多（${s.toFixed(2)}，一行的 ${s1.toFixed(2)}）`);
    // 铺满：宽、高至少有一边用到八成以上（已经是原大小、不再放大的除外）
    const used = Math.max((bw * s) / PAGE.w, ((L.box.y1 - L.box.y0) * s) / PAGE.h);
    assert.ok(s === FIT.tree.max || used > 0.8, `${n} 个：用到 ${used.toFixed(2)}`);
    assertClean('tree', L, `${n} 个`);
  }
  // 20 个在这么大的一页里排得开，照原大小（名牌字看得清）
  assert.equal(fitGraph(fitTree(flat(20), 'tree', PAGE.w, PAGE.h).box, PAGE.w, PAGE.h, 'tree').s, 1);
});

test('树状：每行匀一点（20 个一行放 8 个排成 7、7、6，不排成 8、8、4）；第一行在父的正下方，父在第一行正中', () => {
  assert.deepEqual(packRows(Array(20).fill(10), 80).map((r) => r.length), [7, 7, 6]);
  assert.deepEqual(packRows(Array(5).fill(10), 80).map((r) => r.length), [5], '放得下的一行');
  assert.deepEqual(packRows([30, 100, 30], 80).map((r) => r.length), [1, 1, 1], '比一行还宽的自己一行');
  const L = layoutTree(flat(20), 'tree', 7 * TREE.col + TREE.spine);
  const first = [...L.pos.values()].filter((p) => p.d === 1 && p.y === TREE.row);
  assert.equal(first.length, 7);
  const root = /** @type {any} */ (L.pos.get(ROOT));
  assert.ok(Math.abs(root.x - (Math.min(...first.map((p) => p.x)) + Math.max(...first.map((p) => p.x))) / 2) < 1e-9);
  // 第二行往后的线沿左边那条竖线下去，接到这一行上面那条横线
  const second = [...L.pos.entries()].find(([, p]) => p.d === 1 && p.y > TREE.row);
  assert.ok(second && second[1].edge && second[1].edge.spine != null && second[1].edge.bus > second[1].edge.bus0);
  assert.ok(first.every((p) => p.edge?.spine == null), '第一行直接从横线下来');
});

test('树状、卡里：三层嵌套的假树换了行也不重叠、线不穿过别的名牌；父的排在子的前面', () => {
  for (const [mode, w, h] of /** @type {const} */ ([['tree', PAGE.w, PAGE.h], ['tree', 700, 900], ['mini', 300, 232]])) {
    const L = fitTree(nested(), mode, w, h);
    const keys = [...L.pos.keys()];
    for (const [key, p] of L.pos) if (p.parent != null) assert.ok(keys.indexOf(p.parent) < keys.indexOf(key), `${mode}：${key}`);
    assert.equal(L.depth, 3);
    assertClean(mode, L, `${mode} ${w}×${h}`);
  }
  // 卡里 20 个、60 个：换了行，高不超过卡里最高那么高时不用缩到很小
  for (const n of [20, 60]) {
    const L = fitTree(flat(n), 'mini', 300, 232);
    assertClean('mini', L, `卡里 ${n} 个`);
    assert.ok(new Set([...L.pos.values()].filter((p) => p.d === 1).map((p) => p.y)).size > 1);
  }
});

test('关系图：20 个、60 个、三层嵌套，力仿真跑到收敛，点之间不小于碰撞半径、不出 NaN；再派来的从父那里长出来、重新加热', () => {
  for (const [label, forest] of /** @type {const} */ ([['20 个', flat(20)], ['60 个', flat(60)], ['三层', nested()]])) {
    const sim = new ForceSim();
    sim.sync(forest);
    sim.run();
    assert.ok(sim.settled, `${label}：收敛了`);
    const all = [...sim.nodes.values()];
    assert.equal(all.length, forest.length + forest.reduce((n, x) => n + countKids(x), 0) + 1);
    for (const n of all) assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `${label}：${n.key} 没有 NaN`);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
        assert.ok(d >= all[i].r + all[j].r - 0.5, `${label}：${all[i].key} 和 ${all[j].key} 隔 ${d.toFixed(1)}`);
      }
    }
    // 整张不散得太开（往中间拉住了）：最远的点离原点不超过点数的平方根乘一个弹簧长那么远
    const far = Math.max(...all.map((n) => Math.hypot(n.x, n.y)));
    assert.ok(far < Math.sqrt(all.length) * 90, `${label}：最远 ${far.toFixed(0)}`);
  }
  const sim = new ForceSim();
  const forest = flat(5);
  sim.sync(forest);
  sim.run();
  assert.equal(sim.sync(forest), false, '形状没变的不重来');
  const more = agentForest([...Array.from({ length: 5 }, (_, i) => agent('main', i + 1, i === 2 ? [agent('s3', 1)] : []))]);
  assert.equal(sim.sync(more), true);
  assert.ok(!sim.settled && sim.alpha >= 0.3, '来了新的重新加热');
  const kid = /** @type {any} */ (sim.nodes.get('s3:j1'));
  const dad = /** @type {any} */ (sim.nodes.get('main:j3'));
  assert.ok(Math.hypot(kid.x - dad.x, kid.y - dad.y) < 20, '新的从父那里长出来');
  // 拖着一个点：钉在那里、热度保持住；松手慢慢冷下来
  sim.drag('main:j1', 500, 500);
  for (let i = 0; i < 50; i++) sim.tick();
  const held = /** @type {any} */ (sim.nodes.get('main:j1'));
  assert.deepEqual([held.x, held.y], [500, 500]);
  assert.ok(!sim.settled);
  sim.release('main:j1');
  sim.run();
  assert.ok(sim.settled);
});

/** @param {any} x */
const countKids = (x) => x.kids.reduce((n, k) => n + 1 + countKids(k), 0);

test('名字：没起名字的（标题空、是任务编号、是会话编号）写「子代理 N」，照派出去的先后编；兄弟照派出去的先后排', () => {
  const uuid = '01a2477c-5ca7-7206-8ccf-43934ba28ac8';
  for (const t of ['', '  ', 'j3', 'j2.1', uuid, '01a2477c-5ca7…', '01a24c47…', '01a2477c5ca772068ccf43934ba28ac8']) assert.ok(isPlaceholder(t, 'j3', uuid), JSON.stringify(t));
  for (const t of ['调研现有做法', 'Fix the tests', '2026 年计划', 'deadbeef 的来历']) assert.ok(!isPlaceholder(t, 'j3', uuid), t);
  // 任务表里在跑的在前、新的在前；图上照派出去的先后（编号 j10 在 j9 后面，照数比）
  const forest = agentForest([
    agent('main', 10, [], { title: '' }),
    agent('main', 9, [], { title: 'j9', state: 'done' }),
    agent('main', 1, [], { title: '调研现有做法' }),
    { ...agent('main', 2), job: uuid, key: `main:${uuid}`, title: uuid, session: uuid, since: T0 + 5500 },
  ]);
  assert.deepEqual(forest.map((x) => x.job), ['j1', uuid, 'j9', 'j10'], '场所的支线照开始的时刻插在中间');
  assert.deepEqual(forest.map((x) => [x.name, x.n]), [['调研现有做法', 1], [null, 2], [null, 3], [null, 4]]);
  assert.equal(forest[1].title, '', '会话编号、任务编号不当名字');
});

test('名字：一整句话的截到约 16 个汉字那么宽（中日文按字、英文按宽度），末尾「…」；只要第一行；全名留在 title', () => {
  const long = '@Miyu 帮我把这个仓库里所有的测试都跑一遍然后把失败的那几个修好再提交';
  const c = clipName(long);
  assert.ok(c.endsWith('…'));
  assert.ok(textWidth(c) <= NAME_WIDTH, `${c} 宽 ${textWidth(c)}`);
  assert.ok(textWidth(c) >= NAME_WIDTH - 2, '能放的都放上');
  assert.equal(clipName('调研现有做法'), '调研现有做法');
  assert.equal(clipName('一二三四五六七八九十一二三四五六'), '一二三四五六七八九十一二三四五六', '正好 16 个字的不截');
  assert.equal(clipName('一二三四五六七八九十一二三四五六七'), '一二三四五六七八九十一二三四五…');
  const en = clipName('Investigate why the subagent graph collapses into one row');
  assert.ok(en.length > 25 && textWidth(en) <= NAME_WIDTH, en);
  assert.equal(clipName('第一行\n第二行'), '第一行');
  const forest = agentForest([agent('main', 1, [], { title: long })]);
  assert.equal(forest[0].title, long);
  assert.equal(forest[0].name, c);
});

test('关系图的名字：照先后一个个放，和已经放下的叠在一起的不露；排在前面的（悬停的）总能露', () => {
  const wants = [
    { key: 'hover', x: 100, y: 100, w: 80 },
    { key: 'clash', x: 120, y: 105, w: 80 },
    { key: 'far', x: 300, y: 100, w: 80 },
    { key: 'below', x: 100, y: 118, w: 80 },
  ];
  assert.deepEqual([...placeLabels(wants, 17)], ['hover', 'far', 'below']);
  assert.deepEqual([...placeLabels([wants[1], wants[0]], 17)], ['clash'], '先放的占住');
});
