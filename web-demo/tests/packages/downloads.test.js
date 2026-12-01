// @ts-check
//! 下载队列（`packages/settings/downloads.js`，2026-12-01 主人：点了一个「安装」以后别的全灰了，要有个地方看正在下载的）：
//! 一件一件办、同一个不排两次、排着的能取消、进度照推来的记、没成的记原因、办完的看过一次右上角的按钮就收。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Downloads } from '../../packages/settings/downloads.js';

/** 一件手动放行的事：`go()` 让请求回来，`fail(err)` 让它拒 */
function job(/** @type {string} */ id, /** @type {any} */ extra = {}) {
  /** @type {(v: any) => void} */
  let go = () => {};
  /** @type {(e: any) => void} */
  let fail = () => {};
  const calls = { call: 0, settle: 0, done: 0 };
  return {
    calls,
    go: (/** @type {any} */ v) => go(v),
    fail: (/** @type {any} */ e) => fail(e),
    spec: {
      id, kind: /** @type {'install'} */ ('install'), name: `名字 ${id}`,
      call: () => { calls.call += 1; return new Promise((res, rej) => { go = res; fail = rej; }); },
      settle: () => { calls.settle += 1; },
      done: () => { calls.done += 1; },
      problem: (/** @type {any} */ e) => `原因：${e.message}`,
      ...extra,
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('一件一件办：装着一个的时候再点的排着队，前一个办完接着办下一个', async () => {
  const dl = new Downloads();
  const a = job('a');
  const b = job('b');
  assert.equal(dl.add(a.spec), true);
  assert.equal(dl.add(b.spec), true);
  assert.equal(dl.status('a'), 'running');
  assert.equal(dl.status('b'), 'queued');
  assert.equal(dl.count, 2);
  assert.equal(b.calls.call, 0, '排着的还没发请求');
  a.go({});
  await tick();
  assert.equal(a.calls.settle, 1);
  assert.equal(a.calls.done, 1);
  assert.equal(dl.status('a'), null);
  assert.equal(dl.status('b'), 'running');
  assert.equal(b.calls.call, 1);
  assert.equal(dl.just, 'a', '刚装好的那一个');
  b.go({});
  await tick();
  assert.equal(dl.active, false);
  assert.deepEqual(dl.finished.map((f) => [f.id, f.ok]), [['b', true], ['a', true]], '新的在前');
});

test('同一个编号在办、排着的不再排；排着的能取消，在办的取消不了', async () => {
  const dl = new Downloads();
  const a = job('a');
  const b = job('b');
  dl.add(a.spec);
  dl.add(b.spec);
  assert.equal(dl.add(job('a').spec), false);
  assert.equal(dl.add(job('b').spec), false);
  dl.cancel('b');
  assert.equal(dl.status('b'), null);
  dl.cancel('a');
  assert.equal(dl.status('a'), 'running');
  a.go({});
  await tick();
  assert.equal(b.calls.call, 0, '取消了的不办');
  assert.equal(dl.active, false);
});

test('进度只记在办的那一件，叫听的人「progress」；没在办的时候推来的不要', () => {
  const dl = new Downloads();
  /** @type {string[]} */
  const heard = [];
  dl.listen((what) => heard.push(what));
  assert.equal(dl.push('package.progress', { package: 'a', done: 1, total: 2 }), false);
  dl.add(job('a').spec);
  heard.length = 0;
  assert.equal(dl.push('package.progress', { package: 'dep', done: 5, total: 10 }), true);
  assert.deepEqual(dl.running?.progress, { package: 'dep', done: 5, total: 10 });
  assert.deepEqual(heard, ['progress']);
  assert.equal(dl.push('package.changed', {}), false, '别的推送不管');
});

test('没成的记原因（卡片下面写），不叫 done；重新排上就清掉原因', async () => {
  const dl = new Downloads();
  const a = job('a');
  dl.add(a.spec);
  a.fail(new Error('连不上'));
  await tick();
  assert.equal(dl.problems.a, '原因：连不上');
  assert.equal(a.calls.done, 0);
  assert.deepEqual(dl.finished[0], { id: 'a', kind: 'install', name: '名字 a', ok: false, why: '原因：连不上' });
  dl.add(job('a').spec);
  assert.equal(dl.problems.a, undefined);
});

test('办完的看过一次（弹窗开过）就不再让右上角的按钮留着；清除已完成清掉列表', async () => {
  const dl = new Downloads();
  const a = job('a');
  dl.add(a.spec);
  a.go({});
  await tick();
  assert.equal(dl.unseen, 1);
  dl.seen();
  assert.equal(dl.unseen, 0);
  assert.equal(dl.finished.length, 1, '看过的照旧列着');
  dl.clear();
  assert.equal(dl.finished.length, 0);
});
