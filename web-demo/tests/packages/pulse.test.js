// @ts-check
//! 运行状态行（蓝图 `web.md`「运行状态行」，照 `tui.md`「运行状态行和排队的消息」第 1–3 条和 TUI 演示 `pulse/tests.rs`、
//! `ui/status.rs` 的测试）：一阵事件忙完再换词、没停够等停够、没有事件到点也换、按跑了多久分档、新的一轮从头挑；
//! 点跟着流光轮换；最宽的词；什么算出了事。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Pulse, dotCount, entriesBeat, statusRetry, localWords, retryLine, ranMs, withOwn, ownWords } from '../../packages/pulse/model.js';
import { local } from '../../src/lib/text.js';

/** 这个包的设置项的出厂值 */
const config = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('../../packages/pulse/manifest.json', import.meta.url), 'utf8')).settings).map(([k, s]) => [k, s.default]));


/** 出厂的词库照中文、日文挑出来的 */
const zh = localWords(config.words, (v) => local(v, { code: 'zh', fallback: 'zh' }));
const ja = localWords(config.words, (v) => local(v, { code: 'ja', fallback: 'zh' }));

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

test('算一件事的只有这几样（照 TUI）：多了一条（开了新的一步、落了盘）、一条收全了、会话状态换了正在做的；接着写字不算', () => {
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

test('重试照会话状态的 doing.retrying：第几次、上限、原话、换端点没有、什么时候再试；不在重试的是 null', () => {
  const doing = { what: 'retrying', attempt: 2, limit: 5, message: '429 Too Many Requests', at: '2026-10-10T04:02:05.000Z' };
  assert.deepEqual(statusRetry({ doing }, 7), { turn: 7, attempt: 2, limit: 5, message: '429 Too Many Requests', failover: false, due: Date.parse(doing.at) });
  assert.deepEqual(statusRetry({ doing: { ...doing, failover: true, at: undefined } }, 7), { turn: 7, attempt: 2, limit: 5, message: '429 Too Many Requests', failover: true });
  assert.equal(statusRetry({ doing: { what: 'replying' } }, 7), null);
  // 模型没有响应（核心 YC-3 的 stalled，W-1138）：照传进来的那一句包原话；别的分类不动
  const stalled = (m) => (m ? `模型没有响应：${m}` : '模型没有响应');
  assert.equal(statusRetry({ doing: { ...doing, class: 'stalled', message: 'idle 180s' } }, 7, stalled).message, '模型没有响应：idle 180s');
  assert.equal(statusRetry({ doing: { ...doing, class: 'stalled', message: '' } }, 7, stalled).message, '模型没有响应');
  assert.equal(statusRetry({ doing: { ...doing, class: 'rate_limited' } }, 7, stalled).message, '429 Too Many Requests');
  assert.equal(statusRetry(null, 7), null);
});

test('词库照 TUI 的原样：三档，停 12–20 秒，安静 2 秒，没事件 30–45 秒', () => {
  assert.deepEqual(config.words.dwell_ms, [12000, 20000]);
  assert.equal(config.words.quiet_ms, 2000);
  assert.deepEqual(config.words.idle_ms, [30000, 45000]);
  assert.deepEqual(config.words.tiers.map((t) => t.after), [0, 30, 90]);
  assert.equal(zh.tiers[0].words[0], '深度求索');
});

test('词库每一档按语言写：日文照 TUI 的原样；个人改成只写一串的照旧能用（蓝图「界面语言」）', () => {
  assert.equal(ja.tiers[0].words[0], '深く探索中');
  assert.deepEqual(ja.tiers.map((t) => t.after), [0, 30, 90]);
  const old = { ...WORDS, tiers: [{ after: 0, words: ['一串'] }] };
  assert.deepEqual(localWords(old, (v) => local(v, { code: 'ja', fallback: 'zh' })).tiers[0].words, ['一串']);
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
  const manifest = JSON.parse(readFileSync(new URL('../../packages/pulse/manifest.json', import.meta.url), 'utf8'));
  assert.equal(local(manifest.text, { code: 'zh', fallback: 'zh' }).retry_wait, ' · {wait} 后重试 {attempt}/{limit}：{message}');
  assert.ok(manifest.text.ja.retry_wait.includes('{wait}'));
});

test('用时扣掉等你的那几段：正在等停在开始等的那一刻，答完从停住的地方接着走（2026-11-12 项目主人）', () => {
  // 没等过：现在 − 开始
  assert.equal(ranMs(1000, 11_000), 10_000);
  // 跑了 4 秒开始等，又过了 6 秒还在等：停在 4 秒
  assert.equal(ranMs(1000, 11_000, 0, 5000), 4000);
  // 等了 6 秒答完，又跑了 2 秒：6 秒
  assert.equal(ranMs(1000, 13_000, 6000), 6000);
  // 等完过一次、又在等：两段都扣
  assert.equal(ranMs(1000, 20_000, 6000, 15_000), 8000);
  // 时钟歪了也不写负数；等的起点晚于现在的当没在等
  assert.equal(ranMs(5000, 1000), 0);
  assert.equal(ranMs(1000, 5000, 0, 9000), 4000);
});

test('自定义词接在每一档出厂词后面，不分档；只用自定义词时每一档只有它们，一个都没写的照旧（2026-12-10 主人）', () => {
  const both = withOwn(WORDS, { words: ['自加'], only: false });
  assert.deepEqual(both.tiers.map((t) => t.words), [['甲', '乙', '丙', '自加'], ['久一', '久二', '自加']]);
  const only = withOwn(WORDS, { words: ['自一', '自二'], only: true });
  assert.deepEqual(only.tiers.map((t) => t.words), [['自一', '自二'], ['自一', '自二']]);
  assert.equal(withOwn(WORDS, { words: [], only: true }), WORDS, '一个都没写：照出厂');
  assert.deepEqual(WORDS.tiers[0].words, ['甲', '乙', '丙'], '出厂的那份不动');
  // 挑得到：跑很多轮，第一个词里有自定义的
  const seen = new Set();
  const p = new Pulse(seeded(3));
  for (let i = 0; i < 200; i++) seen.add(p.word({ id: `S:${i}`, start: T0 }, 0, T0, only));
  assert.deepEqual([...seen].sort(), ['自一', '自二']);
});

test('读自定义词：空的、全是空白的不算，两头空白去掉；读不到的是一个都没加', () => {
  assert.deepEqual(ownWords({ items: { 'web.status_words': { value: [' 自一 ', '', '  ', '自二', 3] }, 'web.status_words_only': { value: true } } }), { words: ['自一', '自二'], only: true });
  assert.deepEqual(ownWords({ items: {} }), { words: [], only: false });
  assert.deepEqual(ownWords(null), { words: [], only: false });
});

test('出厂词库和终端的 pulse.json 一样：2026-12-10 新加的中文词在，英文、日文照原样', () => {
  const tiers = zh.tiers.map((t) => t.words);
  assert.ok(tiers[0].includes('上下求索') && tiers[0].includes('Ciallo～(∠・ω< )⌒☆'));
  assert.ok(tiers[1].includes('山重水复') && tiers[2].includes('恍然大悟'));
  assert.deepEqual(ja.tiers[0].words.length, 7, '日文没加');
});
