// @ts-check
//! 会话仓库（`core/store.js`）：会话表、读进来的会话照视图流（核心 9-8）换上、照推送改、往上翻、掉队重来；左栏的一项、没看过的。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { Store, emptySession } from '../src/core/store.js';

loadRes();

const AT = '2026-10-10T04:02:00.000Z';

/** 一个假核心：会话表照 `listed`、项目照 `projects`，订阅会话的记下来；推送由测试自己推（`push`）。 */
function withIndex(listed, projects = []) {
  const loaded = [];
  /** @type {((method: string, params: any) => void)[]} */
  const pushes = [];
  const conn = {
    onPush: (fn) => pushes.push(fn),
    request: async (method, params) => {
      if (method === 'subscribe' && params.stream === 'sessions') return { sessions: listed };
      if (method === 'subscribe' && params.stream === 'projects') return { projects };
      if (method === 'subscribe') loaded.push(params.session);
      return {};
    },
  };
  const store = new Store(/** @type {any} */ (conn));
  return { store, loaded, push: (m, p) => { for (const fn of pushes) fn(m, p); } };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('起来时订阅会话表（9-5）：左栏照人最后一次发话列顶层的，一次性的、子会话不列；只读在跑的、派过子代理的，别的不读日志', async () => {
  const listed = [
    { session: 'new', oneshot: false, parent: null, last_spoken: '2026-10-01T01:00:00.000Z' },
    { session: 'busy', oneshot: false, parent: null, busy: true, last_spoken: '2026-10-01T05:00:00.000Z' },
    { session: 'mid', oneshot: false, parent: null, last_spoken: '2026-10-01T03:00:00.000Z', title: '修 CI' },
    { session: 'child', oneshot: false, parent: 'mid', last_spoken: '2026-10-01T09:00:00.000Z' },
    { session: 'ask', oneshot: true, parent: null, last_spoken: '2026-10-01T09:30:00.000Z' },
    { session: 'quiet', oneshot: false, parent: null, preview: '帮我看看这个报错', last_spoken: '2026-10-01T00:30:00.000Z' },
    { session: 'term', oneshot: false, parent: null, origin: 'terminal', last_spoken: '2026-10-01T00:10:00.000Z' },
  ];
  const { store, loaded } = withIndex(listed);
  await store.boot();
  await tick();
  assert.deepEqual(store.order, ['busy', 'mid', 'new', 'quiet', 'term'], '照人最后一次发话，子代理的、一次性的不列');
  assert.deepEqual(loaded.sort(), ['busy', 'mid'], '在跑的、派过子代理的才读');
  assert.equal(store.summary('quiet').title, '帮我看看这个报错', '没标题的拿第一句话的预览');
  assert.equal(store.summary('mid').title, '修 CI');
  assert.equal(store.summary('busy').running, true);
  assert.deepEqual([store.summary('term').origin, store.summary('quiet').origin], ['terminal', null], '终端开的带 origin（核心 8-33 四补，左栏单开一栏）');
});

test('会话表推来变化（sessions.changed）：别处开的新会话当场列上；没读的会话一轮结束记成没看过、看了去掉；开始跑的读进来；别处删的交给界面收掉', async () => {
  const { store, loaded, push } = withIndex([{ session: 'a', parent: null, last_active: '2026-10-01T01:00:00.000Z' }]);
  const removed = [];
  store.removed = (id) => removed.push(id);
  await store.boot();
  push('sessions.changed', { session: 'b', entry: { session: 'b', parent: null, last_active: '2026-10-01T02:00:00.000Z' } });
  assert.deepEqual(store.order, ['b', 'a']);
  push('sessions.changed', { session: 'a', entry: { session: 'a', parent: null, busy: true, last_active: '2026-10-01T03:00:00.000Z' } });
  await tick();
  assert.deepEqual(loaded, ['a'], '开始跑的读进来');
  push('sessions.changed', { session: 'b', entry: { session: 'b', parent: null, busy: true, last_active: '2026-10-01T04:00:00.000Z' } });
  store.view('a');
  push('sessions.changed', { session: 'b', entry: { session: 'b', parent: null, last_active: '2026-10-01T05:00:00.000Z' } });
  assert.equal(store.summary('b').unread, true, '没在看的一轮结束了');
  store.view('b');
  assert.equal(store.summary('b').unread, false);
  push('sessions.changed', { session: 'a', removed: true });
  assert.deepEqual(removed, ['a'], '读进来的、不是这一页删的');
  store.leaving('b');
  push('sessions.changed', { session: 'b', removed: true });
  assert.deepEqual(removed, ['a'], '这一页正在删的不再交');
  assert.deepEqual(store.order, []);
});

test('全部会话那一页开的老会话也列进左栏；置顶的排不进最近活动也列', async () => {
  const listed = Array.from({ length: 35 }, (_, i) => ({ session: `s${i}`, parent: null, last_active: new Date(Date.UTC(2026, 9, 1, 0, 60 - i)).toISOString(), ...(i === 34 ? { pinned: true } : {}) }));
  const { store } = withIndex(listed);
  await store.boot();
  assert.equal(store.order.length, 31, '最近的 30 个加上置顶的');
  await store.ensure('s33', true);
  assert.ok(store.order.includes('s33'));
});

test('左栏「显示更多」分段加载：不在项目里的没列完时报还有几个，点一次多列 20 个，收起回到 30 个，项目里的不算（issue #111）', async () => {
  const listed = Array.from({ length: 65 }, (_, i) => ({ session: `s${i}`, parent: null, last_active: new Date(Date.UTC(2026, 9, 1, 0, 0, 100 - i)).toISOString(), ...(i >= 60 ? { project: 'p' } : {}) }));
  const { store } = withIndex(listed);
  await store.boot();
  let changed = 0;
  store.on(() => changed++);
  assert.equal(store.unlisted(), 30, '60 个不在项目里的列了 30 个');
  assert.equal(store.order.length, 35, '项目里的 5 个照列');
  store.listMore(20);
  assert.equal(changed, 1, '列多了要重画');
  assert.equal(store.unlisted(), 10);
  assert.equal(store.order.length, 55);
  assert.ok(store.order.includes('s49') && !store.order.includes('s50'), '照最近活动接着往下列');
  store.listMore(20);
  assert.equal(store.unlisted(), 0, '列完了不再报还有');
  assert.equal(store.order.length, 65);
  store.listReset();
  assert.equal(changed, 3, '收起要重画');
  assert.equal(store.unlisted(), 30, '收起回到只列 30 个');
  store.listReset();
  assert.equal(changed, 3, '没多列过的收起不重画');
});

test('读一个会话：订阅视图流，换上最新的一页和会话状态；往上翻读更早的一页接在前面、照编号去重；没有更早的不再读', async () => {
  const calls = [];
  const conn = {
    onPush() {},
    request: async (method, params) => {
      calls.push([method, params.stream ?? null, params.before ?? null]);
      if (method === 'subscribe') return {
        entries: [{ id: 'm5', kind: 'user', text: '第5条', turn: 5, at: AT }, { id: 'e6', kind: 'end', turn: 5, at: AT }], first: 5, last: 6, more: true,
        status: { state: 'idle', model: { endpoint: 'dev', model: 'm1' }, todos: [{ content: '写测试', status: 'pending' }] },
        limits: { window: 1000 }, usage: { usage: { uncached: 10, cache_read: 0, cache_write: 0, output: 5 } }, permission: { level: 'full', read_only: false }, workspace: { cwd: '/w' },
      };
      if (method === 'view.page') return { entries: [{ id: 'm1', kind: 'user', text: '第1条', turn: 1, at: AT }, { id: 'm5', kind: 'user', text: '第5条', turn: 5, at: AT }], first: 1, more: false };
      return {};
    },
  };
  const store = new Store(/** @type {any} */ (conn));
  await store.load('S');
  const s = /** @type {any} */ (store.sessions.get('S'));
  assert.deepEqual(calls, [['subscribe', 'view', null]]);
  assert.deepEqual(s.view.list.map((e) => e.id), ['m5', 'e6']);
  assert.deepEqual([s.first, s.more, s.limits.window, s.model.model, s.todos.length, s.base.permission.level, s.base.workspace.cwd], [5, true, 1000, 'm1', 1, 'full', '/w']);
  assert.equal(await store.older('S'), true);
  assert.deepEqual(calls.at(-1), ['view.page', null, 5]);
  assert.deepEqual(s.view.list.map((e) => e.id), ['m1', 'm5', 'e6'], 'm5 两页都有、只留一条');
  assert.deepEqual([s.first, s.more, s.paged], [1, false, true]);
  assert.equal(await store.older('S'), false, '没有更早的不再读');
});

test('视图流的推送照编号改条目；排着的话被退回的告诉界面放回输入框；别的会话、不是视图流的推送不管', () => {
  const store = new Store(/** @type {any} */ ({ onPush() {}, request: async () => ({}) }));
  store.sessions.set('S', emptySession('S'));
  const back = [];
  store.withdrawn = (session, text) => back.push([session, text]);
  let changed = 0;
  store.on(() => { changed += 1; });
  store.push('view.add', { session: 'S', entry: { id: 'm1', kind: 'user', text: '排着的', queued: true }, after: null });
  store.push('view.update', { session: 'S', entry: { id: 'm1', kind: 'user', text: '排着的', queued: true, withdrawn: true } });
  store.push('view.update', { session: 'S', entry: { id: 'm1', kind: 'user', text: '排着的', queued: true, withdrawn: true } });
  assert.deepEqual(back, [['S', '排着的']], '退回只说一次');
  store.push('view.add', { session: 'X', entry: { id: 'm9' }, after: null });
  store.push('event', { session: 'S', event: { seq: 1 } });
  assert.deepEqual(store.sessions.get('S')?.view.list.map((e) => e.id), ['m1']);
  assert.equal(changed, 3);
});

test('会话状态换了：待办、模型跟着换；一轮做完了、没在看的记成没看过', () => {
  const store = new Store(/** @type {any} */ ({ onPush() {}, request: async () => ({}) }));
  store.sessions.set('S', emptySession('S'));
  const s = /** @type {any} */ (store.sessions.get('S'));
  const status = (more) => store.push('view.status', { session: 'S', status: { state: 'running', ...more } });
  status({ todos: [{ content: 'a', status: 'in_progress' }], model: { endpoint: 'dev', model: 'm2' } });
  assert.deepEqual([s.todos.length, s.model.model], [1, 'm2']);
  status({ todos: [], todos_done: [{ content: 'a', status: 'completed' }] });
  assert.deepEqual(s.todos, [], '清空了就是空的（清空前那一份不用）');
  store.view('other');
  store.push('view.status', { session: 'S', status: { state: 'idle' } });
  assert.equal(store.summary('S').unread, true);
  assert.equal(store.summary('S').running, false);
  store.view('S');
  assert.equal(store.summary('S').unread, false);
});

test('场所会话不在会话表里（核心 VW-2）：标题照订阅回应、会话状态的 title，换了跟着换；会话表里有标题的照会话表', async () => {
  const conn = { onPush() {}, request: async (/** @type {string} */ method) => (method === 'subscribe' ? { entries: [], title: '周末吃喝群', status: { state: 'idle', title: '周末吃喝群' } } : {}) };
  const store = new Store(/** @type {any} */ (conn));
  await store.ensure('V');
  assert.equal(store.summary('V').title, '周末吃喝群');
  store.push('view.status', { session: 'V', status: { state: 'idle', title: '改了名' } });
  assert.equal(store.summary('V').title, '改了名');
  store.push('view.status', { session: 'V', status: { state: 'idle' } });
  assert.equal(store.summary('V').title, null, '标题去掉了');
  store.index.seed('V', { title: '会话表的' });
  store.push('view.status', { session: 'V', status: { state: 'idle', title: '状态的' } });
  assert.equal(store.summary('V').title, '会话表的');
});

test('后台开始提前压缩（会话状态的 preparing 从没有变成有，核心 6-11 三补）：告诉界面一次；一直有、变回没有的不再说', () => {
  const store = new Store(/** @type {any} */ ({ onPush() {}, request: async () => ({}) }));
  store.sessions.set('S', emptySession('S'));
  const said = [];
  store.preparing = (session) => said.push(session);
  const status = (preparing) => store.push('view.status', { session: 'S', status: { state: 'running', preparing } });
  status(null);
  status({ seen: 40, since: '2026-10-10T04:02:00Z' });
  status({ seen: 40, since: '2026-10-10T04:02:00Z' });
  status(null);
  assert.deepEqual(said, ['S']);
  status({ seen: 52, since: '2026-10-10T04:09:00Z' });
  assert.deepEqual(said, ['S', 'S'], '下一次提前压又说一次');
});

test('掉了队（resync）：重新订阅视图流、换上最新的一页；正在删的不补', async () => {
  let n = 0;
  const conn = {
    onPush() {},
    request: async (method) => (method === 'subscribe' ? { entries: [{ id: `m${++n}`, kind: 'user', text: 'x' }], status: { state: 'idle' } } : {}),
  };
  const store = new Store(/** @type {any} */ (conn));
  await store.load('S');
  store.push('resync', { session: 'S' });
  await tick();
  assert.deepEqual(store.sessions.get('S')?.view.list.map((e) => e.id), ['m2']);
  store.leaving('S');
  store.push('resync', { session: 'S' });
  await tick();
  assert.equal(n, 2, '正在删的不再订阅');
});

test('读进来了的会话：标题、置顶照会话表；在不在跑照会话状态；会话表里没有的没有标题', async () => {
  const { store, push } = withIndex([{ session: 'L', parent: null, title: '修设置页', pinned: true, last_active: '2026-10-08T01:00:00.000Z' }, { session: 'Q', parent: null, preview: '整个会话的第一句', busy: true, last_active: '2026-10-08T00:00:00.000Z' }]);
  await store.boot();
  for (const id of ['L', 'Q', 'X']) store.sessions.set(id, emptySession(id));
  store.sessions.get('Q')?.view.reset({ entries: [], status: { state: 'idle' } });
  assert.deepEqual([store.summary('L').title, store.summary('L').pinned], ['修设置页', true]);
  assert.equal(store.summary('Q').title, '整个会话的第一句');
  assert.equal(store.summary('Q').running, false, '读进来了的照会话状态，不照会话表的 busy');
  assert.equal(store.summary('X').title, null);
  push('sessions.changed', { session: 'L', entry: { session: 'L', parent: null, title: '改过的名字', last_active: '2026-10-08T02:00:00.000Z' } });
  assert.deepEqual([store.summary('L').title, store.summary('L').pinned], ['改过的名字', false]);
});

test('项目（核心 H-1、H-2）：起来时订阅项目表；项目里的会话不占人发过话的那几个，项目里的全部读进左栏；推来的改、删跟着变', async () => {
  const at = (h) => `2026-10-01T${String(h).padStart(2, '0')}:00:00.000Z`;
  const listed = [
    { session: 'loose', parent: null, last_spoken: at(1) },
    ...Array.from({ length: 7 }, (_, i) => ({ session: `p${i}`, parent: null, project: 'P', last_spoken: at(10 + i) })),
    { session: 'pin', parent: null, project: 'P', pinned: true, last_spoken: at(20) },
  ];
  const { store, push } = withIndex(listed, [{ project: 'P', name: '网页' }]);
  await store.boot();
  assert.equal(store.projects.supported, true);
  assert.deepEqual(store.projects.list.map((p) => p.name), ['网页']);
  assert.deepEqual(store.order, ['loose', 'pin', 'p6', 'p5', 'p4', 'p3', 'p2', 'p1', 'p0'], '人发过话的照不在项目里的排；置顶的照列；项目里的全部');
  assert.equal(store.summary('p6').project, 'P');
  assert.equal(store.summary('loose').project, null);
  push('projects.changed', { project: { project: 'P', name: '网页 2', color: '#3a63c9' } });
  push('projects.changed', { project: { project: 'Q', name: '新的' } });
  assert.deepEqual(store.projects.list.map((p) => p.name), ['网页 2', '新的'], '改了的原地换、新的接在后面');
  push('projects.changed', { project: 'P', deleted: true });
  assert.deepEqual(store.projects.list.map((p) => p.project), ['Q']);
});

test('旧核心没有项目的流：当没有项目，左栏不画那一栏', async () => {
  const conn = {
    onPush: () => {},
    request: async (method, params) => {
      if (method === 'subscribe' && params.stream === 'sessions') return { sessions: [] };
      if (method === 'subscribe' && params.stream === 'projects') throw Object.assign(new Error('unknown stream'), { reason: 'bad_params' });
      return {};
    },
  };
  const store = new Store(/** @type {any} */ (conn));
  const quiet = console.error;
  console.error = () => {};
  try {
    await store.boot();
  } finally {
    console.error = quiet;
  }
  assert.equal(store.projects.supported, false);
  assert.deepEqual(store.projects.list, []);
});

test('在等人确认、回答的会话（核心 SL-1）：没读进来的照会话表的 waiting，读进来了的照会话状态的 state（2026-10-27 项目主人：左栏标橙色问号）', async () => {
  const { store } = withIndex([
    { session: 'w', oneshot: false, parent: null, waiting: true, last_active: '2026-10-01T01:00:00.000Z' },
    { session: 'n', oneshot: false, parent: null, last_active: '2026-10-01T00:00:00.000Z' },
  ]);
  await store.boot();
  await tick();
  assert.equal(store.summary('w').waiting, true);
  assert.equal(store.summary('n').waiting, false);
  store.sessions.set('n', /** @type {any} */ ({ view: { status: { state: 'waiting' } } }));
  assert.equal(store.summary('n').waiting, true, '读进来了的照会话状态');
  assert.equal(store.summary('n').running, true, '等人也算在跑（照旧）');
});

test('开着哪个会话告诉核心（核心 HV-1 session.viewing）：变了才说，样张这类说 null，起来、重连以后再说一遍；旧核心不认的不报错', async () => {
  const told = [];
  const A = '019a3f00-0000-7000-8000-00000000000a';
  const B = '019a3f00-0000-7000-8000-00000000000b';
  const conn = {
    onPush() {},
    request: async (method, params) => {
      if (method === 'session.viewing') {
        told.push(params.session);
        throw new Error('method_not_found');
      }
      if (method === 'subscribe' && params.stream === 'sessions') return { sessions: [] };
      if (method === 'subscribe' && params.stream === 'projects') return { projects: [] };
      return {};
    },
  };
  const store = new Store(/** @type {any} */ (conn));
  await store.boot();
  assert.deepEqual(told, [null], '刚连上：还没开会话');
  store.view(A);
  store.view(A);
  store.view(B);
  store.view('gallery');
  store.view(null);
  assert.deepEqual(told, [null, A, B, null], '同一个不重说；样张、新会话说 null');
  store.view(A);
  await store.resume();
  assert.deepEqual(told.slice(-2), [A, A], '重连以后再说一遍');
  await tick();
});

test('往前读一页：同一个会话一次只读一页，同时叫的等那一次；跳转条要的一页带 turns（W-1069）', async () => {
  const calls = [];
  /** @type {(v: any) => void} */
  let answer = () => {};
  const conn = {
    onPush() {},
    request: (method, params) => {
      calls.push([method, params.before ?? null, params.turns ?? null]);
      if (method === 'subscribe') return Promise.resolve({ entries: [{ id: 'm5', kind: 'user', text: '第5条', turn: 5, at: AT }], first: 5, last: 5, more: true });
      return new Promise((resolve) => { answer = resolve; });
    },
  };
  const store = new Store(/** @type {any} */ (conn));
  await store.load('S');
  const first = store.older('S', 50);
  const second = store.older('S');
  answer({ entries: [{ id: 'm1', kind: 'user', text: '第1条', turn: 1, at: AT }], first: 1, more: false });
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.deepEqual(calls.filter(([m]) => m === 'view.page'), [['view.page', 5, 50]], '只读了一次');
  assert.equal(await store.older('S'), false, '没有更早的不再读');
});

/** 一个假核心：订阅视图流照 `subscribe` 交回或拒；`view.page` 照 `page`。 */
function withView(/** @type {(n: number) => any} */ subscribe, /** @type {any} */ page = null) {
  const calls = [];
  let n = 0;
  const conn = {
    onPush: () => {},
    request: async (/** @type {string} */ method, /** @type {any} */ params) => {
      calls.push([method, params]);
      if (method === 'subscribe' && params.stream === 'view') return subscribe(n++);
      if (method === 'view.page') return page;
      return {};
    },
  };
  return { store: new Store(/** @type {any} */ (conn)), calls };
}

/** 等排着的回调跑完（假计时器下 `tick` 用不了：它也是 setTimeout） */
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

/** 核心拒的样子（`Refusal` 的几格）。 @param {string} reason @param {string} message @param {any} [data] */
const refused = (reason, message, data = null) => Object.assign(new Error(message), { reason, data });

test('日志中间坏了一行（核心 YC-6 的 session_read_only，W-1138）：不订阅，照 view.page 读坏行以前的那一页，记下坏在哪；会话照常在', async () => {
  const page = { entries: [{ id: 'e1', kind: 'user', text: '你好' }], first: 1, more: false, broken: { segment: '000000000001.jsonl', line: 7 } };
  const { store, calls } = withView(() => { throw refused('session_read_only', '会话日志第 7 行坏了……', { segment: '000000000001.jsonl', line: 7 }); }, page);
  await store.ensure('S');
  const s = store.sessions.get('S');
  assert.ok(s, '会话照常留着');
  assert.deepEqual(s.broken, { segment: '000000000001.jsonl', line: 7, message: '会话日志第 7 行坏了……' });
  assert.deepEqual(s.view.list.map((e) => e.id), ['e1'], '坏行以前的照样看得到');
  assert.deepEqual(calls.find(([m]) => m === 'view.page')?.[1], { session: 'S', view: true });
});

test('这一刻读不了（核心 YC-2 的 session_unavailable，W-1138）：会话照常在、不当成坏了；过一会儿自己再订阅，订上了就好了', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { store } = withView((n) => {
    if (n === 0) throw refused('session_unavailable', '会话暂时无法读取，请稍后重试。');
    return { entries: [{ id: 'e1', kind: 'user', text: '在吗' }], first: 1, more: false };
  });
  await store.ensure('S');
  const s = store.sessions.get('S');
  assert.deepEqual(s?.unavailable, { message: '会话暂时无法读取，请稍后重试。' });
  assert.equal(s?.broken, undefined, '不当成坏了');
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(s?.unavailable, null, '再订阅上了');
  assert.deepEqual(s?.view.list.map((e) => e.id), ['e1']);
});

test('一直读不了（session_unavailable）：照间隔试完就不再自己试；再点开的照头一次再来（W-1138）', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let tried = 0;
  const { store } = withView(() => { tried += 1; throw refused('session_unavailable', 'x'); });
  await store.ensure('S');
  for (const ms of [3000, 10000, 30000, 60000]) {
    t.mock.timers.tick(ms);
    await flush();
  }
  assert.equal(tried, 5, '头一次加四次');
  t.mock.timers.tick(120000);
  await flush();
  assert.equal(tried, 5, '试完不再自己试');
  await store.ensure('S');
  assert.equal(tried, 6, '再点开的再来一次');
});

test('订阅的最新一页碰到坏行的（回应带 broken，核心 YC-6）：同 session_read_only，记下坏在哪、只读地看（W-1138）', async () => {
  const { store } = withView(() => ({ entries: [{ id: 'e1', kind: 'user', text: '你好' }], first: 1, more: false, broken: { segment: '000000000001.jsonl', line: 13 } }));
  await store.ensure('S');
  assert.deepEqual(store.sessions.get('S')?.broken, { segment: '000000000001.jsonl', line: 13, message: '' });
});
