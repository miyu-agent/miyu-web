// @ts-check
//! 运行状态行（蓝图 `web.md`「运行状态行」，照 `tui.md`「运行状态行和排队的消息」第 1–3 条和 TUI 演示 `pulse/tests.rs`、
//! `ui/status.rs` 的测试）：一阵事件忙完再换词、没停够等停够、没有事件到点也换、按跑了多久分档、新的一轮从头挑；
//! 点跟着流光轮换；词是空的只画点、用时；照公开事件 `status.changed` 画（词由核心给，包里不带词库）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Pulse, dotCount, retryLine, lineState } from '../../packages/pulse/model.js';
import { local } from '../../src/lib/text.js';

const manifest = JSON.parse(readFileSync(new URL('../../packages/pulse/manifest.json', import.meta.url), 'utf8'));
/** 这个包的设置项的出厂值 */
const config = Object.fromEntries(Object.entries(manifest.settings).map(([k, s]) => [k, s.default]));

/** 范围的两头一样：测试里停多久是定的。 */
const WORDS = {
  dwell_ms: [12_000, 12_000],
  quiet_ms: 2000,
  idle_ms: [30_000, 30_000],
  tiers: [
    { after: 0, words: ['甲', '乙', '丙'] },
    { after: 60, words: ['久一', '久二'] },
  ],
};

/** 定死的随机数：一个小的线性同余，同样的种子出同样的一串。 */
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const T0 = 1_000_000;
const TURN = { id: 'S:3', start: T0 };

test('一阵事件：安静下来、这个词停够了才换，换的不是刚才那个', () => {
  const p = new Pulse(seeded(7));
  const first = p.word(TURN, 0, T0, WORDS);
  for (const [ms, beat] of [[300, 1], [900, 2], [1500, 3], [3000, 4]]) {
    assert.equal(p.word(TURN, beat, T0 + ms, WORDS), first, '事件还在来，不换');
  }
  assert.equal(p.word(TURN, 4, T0 + 5000, WORDS), first, '安静了 2 秒，但这个词才停了 5 秒：等');
  const next = p.word(TURN, 4, T0 + 12_000, WORDS);
  assert.notEqual(next, first, '停够了：换');
  assert.equal(p.shown, T0 + 12_000, '换上的时刻：流光从头扫');
  assert.equal(p.word(TURN, 4, T0 + 25_000, WORDS), next, '没有新事件、没到 30 秒：不换');
});

test('事件一直不停不闪：到了没事件时的时长才兜底换一个', () => {
  const p = new Pulse(seeded(7));
  const first = p.word(TURN, 0, T0, WORDS);
  for (let n = 1; n < 58; n++) assert.equal(p.word(TURN, n, T0 + n * 500, WORDS), first);
  assert.notEqual(p.word(TURN, 60, T0 + 30_000, WORDS), first);
});

test('按这一轮跑了多久分档；新的一轮回到第一档', () => {
  const p = new Pulse(seeded(7));
  p.word(TURN, 0, T0, WORDS);
  assert.ok(['久一', '久二'].includes(p.word(TURN, 0, T0 + 61_000, WORDS)), '跑过 60 秒：停够了就换到下一档');
  const next = { id: 'S:9', start: T0 + 70_000 };
  assert.ok(['甲', '乙', '丙'].includes(p.word(next, 0, T0 + 70_000, WORDS)), '新的一轮回到第一档');
});

test('只有一个词的档：照旧挑它，不卡住', () => {
  const p = new Pulse(seeded(3));
  const one = { ...WORDS, tiers: [{ after: 0, words: ['独'] }] };
  assert.equal(p.word(TURN, 0, T0, one), '独');
  assert.equal(p.word(TURN, 0, T0 + 40_000, one), '独');
});

test('停多久在范围里随机定：两头都取得到', () => {
  const p = new Pulse(() => 0.999_999);
  const w = { ...WORDS, dwell_ms: [12_000, 20_000] };
  const first = p.word(TURN, 0, T0, w);
  p.word(TURN, 1, T0 + 100, w);
  assert.equal(p.word(TURN, 1, T0 + 19_999, w), first, '取到上头：20 秒以前不换');
  assert.notEqual(p.word(TURN, 1, T0 + 20_000, w), first);
});

test('点跟着流光轮换：一趟亮光轮一圈，一个点停 1 秒', () => {
  const { sweep_seconds: sweep } = config;
  const { dot_count: count } = config;
  assert.equal(dotCount(0, sweep, count), 1);
  assert.equal(dotCount(sweep / 3 + 0.01, sweep, count), 2);
  assert.equal(dotCount((sweep * 2) / 3 + 0.01, sweep, count), 3);
  assert.equal(dotCount(sweep - 0.001, sweep, count), 3);
  assert.equal(dotCount(sweep + 0.01, sweep, count), 1);
  assert.equal(dotCount(5, 0, count), 1, '扫一趟是 0 秒的当没有');
});

