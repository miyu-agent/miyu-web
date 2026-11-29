// @ts-check
//! 会话的先后、打开页面时进哪个会话（蓝图 `web.md`「左栏」「连核心」第 4 条）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, byActivity, startupSession, openAtStart, timeGroup, byTime } from '../src/model/session.js';


test('先后：置顶的在最前，别的照人最后一次发话从近到远；没人说过话的照开的时刻（编号里的时间），不照最近活动', () => {
  // 编号里的时间：前 12 位十六进制是毫秒
  const id = (ms) => `${ms.toString(16).padStart(12, '0').replace(/^(.{8})(.{4})$/, '$1-$2')}-7000-8000-000000000000`;
  const rows = [
    { session: id(1000), pinned: false, spoken: 9000, active: 9000 },
    { session: id(2000), pinned: false, spoken: null, active: 99000 },
    { session: id(3000), pinned: true, spoken: 4000, active: 4000 },
    { session: id(5000), pinned: false, spoken: null, active: null },
    { session: id(6000), pinned: true, spoken: 8000, active: 8000 },
  ];
  assert.deepEqual(rank(rows).map((r) => r.session), [id(6000), id(3000), id(1000), id(5000), id(2000)]);
  // 打开页面进哪个会话、删了正在看的切到哪个照最近活动，置顶不参与（`byActivity`，同终端 `switch::recent`）
  assert.deepEqual(byActivity(rows), [id(2000), id(1000), id(6000), id(5000), id(3000)]);
});

const RECENT = { items: { 'ui.startup': { value: 'recent', origin: { layer: 'system' } } } };

test('打开页面时进哪个会话：ui.startup 是 recent 的进最近活动的那个，new、读不出来的（核心旧、没有这一项）是新会话', () => {
  const rows = [{ session: 'a', active: 1000 }, { session: 'b', active: 2000 }];
  assert.equal(startupSession(RECENT, rows), 'b', '会话表的先后不要求，自己照最近活动挑');
  assert.equal(startupSession(RECENT, []), null, '一个会话都没有的是新会话');
  assert.equal(startupSession({ items: { 'ui.startup': { value: 'new' } } }, rows), null);
  assert.equal(startupSession(null, rows), null, '读不出来（拒了）的照出厂的 new');
  assert.equal(startupSession({ items: {} }, rows), null);
});

test('打开页面进最近的会话：置顶的旧会话不顶掉最后用的那个（2026-11-26 用户报，同终端）', () => {
  // 左栏的先后：置顶的在最前
  const rows = rank([
    { session: 'pinned-old', pinned: true, active: 1000, spoken: 1000 },
    { session: 'latest', pinned: false, active: 9000, spoken: 9000 },
  ]);
  assert.equal(rows[0].session, 'pinned-old', '左栏照旧把置顶的排最前');
  assert.equal(startupSession(RECENT, rows), 'latest');
});

/** 照 `App.mount` 的样子跑一遍 `openAtStart`：交回开了哪些会话。 @param {() => Promise<any>} ask @param {() => boolean} [idle] */
async function startWith(ask, idle = () => true) {
  /** @type {string[]} */
  const opened = [];
  const rows = [{ session: 'pinned-old', pinned: true, active: 1000 }, { session: 'latest', active: 9000 }];
  await openAtStart({ ask, rows: () => rows, idle, open: (id) => opened.push(id) });
  return opened;
}

test('打开页面以后换到哪个会话（App.mount）：recent 换到最近活动的；new、读不出来、被拒的不换；回应到之前人动了的不换', async () => {
  assert.deepEqual(await startWith(async () => RECENT), ['latest'], '置顶的旧会话不算最近');
  assert.deepEqual(await startWith(async () => ({ items: { 'ui.startup': { value: 'new' } } })), []);
  assert.deepEqual(await startWith(async () => ({ items: {} })), [], '核心旧、没有这一项');
  assert.deepEqual(await startWith(() => Promise.reject(new Error('denied'))), [], '被拒了：照新会话，不报错');
  assert.deepEqual(await startWith(async () => RECENT, () => false), [], '人已经开了别的会话、打了字');
});

test('按时间分组：今天、昨天是最近，7 天、30 天以内各一组，更早的 30 天前；空组不出来，组里照原来的先后', () => {
  const now = new Date(2026, 9, 19, 14, 0).getTime();
  const at = (y, mo, d, h = 12) => new Date(y, mo, d, h).getTime();
  assert.equal(timeGroup(at(2026, 9, 19, 9), now), 'recent');
  assert.equal(timeGroup(at(2026, 9, 18, 1), now), 'recent', '昨天凌晨也是最近');
  assert.equal(timeGroup(at(2026, 9, 17, 23), now), 'week', '前天算近 7 天');
  assert.equal(timeGroup(at(2026, 9, 13), now), 'week');
  assert.equal(timeGroup(at(2026, 9, 12), now), 'month', '第 7 天起算近 30 天');
  assert.equal(timeGroup(at(2026, 8, 20), now), 'month');
  assert.equal(timeGroup(at(2026, 8, 19), now), 'older');
  const rows = [
    { session: 'a', active: at(2026, 9, 19) }, { session: 'b', active: at(2026, 9, 15) }, { session: 'c', active: at(2026, 9, 18) },
    { session: 'd', active: at(2026, 7, 1) },
  ];
  assert.deepEqual(byTime(rows, now).map((g) => [g.group, g.rows.map((r) => r.session)]), [['recent', ['a', 'c']], ['week', ['b']], ['older', ['d']]]);
  assert.deepEqual(byTime([], now), []);
});
