// @ts-check
//! 子代理图的纯逻辑（软件包 `dashboard`，蓝图 `web.md`「仪表盘」第 4 条「子代理」）：只留子代理、画成什么样、排位置、新派的和刚交回的、数。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { taskTree, tokensOf, currentStep } from '../packages/dashboard/model.js';
import {
  ROOT, TREE, RADIAL, radialAngles, agentForest, statusOf, layoutGraph, graphChanges, graphTotals, fitGraph, zoomAt, ZOOM, miniHeight, descendants, elapsedOf,
} from '../packages/dashboard/graph-model.js';

const AT = '2026-10-23T10:00:00Z';
const job = (id, what, state, extra = {}) => ({ job: id, what, title: `t${id}`, state, started: AT, ...extra });
const usage = (input, output) => ({ usage: { uncached: input, cache_read: 0, cache_write: 0, output } });

/** 主会话派了 j1（子代理，它又派了一个子代理、起了一条命令）、j2（子代理）、j3（后台命令） */
function sample() {
  const statuses = {
    main: { jobs: [job('j1', 'agent', 'running', { session: 's1' }), job('j2', 'agent', 'done', { session: 's2' }), job('j3', 'command', 'running')] },
    s1: { jobs: [job('j1', 'agent', 'running', { session: 's3' }), job('j2', 'command', 'running')], usage_tree: usage(1000, 200), usage: usage(10, 1) },
    s2: { jobs: [], usage: usage(300, 40) },
    s3: { jobs: [], waiting: [{ what: 'approve' }] },
  };
  return taskTree('main', statuses.main, (id) => statuses[id] ?? null);
}

test('只留子代理：后台命令不画，子代理下面的命令也不画，它派的子代理照样往下挂；用量照它自己会话的 usage_tree（旧核心 usage）', () => {
  const forest = agentForest(sample());
  assert.deepEqual(forest.map((x) => x.job), ['j1', 'j2']);
  assert.deepEqual(forest[0].kids.map((x) => x.key), ['s1:j1']);
  assert.equal(forest[0].tokens, 1200, 'usage_tree 在先');
  assert.equal(forest[1].tokens, 340, '没有 usage_tree 的照 usage');
  assert.equal(forest[0].kids[0].tokens, null, '还没用过的不写');
  assert.equal(forest[0].kids[0].status, 'waiting', '在等人确认的画成等人');
  assert.equal(tokensOf(null), null);
});

test('此刻在做哪一步：在想、在写回答；在调工具的照那一步条目的 title（显示名 · 对象），条目没读进来的不写；只给在跑、等人的子代理问', () => {
  const entries = [{ id: 'e1', kind: 'tool', title: { name: '读取', object: 'a.rs' } }, { id: 'e2', kind: 'tool', name: 'shell', title: { name: '执行命令', object: 'Work for a while' } }];
  assert.deepEqual(currentStep({ doing: { what: 'tool', entry: 'e2' } }, entries), { kind: 'tool', text: '执行命令 · Work for a while' });
  assert.deepEqual(currentStep({ doing: { what: 'tool', entry: 'e9' } }, entries), null);
  assert.deepEqual(currentStep({ doing: { what: 'tool', entry: 'e3' } }, [{ id: 'e3', name: 'load_skill' }]), { kind: 'tool', text: 'load_skill' }, '没有显示名的照工具名');
  assert.deepEqual(currentStep({ doing: { what: 'thinking' } }, []), { kind: 'thinking' });
  assert.deepEqual(currentStep({ doing: { what: 'writing' } }, null), { kind: 'writing' });
  assert.equal(currentStep({ doing: { what: 'compacting' } }, []), null);
  assert.equal(currentStep(null, []), null);
  const asked = [];
  const forest = agentForest(sample(), (id) => { asked.push(id); return { kind: 'thinking' }; });
  assert.deepEqual(asked.sort(), ['s1', 's3'], '做完的 j2（s2）不问');
  assert.deepEqual(forest[0].step, { kind: 'thinking' });
  assert.equal(forest[1].step, null);
});

test('画成什么样：等人确认、在问人、停在半路的都是 waiting；人停、随撤销、因重启这些都是 stopped', () => {
  assert.equal(statusOf({ state: 'running', attention: 'ask' }), 'waiting');
  assert.equal(statusOf({ state: 'paused' }), 'waiting');
  assert.equal(statusOf({ state: 'running' }), 'running');
  assert.equal(statusOf({ state: 'done' }), 'done');
  assert.equal(statusOf({ state: 'failed' }), 'failed');
  for (const s of ['stopped', 'undone', 'restarted', 'aborted', 'timed_out']) assert.equal(statusOf({ state: s }), 'stopped', s);
});