test('重试那一截：还在等的写还要等多久（一秒走一格）；等到了写在重试；换端点当场再来的照旧', () => {
  const r = { attempt: 1, limit: 5, message: 'HTTP 524:\n error code: 524', due: 10_000 };
  assert.deepEqual(retryLine(r, 6_500), { key: 'retry_wait', fields: { attempt: 1, limit: 5, message: 'HTTP 524: error code: 524', wait: '4s' } });
  assert.deepEqual(retryLine(r, 9_001).fields.wait, '1s');
  assert.deepEqual(retryLine({ ...r, due: 80_000 }, 0).fields.wait, '1m 20s');
  assert.deepEqual(retryLine(r, 10_000), { key: 'retry', fields: { attempt: 1, limit: 5, message: 'HTTP 524: error code: 524' } });
  assert.equal(retryLine({ ...r, failover: true }, 0).key, 'retry_failover');
  assert.equal(retryLine({ ...r, due: undefined }, 0).key, 'retry', '不知道等多久的：照旧');
  assert.equal(retryLine(null, 0), null);
  assert.equal(local(manifest.text, { code: 'zh', fallback: 'zh' }).retry_wait, ' · {wait} 后重试 {attempt}/{limit}：{message}');
  assert.ok(manifest.text.ja.retry_wait.includes('{wait}'));
});


test('词是空的（旧核心拿不到是 null、一档里一个词都没有）：词那一格空着，点、用时照画（换上的时刻只定一次，点照它轮）', () => {
  const p = new Pulse(seeded(7));
  assert.equal(p.word(TURN, 0, T0, null), '');
  assert.equal(p.shown, T0, '这一轮一开始定下：流光、点从这一刻起');
  assert.equal(p.word(TURN, 1, T0 + 5000, null), '');
  assert.equal(p.word(TURN, 2, T0 + 40_000, null), '');
  assert.equal(p.shown, T0, '没有词：不来回换节点，点接着轮');
  const empty = { ...WORDS, tiers: [{ after: 0, words: [] }, { after: 60, words: ['久一'] }] };
  const q = new Pulse(seeded(7));
  assert.equal(q.word(TURN, 0, T0, empty), '');
  assert.equal(q.word(TURN, 0, T0 + 1000, empty), '');
  assert.equal(q.shown, T0, '空的一档：同样只画点');
  assert.equal(q.word(TURN, 0, T0 + 61_000, empty), '久一', '跑到有词的那一档：照常挑');
  assert.equal(q.shown, T0 + 61_000, '换上词：流光从头扫');
  // 新的一轮又没词：从这一轮开始的时刻重来
  const next = { id: 'S:9', start: T0 + 70_000 };
  assert.equal(p.word(next, 0, T0 + 70_000, null), '');
  assert.equal(p.shown, T0 + 70_000);
  // 这一轮中途核心交来了词（推来的）：当场挑一个
  assert.ok(['甲', '乙', '丙'].includes(p.word(next, 0, T0 + 71_000, WORDS)));
});

/** 公开事件 `status.changed` 交的一份（蓝图「运行状态行」第 1c 条） */
const status = (over = {}) => ({
  session: 's-1', turn: 3, start: T0, waited_ms: 0, waiting_since: null, waiting: null, retry: null, compacting: false,
  beat: '2|1|thinking|b1', queued: [{ seq: 7, text: '再看看', own: true }], words: WORDS, elapsed: () => 4200, ...over,
});
const tt = (/** @type {string} */ key, /** @type {any} */ fields) => `${key}${fields ? JSON.stringify(fields) : ''}`;

test('照 status.changed 画：没在回答不写；压缩时写「正在压缩上下文」并保留排队消息；等批准空着占位；等回答写「等待回答」；模型没有响应的重试包上原话', () => {
  assert.equal(lineState(null, tt), null);
  const compact = lineState(status({ compacting: true, queued: [{ seq: 9, text: '先排着', own: true }] }), tt);
  assert.ok(compact, '压缩时不把状态行和排队消息一起藏掉');
  assert.equal(compact?.compacting, 'compacting', '压缩时写压缩状态文案');
  assert.deepEqual(compact?.queued, [{ seq: 9, text: '先排着', own: true }], '压缩时排队消息照样留着');
  const s = lineState(status(), tt);
  assert.equal(s?.id, 's-1:3');
  assert.equal(s?.start, T0);
  assert.equal(s?.beat, '2|1|thinking|b1');
  assert.deepEqual(s?.queued, [{ seq: 7, text: '再看看', own: true }]);
  assert.equal(s?.words, WORDS);
  assert.equal(s?.elapsed(T0), 4200, '用时照事件的 elapsed');
  assert.equal(s?.waiting, null);
  assert.equal(s?.compacting, null);
  assert.equal(lineState(status({ waiting: 'approve' }), tt)?.waiting, '', '等批准：空着、照样占着地方');
  assert.equal(lineState(status({ waiting: 'ask' }), tt)?.waiting, 'waiting_ask');
  const retry = { attempt: 2, limit: 5, message: 'idle 180s', failover: false, stalled: true };
  assert.equal(lineState(status({ retry }), tt)?.retry?.message, 'stalled_with{"message":"idle 180s"}');
  assert.equal(lineState(status({ retry: { ...retry, message: '' } }), tt)?.retry?.message, 'stalled');
  assert.equal(lineState(status({ retry: { ...retry, stalled: false } }), tt)?.retry?.message, 'idle 180s');
  assert.equal(lineState(status({ words: null }), tt)?.words, null, '旧核心：词那一格空着');
});

test('包里不带词库：没有设置项 words、不问核心，只听内核的 status.changed', () => {
  assert.ok(!('words' in manifest.settings), '词由核心给');
  assert.ok(!manifest.inject.some((/** @type {string} */ s) => s.startsWith('core')), '不再自己问核心');
  assert.ok(!JSON.stringify(manifest).includes('status_words'));
  const index = readFileSync(new URL('../../packages/pulse/index.js', import.meta.url), 'utf8');
  assert.match(index, /ctx\.on\('status\.changed'/);
  assert.doesNotMatch(index, /view\.changed|config\.get|status\.words/);
});
