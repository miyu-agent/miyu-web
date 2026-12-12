// @ts-check
//! 运行状态的公开事件 `status.changed`（蓝图 `web.md`「运行状态行」第 1c 条、`web/architecture.md`「上下文（系统调用）」）：
//! 内核照对话区的 `view.changed` 和核心的 `status.words` 算，形状写死；听的一登记就拿到现在的（`null` 或对象）；状态哪一格变了、
//! 核心推了新的词再发一次，没变的不发；旧核心没有 `status.words` 的词是 `null`；停用了运行状态行（`pulse`）事件照样有。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Registry, Fiber } from '../../src/kernel/context.js';
import { followRunStatus, STATUS_EVENT } from '../../src/kernel/run-status.js';
import { runStatusOf, entriesBeat, statusRetry, ranMs } from '../../src/model/run-status.js';

/** 核心 `status.words` 的回应（照这个连接的语言合好的） */
const WORDS = { language: 'zh', dwell_ms: [12000, 20000], quiet_ms: 2000, idle_ms: [30000, 45000], tiers: [{ after: 0, words: ['深度求索'] }, { after: 30, words: ['抽丝剥茧'] }] };
const T0 = Date.parse('2026-12-12T03:00:00.000Z');

/** 对话区画一次发的 `view.changed`（`ui/app.js`）：在回答的一轮 */
const view = (over = {}) => ({
  session: 's-1',
  running: { turn: 3, start: T0, level: 'full' },
  queued: [{ seq: 7, text: '再看看', own: true }, { seq: 8, text: '群里的', own: false }],
  todos: [],
  entries: [{ id: 'm1', kind: 'user', text: '看看', turn: 3 }, { id: 'b1', kind: 'thought', text: '想', open: true }],
  status: { state: 'running', since: new Date(T0).toISOString(), doing: { what: 'thinking', entry: 'b1' } },
  compacting: false,
  ...over,
});

/** 核心拒绝的样子（同 `Refusal`） */
const refusal = (/** @type {string|null} */ reason, code = -32010) => Object.assign(new Error(reason ?? 'no'), { reason, code });

/**
 * 假的连核心的那条线：`status.words` 照 `answer` 回（函数的照它回，抛错的拒），记下问了几次；`push` 假装核心推一条。
 * @param {any} [answer]
 */
function fakeConn(answer = WORDS) {
  const pushes = new Set();
  const conn = {
    asked: 0,
    answer,
    request: async (/** @type {string} */ method) => {
      assert.equal(method, 'status.words');
      conn.asked += 1;
      const a = typeof conn.answer === 'function' ? conn.answer() : conn.answer;
      if (a instanceof Error) throw a;
      return structuredClone(await a);
    },
    onPush: (fn) => { pushes.add(fn); },
    push: (/** @type {string} */ method, /** @type {any} */ params) => { for (const fn of pushes) fn(method, params); },
  };
  return conn;
}

