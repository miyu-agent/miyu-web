// @ts-check
//! 人用 `!` 跑的命令跑着时读输出（`src/ui/shell-live.js`；2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」）：头一次读最后几行，
//! 之后带 `after`、`wait` 接着读、不定时去问；`more` 的当场接着要；跑完、`unknown_shell`、旧核心（-32601）、节点不在了、`stop` 都停。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShellLive } from '../src/ui/shell-live.js';

/** 假的 `shell.output`：照先后交回写好的回应（是 Error 的抛出来），记下每次怎么问的 @param {any[]} answers */
function fakeRead(answers) {
  /** @type {Array<{after: number|undefined, wait: boolean}>} */
  const asked = [];
  const read = async (/** @type {number|undefined} */ after, /** @type {boolean} */ wait) => {
    asked.push({ after, wait });
    const a = answers.shift();
    if (a === undefined) throw Object.assign(new Error('没有这一份了'), { reason: 'unknown_shell' });
    if (a instanceof Error) throw a;
    return a;
  };
  return { read, asked };
}

test('头一次读最后几行，之后照 size 带 after、wait 接着读；跑完了不再读；露着的只留最后几行、洗过', async () => {
  const { read, asked } = fakeRead([
    { output: 'a\nb\n', lines: 2, running: true, size: 4, truncated: false },
    { output: '\x1b[32mc\x1b[0m\n10%\r', more: false, running: true, size: 20 },
    { output: '100%\n', more: false, running: false, size: 25 },
  ]);
  /** @type {string[]} */
  const drawn = [];
  const live = new ShellLive(read, (text) => drawn.push(text), 2);
  await live.start();
  assert.deepEqual(asked, [{ after: undefined, wait: true }, { after: 4, wait: true }, { after: 20, wait: true }]);
  assert.deepEqual(drawn, ['a\nb', 'c\n10%', 'c\n100%'], '只留最后 2 行；颜色去掉，进度条的回车跨了两段也照最后一段');
  assert.equal(live.done, true);
});

test('上一段后面还有没交的（more）：当场接着要，不等', async () => {
  const { read, asked } = fakeRead([
    { output: '', lines: 0, running: true, size: 0 },
    { output: 'x', more: true, running: true, size: 1 },
    { output: 'y', more: false, running: false, size: 2 },
  ]);
  await new ShellLive(read, () => {}, 12).start();
  assert.deepEqual(asked.map((a) => a.wait), [true, true, false]);
});

test('读到 unknown_shell（跑完删掉了）、-32601（旧核心）、回应没有 size：停下，不报错', async () => {
  for (const answers of [
    [Object.assign(new Error('unknown'), { reason: 'unknown_shell' })],
    [Object.assign(new Error('Method not found'), { code: -32601 })],
    [{ output: 'a\n', lines: 1, running: true }],
  ]) {
    const { read, asked } = fakeRead(answers);
    const live = new ShellLive(read, () => {}, 12);
    await live.start();
    assert.equal(live.done, true);
    assert.equal(asked.length, 1);
  }
});

test('停了（节点换掉、换了会话）：晾着的那一条回来丢掉，不画、不再读；节点不在页面上的同样停', async () => {
  /** @type {(v: any) => void} */
  let answer = () => {};
  let calls = 0;
  const read = () => { calls += 1; return new Promise((resolve) => { answer = resolve; }); };
  let drew = 0;
  const live = new ShellLive(read, () => { drew += 1; }, 12);
  const going = live.start();
  live.stop();
  answer({ output: 'late\n', lines: 1, running: true, size: 5 });
  await going;
  assert.equal(drew, 0);
  assert.equal(calls, 1);

  let here = true;
  const gone = new ShellLive(read, () => { drew += 1; }, 12, () => here);
  const p = gone.start();
  here = false;
  answer({ output: 'x\n', lines: 1, running: true, size: 2 });
  await p;
  assert.equal(drew, 0);
  assert.equal(calls, 2);
  assert.equal(gone.done, true);
});