test('排位置：父的排在子的前面；卡里从上往下一层 44px，树状也从上往下一层 112px、兄弟隔 172px，放射根在正中、一层一圈 128px', () => {
  const forest = agentForest(sample());
  for (const mode of /** @type {const} */ (['mini', 'tree', 'radial'])) {
    const L = layoutGraph(forest, mode);
    const keys = [...L.pos.keys()];
    assert.equal(keys[0], ROOT, mode);
    for (const [key, p] of L.pos) if (p.parent != null) assert.ok(keys.indexOf(p.parent) < keys.indexOf(key), `${mode}：${key} 的父排在前面`);
    assert.equal(L.depth, 2);
    assert.equal(L.leaves, 2);
  }
  const mini = layoutGraph(forest, 'mini');
  assert.equal(mini.pos.get('main:j1')?.y, 44);
  assert.equal(mini.pos.get('s1:j1')?.y, 88);
  // 有孩子的在孩子正上方；根在两个叶子中间
  assert.equal(mini.pos.get('main:j1')?.x, mini.pos.get('s1:j1')?.x);
  assert.equal(mini.pos.get(ROOT)?.x, ((mini.pos.get('main:j1')?.x ?? 0) + (mini.pos.get('main:j2')?.x ?? 0)) / 2);
  const tree = layoutGraph(forest, 'tree');
  assert.equal(tree.pos.get('s1:j1')?.y, 2 * TREE.row, '2026-12-05 主人：树状改成竖着的');
  assert.equal(tree.pos.get('main:j1')?.x, tree.pos.get('s1:j1')?.x, '有孩子的在孩子正上方');
  assert.ok(TREE.row - 2 * TREE.half >= 40, '上下两层名牌之间留得出线拐弯的地方');
  assert.ok(TREE.col - TREE.rootChip >= 0 && TREE.col - TREE.chip >= 16, '兄弟的名牌不挨在一起');
  const radial = layoutGraph(forest, 'radial');
  assert.ok(radial.box.x0 <= -2 * RADIAL.ring && radial.box.y1 >= 2 * RADIAL.ring, '最外那一圈虚线算在占的地方里');
  assert.deepEqual([radial.pos.get(ROOT)?.x, radial.pos.get(ROOT)?.y], [0, 0]);
  const p = radial.pos.get('main:j2');
  assert.ok(p && Math.abs(Math.hypot(p.x, p.y) - RADIAL.ring) < 1e-9);
});

test('放射：第一层平分整圈、从正上方起；再往下的围着父的方向扇开，相邻两个隔一段固定的弧，不被拉到圆的另一头（2026-12-05 主人：放射做得不好）', () => {
  const kid = (key, kids = []) => /** @type {any} */ ({ key, kids });
  const forest = [kid('a'), kid('b', [kid('b1'), kid('b2')]), kid('c')];
  const A = radialAngles(forest);
  const deg = (/** @type {string} */ k) => Math.round(((A.get(k) ?? 0) * 180) / Math.PI);
  assert.deepEqual(['a', 'b', 'c'].map(deg), [-90, 30, 150]);
  // 孙代理照父的方向左右各半步，一步是 110px 的弧（在第二圈 256px 上约 24.6°）
  const step = RADIAL.arc / (2 * RADIAL.ring);
  assert.ok(Math.abs((A.get('b2') ?? 0) - (A.get('b1') ?? 0) - step) < 1e-9);
  assert.ok(Math.abs(((A.get('b1') ?? 0) + (A.get('b2') ?? 0)) / 2 - (A.get('b') ?? 0)) < 1e-9);
  // 很多个挤在一个父下面的，不超出父分到的那一段
  const many = radialAngles([kid('x', Array.from({ length: 20 }, (_, i) => kid(`x${i}`))), kid('y')]);
  const spread = (many.get('x19') ?? 0) - (many.get('x0') ?? 0);
  assert.ok(spread <= Math.PI + 1e-9, `${spread}`);
});

test('放射的小树放大到撑满这一页（最多 1.5 倍）；树状照旧最大 1 倍', () => {
  const box = { x0: -100, y0: -100, x1: 100, y1: 100 };
  assert.equal(fitGraph(box, 1000, 1000, 'radial').s, RADIAL.grow);
  assert.equal(fitGraph(box, 1000, 1000, 'tree').s, 1);
});

test('这一回和上一回比：没见过的是新派的，在跑、等人的变成做完的是刚交回报告的；本来就做完的不算', () => {
  const forest = agentForest(sample());
  assert.deepEqual(graphChanges(new Map(), forest).born.sort(), ['main:j1', 'main:j2', 's1:j1']);
  const before = new Map([['main:j1', 'running'], ['main:j2', 'running'], ['s1:j1', 'waiting']]);
  assert.deepEqual(graphChanges(/** @type {any} */ (before), forest), { born: [], reported: ['main:j2'] });
  const again = new Map([['main:j1', 'running'], ['main:j2', 'done'], ['s1:j1', 'waiting']]);
  assert.deepEqual(graphChanges(/** @type {any} */ (again), forest).reported, []);
});

