// @ts-check
//! 跑命令的那一条怎么画（`src/ui/shell.js`；2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」）：跑着时露最后几行、转圈写
//! 「运行中」；跑完照结果画，退出码 0 暗字、非 0 红字；长的中间写省了几行。输入框里 `!` 打头的走 `shell: true`、带附件的不发
//! （`src/ui/composer-shell.js`）。用假的节点，只认 `h`、`icon` 用到的几样。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';

loadRes();

class FakeNode {
  constructor(text = '', tag = '') {
    this.tag = tag;
    /** @type {FakeNode[]} */
    this.children = [];
    this.text = text;
    this.hidden = false;
    this.isConnected = true;
    /** @type {Record<string, string>} */
    this.attrs = {};
    const classes = new Set();
    this.classes = classes;
    this.classList = {
      add: (/** @type {string} */ c) => classes.add(c),
      remove: (/** @type {string} */ c) => classes.delete(c),
      contains: (/** @type {string} */ c) => classes.has(c),
      toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)),
    };
    this.style = {};
    this.dataset = {};
  }
  set className(v) { for (const c of String(v).split(' ').filter(Boolean)) this.classList.add(c); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this.text = String(v); }
  /** @param {any[]} kids */
  append(...kids) { for (const k of kids) this.children.push(typeof k === 'string' ? new FakeNode(k) : k); }
  replaceChildren() { this.children = []; }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) { this.attrs[k] = v; if (k === 'class') this.className = v; }
  addEventListener() {}
  /** 照类名找第一个 @param {string} cls @returns {FakeNode|null} */
  find(cls) {
    if (this.classes.has(cls)) return this;
    for (const c of this.children) { const got = c.find(cls); if (got) return got; }
    return null;
  }
}
Object.assign(globalThis, {
  Node: FakeNode,
  document: { createElement: (/** @type {string} */ tag) => new FakeNode('', tag), createElementNS: () => new FakeNode('', 'svg'), createTextNode: (/** @type {string} */ s) => new FakeNode(s) },
  matchMedia: () => ({ matches: false }),
});

const { shellNode, stopShell } = await import('../src/ui/shell.js');
const { submitShell, syncShellTag } = await import('../src/ui/composer-shell.js');
const { shellOf } = await import('../src/model/shell.js');

/** 一条跑命令的 @param {string} text @param {any} shell */
const item = (text, shell, seq = 7) => ({ key: `m${seq}`, seq, text, shell: /** @type {any} */ (shellOf(shell)) });
const noop = () => {};
const on = (/** @type {any} */ extra = {}) => /** @type {any} */ ({ copy: noop, edit: noop, copyTurn: noop, redo: noop, openJobs: noop, openSession: noop, ...extra });
const media = /** @type {any} */ ({ session: 's1', lightbox: () => null });

test('跑完：`! 命令` 一行、输出、「退出码 0 · 1.2s」暗字；非 0、信号、超时红字；没有编辑按钮', () => {
  const node = /** @type {any} */ (shellNode(item('ls -la', { exit: 0, text: 'a\nb\n', duration_ms: 1200 }), on(), media));
  assert.ok(node.classes.has('user-message') && node.classes.has('is-shell'), '同你的话的位置');
  assert.ok(node.find('user-bubble'), '同你的话的气泡');
  assert.equal(node.find('user-shell-command').textContent, '! ls -la');
  assert.equal(node.find('user-shell-output').textContent, 'a\nb');
  const status = node.find('user-shell-status');
  assert.equal(status.textContent, '退出码 0 · 1.2s');
  assert.ok(status.classes.has('tone-dim'));
  assert.equal(node.find('is-edit'), null, '跑命令的没有编辑');
  for (const shell of [{ exit: 1, duration_ms: 10 }, { signal: 9 }, { reason: 'timed_out' }]) {
    const st = /** @type {any} */ (shellNode(item('x', shell), on(), media)).find('user-shell-status');
    assert.ok(st.classes.has('tone-error'), JSON.stringify(shell));
  }
  for (const shell of [{ reason: 'interrupted' }, { reason: 'aborted' }]) {
    const st = /** @type {any} */ (shellNode(item('x', shell), on(), media)).find('user-shell-status');
    assert.ok(st.classes.has('tone-dim'), JSON.stringify(shell));
  }
});