/** 起一份：内核的服务表、接上，记下每次发的 */
function world(answer) {
  const registry = new Registry();
  const conn = fakeConn(answer);
  const status = followRunStatus(registry, conn);
  /** @type {any[]} */
  const got = [];
  registry.on(STATUS_EVENT, (s) => got.push(s));
  return { registry, conn, status, got };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

test('事件的形状：会话、第几轮、开始的时刻、等人、重试、压缩、换词的记号、排着的话、核心的词、扣掉等人的用时', async () => {
  const { registry, status, got } = world();
  await status.refresh();
  registry.publish('view.changed', view({ status: {
    state: 'waiting', since: new Date(T0).toISOString(), waited_ms: 4000, waiting_since: new Date(T0 + 10_000).toISOString(),
    waiting: [{ what: 'ask', entry: 'b2', call: 'c1' }],
    doing: { what: 'retrying', attempt: 2, limit: 5, message: 'idle 180s', class: 'stalled', failover: true, at: new Date(T0 + 12_000).toISOString() },
  } }));
  const s = got.at(-1);
  assert.deepEqual(Object.keys(s).sort(), ['beat', 'compacting', 'elapsed', 'queued', 'retry', 'session', 'start', 'turn', 'waited_ms', 'waiting', 'waiting_since', 'words'].sort());
  assert.equal(s.session, 's-1');
  assert.equal(s.turn, 3);
  assert.equal(s.start, T0);
  assert.equal(s.waited_ms, 4000);
  assert.equal(s.waiting_since, T0 + 10_000);
  assert.equal(s.waiting, 'ask');
  assert.deepEqual(s.retry, { attempt: 2, limit: 5, message: 'idle 180s', failover: true, due: T0 + 12_000, stalled: true });
  assert.equal(s.compacting, false);
  assert.equal(typeof s.beat, 'string');
  assert.deepEqual(s.queued, [{ seq: 7, text: '再看看', own: true }, { seq: 8, text: '群里的', own: false }]);
  assert.deepEqual(s.words, WORDS, '核心的回应原样');
  // 跑了 10 秒开始等，等着：停在 10 − 4（以前等完的）= 6 秒
  assert.equal(s.elapsed(T0 + 30_000), 6000);
  assert.equal(typeof s.elapsed(), 'number');
});

test('等批准、等回答、没在等；重试的几格照会话状态；没在重试的是 null', () => {
  const at = (/** @type {any} */ status) => runStatusOf(view({ status }), null);
  assert.equal(at({ state: 'waiting', waiting: [{ what: 'approve' }] })?.waiting, 'approve');
  assert.equal(at({ state: 'waiting', waiting: [{ what: 'ask' }] })?.waiting, 'ask');
  assert.equal(at({ state: 'running' })?.waiting, null);
  assert.equal(at({ state: 'running' })?.retry, null);
  assert.equal(at({ state: 'running' })?.waiting_since, null);
  assert.equal(at({ state: 'running' })?.waited_ms, 0);
  const doing = { what: 'retrying', attempt: 1, limit: 5, message: '429 Too Many Requests' };
  assert.deepEqual(at({ state: 'running', doing })?.retry, { attempt: 1, limit: 5, message: '429 Too Many Requests', failover: false, stalled: false });
  assert.equal(at({ state: 'running', doing })?.compacting, false);
  assert.equal(runStatusOf(view({ compacting: true }), null)?.compacting, true, '压缩时照样是对象，压缩那一格是真');
  assert.equal(runStatusOf(view({ running: null }), WORDS), null, '没在回答是 null');
  assert.equal(runStatusOf(null, WORDS), null);
});

test('一登记就拿到现在的：没在回答时是 null；在回答时后加载的包也拿得到这一份', async () => {
  const { registry, status } = world();
  /** @type {any[]} */
  const early = [];
  registry.on(STATUS_EVENT, (s) => early.push(s));
  assert.deepEqual(early, [null], '还没在回答：当场一个 null');
  await status.refresh();
  registry.publish('view.changed', view());
  /** @type {any[]} */
  const late = [];
  registry.on(STATUS_EVENT, (s) => late.push(s));
  assert.equal(late.length, 1);
  assert.equal(late[0].turn, 3);
  assert.deepEqual(late[0].words, WORDS);
  registry.publish('view.changed', view({ running: null }));
  assert.equal(late.at(-1), null, '这一轮完了：发 null');
});

test('状态哪一格变了才再发；对话区重画了、什么都没变的不发', async () => {
  const { registry, status, got } = world();
  await status.refresh();
  const base = got.length;
  registry.publish('view.changed', view());
  registry.publish('view.changed', view());
  assert.equal(got.length, base + 1, '一样的不再发');
  registry.publish('view.changed', view({ queued: [] }));
  assert.equal(got.length, base + 2, '排着的话变了');
  registry.publish('view.changed', view({ queued: [], compacting: true }));
  assert.equal(got.length, base + 3, '开始压缩');
  registry.publish('view.changed', view({ running: null }));
  registry.publish('view.changed', view({ running: null }));
  assert.equal(got.length, base + 4, '收了：一个 null，不重发');
});

test('核心推了新的词（status.words.changed）：再发一次带新的词；一样的不发；resync 以后重新问', async () => {
  const { registry, conn, status, got } = world();
  await status.refresh();
  registry.publish('view.changed', view());
  const n = got.length;
  const next = { ...WORDS, tiers: [{ after: 0, words: ['自己加的'] }] };
  conn.push('status.words.changed', next);
  assert.equal(got.length, n + 1);
  assert.deepEqual(got.at(-1).words, next);
  conn.push('status.words.changed', structuredClone(next));
  assert.equal(got.length, n + 1, '一样的词不再发');
  conn.push('config.changed', { keys: { 'ui.status_words': {} } });
  assert.equal(got.length, n + 1, '别的推送不管');
  // 掉了队：内核重订配置以后叫 `refresh` 再问一次
  conn.answer = WORDS;
  const asked = conn.asked;
  await status.refresh();
  assert.equal(conn.asked, asked + 1);
  assert.deepEqual(got.at(-1).words, WORDS);
});

test('没在回答时推来的词记着，下一轮一开始就带上', async () => {
  const { registry, conn, got } = world(refusal(null, -32601));
  const next = { ...WORDS, tiers: [{ after: 0, words: ['甲'] }] };
  conn.push('status.words.changed', next);
  assert.deepEqual(got, [null], '没在回答：照旧 null，不多发');
  registry.publish('view.changed', view());
  assert.deepEqual(got.at(-1).words, next);
});

test('旧核心没有 status.words：词是 null，事件照常；别的错也不吞掉已经有的词', async () => {
  const old = world(refusal('unknown_method', -32601));
  await old.status.refresh();
  old.registry.publish('view.changed', view());
  assert.equal(old.got.at(-1).words, null);
  assert.equal(old.got.at(-1).turn, 3);
  const flaky = world();
  await flaky.status.refresh();
  flaky.conn.answer = refusal('core_unreachable', -32000);
  const error = console.error;
  console.error = () => {};
  try {
    await flaky.status.refresh();
  } finally {
    console.error = error;
  }
  flaky.registry.publish('view.changed', view());
  assert.deepEqual(flaky.got.at(-1).words, WORDS, '一时的错：留着上一次的');
});

test('问的回应晚于推来的词：照推来的（新的），不被旧回应盖掉', async () => {
  /** @type {(v: any) => void} */
  let answer = () => {};
  const { registry, conn, status, got } = world(() => new Promise((done) => { answer = done; }));
  registry.publish('view.changed', view());
  const asking = status.refresh();
  const pushed = { ...WORDS, tiers: [{ after: 0, words: ['推来的'] }] };
  conn.push('status.words.changed', pushed);
  answer(WORDS);
  await asking;
  await settle();
  assert.deepEqual(got.at(-1).words, pushed);
});

test('停用了运行状态行（pulse）：事件是内核发的，照样有；没有一个软件包自己发它', async () => {
  const { registry, status } = world();
  await status.refresh();
  /** @type {any[]} */
  const pulseGot = [];
  /** @type {any[]} */
  const otherGot = [];
  const pulse = new Fiber(registry, { manifest: { id: 'pulse', inject: [] }, apply: (ctx) => { ctx.on(STATUS_EVENT, (s) => pulseGot.push(s)); } }, {});
  const other = new Fiber(registry, { manifest: { id: 'other', inject: [] }, apply: (ctx) => { ctx.on(STATUS_EVENT, (s) => otherGot.push(s)); } }, {});
  pulse.start();
  other.start();
  pulse.dispose();
  registry.publish('view.changed', view());
  assert.equal(pulseGot.length, 1, '停用了不再收');
  assert.equal(otherGot.at(-1)?.turn, 3, '别的包照样收到');
  // 源码：内核起来时接上（`boot.js`），软件包里没有谁发 `status.changed`
  const root = new URL('../../', import.meta.url);
  assert.match(readFileSync(new URL('src/kernel/boot.js', root), 'utf8'), /followRunStatus\(/);
  const files = (/** @type {string} */ dir) => readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
  });
  const emitters = files(new URL('packages', root).pathname).filter((f) => /(?:publish|emit)\(\s*'status\.changed'/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(emitters, []);
});

test('换词的记号：只有步与步的交界算（多了一条、一条收全了、正在做的换了），接着写字不算', () => {
  const user = { id: 'm1', kind: 'user', text: '看看', turn: 3 };
  const thinking = [user, { id: 'b1', kind: 'thought', text: '想', open: true }];
  const writing = [user, { id: 'b1', kind: 'thought', text: '想了很多很多', open: true }];
  const thought = [user, { id: 'b1', kind: 'thought', text: '想想' }];
  const tool = [...thought, { id: 'b2', kind: 'tool', name: 'read', state: 'preparing', open: true }];
  const running = { state: 'running', doing: { what: 'tool', entry: 'b2' } };
  assert.equal(entriesBeat(thinking, null), entriesBeat(writing, null), '接着写字不算');
  const beats = [entriesBeat([user], null), entriesBeat(thinking, null), entriesBeat(thought, null), entriesBeat(tool, null), entriesBeat(tool, running)];
  assert.equal(new Set(beats).size, beats.length, `每一件都变：${beats.join(' | ')}`);
});

test('重试照会话状态的 doing.retrying：什么时候再试写成毫秒，没写的不带；模型没有响应的标出来、原话不动', () => {
  const doing = { what: 'retrying', attempt: 2, limit: 5, message: '429 Too Many Requests', at: '2026-10-10T04:02:05.000Z' };
  assert.deepEqual(statusRetry({ doing }), { attempt: 2, limit: 5, message: '429 Too Many Requests', failover: false, stalled: false, due: Date.parse(doing.at) });
  assert.deepEqual(statusRetry({ doing: { ...doing, failover: true, at: undefined } }), { attempt: 2, limit: 5, message: '429 Too Many Requests', failover: true, stalled: false });
  assert.deepEqual(statusRetry({ doing: { ...doing, class: 'stalled', message: 'idle 180s', at: undefined } }), { attempt: 2, limit: 5, message: 'idle 180s', failover: false, stalled: true });
  assert.equal(statusRetry({ doing: { what: 'replying' } }), null);
  assert.equal(statusRetry(null), null);
});

test('用时扣掉等你的那几段：正在等停在开始等的那一刻，答完从停住的地方接着走（2026-11-12 项目主人）', () => {
  assert.equal(ranMs(1000, 11_000), 10_000);
  assert.equal(ranMs(1000, 11_000, 0, 5000), 4000);
  assert.equal(ranMs(1000, 13_000, 6000), 6000);
  assert.equal(ranMs(1000, 20_000, 6000, 15_000), 8000);
  assert.equal(ranMs(5000, 1000), 0);
  assert.equal(ranMs(1000, 5000, 0, 9000), 4000);
});