test('数：几个、几个在跑、几个等人、几层、总用量（一个都读不到的 null）；派了几个连下面的', () => {
  const forest = agentForest(sample());
  assert.deepEqual(graphTotals(forest), { all: 3, running: 1, waiting: 1, depth: 2, tokens: 1540 });
  assert.equal(graphTotals([]).tokens, null);
  assert.equal(descendants(forest[0]), 1);
  const n = { ...forest[1], duration: 4000, since: 0 };
  assert.equal(elapsedOf(n, 99999), 4000, '结束的照 duration');
  assert.equal(elapsedOf({ ...forest[0], since: 1000 }, 6000), 5000, '跑着的照 now - since');
});

test('摆：卡里缩到放得下；放大看最多缩到九成，拖过的接着拖过的；卡里的高照缩完以后实际多高，最矮 64、最高 232', () => {
  const box = { x0: 0, y0: 0, x1: 1000, y1: 100 };
  assert.ok(fitGraph(box, 300, 200, 'mini').s < 0.3);
  assert.equal(fitGraph(box, 300, 200, 'tree').s, 0.9);
  const a = fitGraph(box, 2000, 600, 'tree');
  const b = fitGraph(box, 2000, 600, 'tree', { x: 30, y: -10 });
  assert.equal(a.s, 1);
  assert.deepEqual([b.x - a.x, b.y - a.y], [30, -10]);
  assert.equal(miniHeight({ x0: -12, y0: -12, x1: 12, y1: 12 }, 260), 64, '只有根的最矮');
  assert.equal(miniHeight({ x0: -12, y0: -12, x1: 60, y1: 100 }, 260), 136, '放得下的照原样高');
  assert.equal(miniHeight({ x0: 0, y0: 0, x1: 472, y1: 112 }, 260), 80, '子代理多、照宽缩一半的高也跟着缩一半（2026-12-05 真用：原来照层数留高，空一大片）');
  assert.equal(miniHeight({ x0: 0, y0: 0, x1: 40, y1: 400 }, 260), 232);
});

test('滚轮缩放：指针底下那一点不动；实际倍数夹在 0.3～2.5 里；原地缩回去回到原样', () => {
  const box = { x0: 0, y0: -100, x1: 600, y1: 100 };
  const view = { zoom: 1, pan: { x: 0, y: 0 } };
  const at = { x: 120, y: 80 };
  const g0 = fitGraph(box, 800, 600, 'tree');
  const world = { x: (at.x - g0.x) / g0.s, y: (at.y - g0.y) / g0.s };
  const next = zoomAt(box, 800, 600, 'tree', view, at, 1.5);
  const g1 = fitGraph(box, 800, 600, 'tree', next.pan, next.zoom);
  assert.ok(Math.abs(world.x * g1.s + g1.x - at.x) < 1e-9 && Math.abs(world.y * g1.s + g1.y - at.y) < 1e-9, '指针底下那一点没挪');
  assert.equal(g1.s, 1.5);
  const big = zoomAt(box, 800, 600, 'tree', view, at, 100);
  assert.equal(fitGraph(box, 800, 600, 'tree', big.pan, big.zoom).s, ZOOM.max);
  const small = zoomAt(box, 800, 600, 'tree', view, at, 0.001);
  assert.ok(Math.abs(fitGraph(box, 800, 600, 'tree', small.pan, small.zoom).s - ZOOM.min) < 1e-9);
  const back = zoomAt(box, 800, 600, 'tree', next, at, 1 / 1.5);
  assert.ok(Math.abs(back.zoom - 1) < 1e-9 && Math.abs(back.pan.x) < 1e-9 && Math.abs(back.pan.y) < 1e-9, '原地缩回去回到原样');
});

test('出厂的卡片先后：子代理排在后台任务后面；三种语言都有这张卡的字', () => {
  const m = JSON.parse(readFileSync(new URL('../packages/dashboard/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.settings.cards.default, ['todo', 'tasks', 'agents', 'files', 'shown']);
  const keys = (/** @type {any} */ o) => Object.keys(o).sort();
  for (const lang of ['zh', 'en', 'ja']) {
    assert.ok(m.text[lang].agents, lang);
    assert.deepEqual(keys(m.text[lang].graph), keys(m.text.zh.graph), lang);
    assert.deepEqual(keys(m.text[lang].graph.status), keys(m.text.zh.graph.status), lang);
    assert.deepEqual(keys(m.text[lang].graph.detail), keys(m.text.zh.graph.detail), lang);
    assert.deepEqual(keys(m.text[lang].graph.step), keys(m.text.zh.graph.step), lang);
  }
});