test('跑完的长输出：头尾各 10 行，中间一行「已省略 N 行」；没有输出的那一块藏起来', () => {
  const text = Array.from({ length: 30 }, (_, i) => `l${i + 1}`).join('\n');
  const out = /** @type {any} */ (shellNode(item('seq 30', { exit: 0, text }), on(), media)).find('user-shell-output');
  assert.equal(out.find('user-shell-omitted').textContent, '已省略 10 行');
  assert.ok(out.textContent.startsWith('l1\n'));
  assert.ok(out.textContent.endsWith('\nl30'));
  const empty = /** @type {any} */ (shellNode(item('true', { exit: 0, text: '' }), on(), media)).find('user-shell-output');
  assert.equal(empty.hidden, true);
});

test('跑着：转圈「运行中」，照 shell.output 读到的露最后几行（洗过）；停了不再读', async () => {
  /** @type {any[]} */
  const asked = [];
  /** @type {(v: any) => void} */
  let later = () => {};
  const shellOutput = (/** @type {any[]} */ ...args) => {
    asked.push(args);
    if (asked.length === 1) return Promise.resolve({ output: 'one\n\x1b[1mtwo\x1b[0m\n', lines: 2, running: true, size: 12 });
    return new Promise((resolve) => { later = resolve; });
  };
  const node = /** @type {any} */ (shellNode(item('make', { running: true }), on({ shellOutput }), media));
  const status = node.find('user-shell-status');
  assert.ok(status.classes.has('is-running'));
  assert.equal(status.textContent, '运行中');
  assert.ok(status.find('is-spin'), '转圈');
  const out = node.find('user-shell-output');
  assert.equal(out.hidden, true, '还没读到字的不占地方');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked[0], ['s1', 7, undefined, true], '头一次读最后几行（会话、那一条的序号）');
  assert.deepEqual(asked[1], ['s1', 7, 12, true], '之后带 after、wait');
  assert.equal(out.hidden, false);
  assert.equal(out.textContent, 'one\ntwo');
  stopShell(node);
  later({ output: 'three\n', more: false, running: true, size: 18 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(out.textContent, 'one\ntwo', '停了以后回来的丢掉');
  assert.equal(asked.length, 2);
});

test('同一条命令连着画三遍（重开页面时对话区会重画好几遍）：只发一次读最后几行、之后只有一条接着读的链，字画在最新的节点上', async () => {
  /** @type {any[]} */
  const asked = [];
  /** @type {Array<(v: any) => void>} */
  const pending = [];
  const shellOutput = (/** @type {any[]} */ ...args) => {
    asked.push(args);
    return new Promise((resolve) => { pending.push(resolve); });
  };
  const it = item('for i in 1 2 3; do echo $i; sleep 1; done', { running: true }, 21);
  const actions = on({ shellOutput });
  // 照对话区换块的先后：先造新节点，再停换掉的那一个，旧的从页面上拿掉
  /** @type {any[]} */
  const nodes = [];
  for (let i = 0; i < 3; i++) {
    const node = /** @type {any} */ (shellNode(it, actions, media));
    const old = nodes.at(-1);
    if (old) {
      stopShell(old);
      old.isConnected = false;
    }
    nodes.push(node);
  }
  assert.deepEqual(asked, [['s1', 21, undefined, true]], '三遍只发了一次读最后几行');
  pending.shift()?.({ output: 'line 1\nline 2\n', lines: 2, running: true, size: 14 });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked.slice(1), [['s1', 21, 14, true]], '之后只有一条带 after 的');
  const latest = nodes[2].find('user-shell-output');
  assert.equal(latest.textContent, 'line 1\nline 2', '读到的画在最新的节点上');
  assert.equal(latest.hidden, false);
  // 再画一遍（第四个节点）：接过来时当场画上读到过的字，不另发
  const fourth = /** @type {any} */ (shellNode(it, actions, media));
  stopShell(nodes[2]);
  nodes[2].isConnected = false;
  assert.equal(fourth.find('user-shell-output').textContent, 'line 1\nline 2');
  assert.equal(asked.length, 2);
  pending.shift()?.({ output: 'line 3\n', more: false, running: false, size: 21 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fourth.find('user-shell-output').textContent, 'line 1\nline 2\nline 3');
  assert.equal(asked.length, 2, '跑完了不再读');
  stopShell(fourth);
});

test('停掉最新的那一个（这一条跑完了、换了会话）：那一路停下，挂着的回来丢掉；之后再画同一条重新开一路', async () => {
  /** @type {any[]} */
  const asked = [];
  /** @type {Array<(v: any) => void>} */
  const pending = [];
  const shellOutput = (/** @type {any[]} */ ...args) => {
    asked.push(args);
    return new Promise((resolve) => { pending.push(resolve); });
  };
  const it = item('sleep 9', { running: true }, 22);
  const first = /** @type {any} */ (shellNode(it, on({ shellOutput }), media));
  stopShell(first);
  pending.shift()?.({ output: 'late\n', lines: 1, running: true, size: 5 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(first.find('user-shell-output').hidden, true, '停了以后回来的丢掉');
  assert.equal(asked.length, 1);
  shellNode(it, on({ shellOutput }), media);
  assert.deepEqual(asked.at(-1), ['s1', 22, undefined, true], '重新开一路：读最后几行');
});

test('跑着、但没有读的回调（旧的整页）、先画的那一句（没有序号）：只转圈，不读', () => {
  let calls = 0;
  const shellOutput = () => { calls += 1; return new Promise(() => {}); };
  shellNode(item('make', { running: true }), on(), media);
  shellNode({ ...item('make', { running: true }), key: 'echo', seq: Number.MAX_SAFE_INTEGER }, on({ shellOutput }), media);
  assert.equal(calls, 0);
});

/** 假的输入框 @param {string} value @param {{attached?: boolean, ok?: boolean}} [o] */
function box(value, o = {}) {
  /** @type {any[]} */
  const sent = [];
  /** @type {string[]} */
  const said = [];
  /** @type {string[]} */
  const remembered = [];
  const b = {
    input: { value },
    blocks: new Map([['[a.rs]', "'/w/a.rs'"]]),
    payload: () => [{ has: () => !!o.attached }],
    say: (/** @type {string} */ s) => said.push(s),
    set: (/** @type {string} */ s) => { b.input.value = s; },
    remember: (/** @type {string} */ s) => remembered.push(s),
    on: { send: async (/** @type {string} */ text, /** @type {any} */ extra) => { sent.push([text, extra]); return o.ok !== false; } },
  };
  return { b, sent, said, remembered };
}

test('输入框：`!` 打头的回车发 shell: true（去掉 `!` 和空白，文件块换回路径），历史记原样；不是的照说话往下走', async () => {
  const x = box('! cat [a.rs]');
  assert.equal(await submitShell(x.b, x.b.input.value), true);
  assert.deepEqual(x.sent, [["cat '/w/a.rs'", { shell: true }]]);
  assert.equal(x.b.input.value, '');
  assert.deepEqual(x.remembered, ['! cat [a.rs]']);
  const talk = box('你好');
  assert.equal(await submitShell(talk.b, talk.b.input.value), false);
  assert.equal(talk.sent.length, 0);
});

test('输入框：带附件的不发，说「跑命令不能带附件」，字留在框里；只有 `!` 的提示输入命令；拒了的字放回去', async () => {
  const x = box('!ls', { attached: true });
  await submitShell(x.b, x.b.input.value);
  assert.equal(x.sent.length, 0);
  assert.deepEqual(x.said, ['跑命令不能带附件']);
  assert.equal(x.b.input.value, '!ls');
  const bare = box('!  ');
  await submitShell(bare.b, bare.b.input.value);
  assert.equal(bare.sent.length, 0);
  assert.deepEqual(bare.said, ['输入要跑的命令']);
  const refused = box('!ls', { ok: false });
  await submitShell(refused.b, refused.b.input.value);
  assert.equal(refused.b.input.value, '!ls');
});

test('输入框：头一个字是 `!` 时整个框打 is-shell、露小标签（没写命令写「输入要跑的命令」，写了写「回车运行命令」）', () => {
  const c = { box: /** @type {any} */ (new FakeNode()), shellTag: /** @type {any} */ (new FakeNode()), input: { value: '!' } };
  syncShellTag(/** @type {any} */ (c));
  assert.ok(c.box.classes.has('is-shell'));
  assert.equal(c.shellTag.hidden, false);
  assert.equal(c.shellTag.textContent, '输入要跑的命令');
  c.input.value = '!ls';
  syncShellTag(/** @type {any} */ (c));
  assert.equal(c.shellTag.textContent, '回车运行命令');
  c.input.value = 'ls';
  syncShellTag(/** @type {any} */ (c));
  assert.ok(!c.box.classes.has('is-shell'));
  assert.equal(c.shellTag.hidden, true);
});
