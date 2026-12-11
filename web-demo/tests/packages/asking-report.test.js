// @ts-check
//! 提问答完留下的那一块怎么画（软件包 `asking` 的 `report.js`，蓝图 `web.md`「确认和提问」第 6 条）：2026-12-07 主人经 LiteMiyu 转来「提问，选择了
//! 回答之后显示的不是问题和回答」——原来一道一行「短名：回答」，问的那一整句没了。现在头一行「你回答了 N 个问题」，下面一问一答：问题原文、「→ 回答」。

import { test } from 'node:test';
import assert from 'node:assert/strict';

/** 假的节点：`h`、`icon` 用到的几样（建元素、接子节点、属性、类名） */
class FakeNode {
  constructor(text = '') {
    /** @type {FakeNode[]} */
    this.children = [];
    this.text = text;
    this.className = '';
  }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  /** @param {any[]} kids */
  append(...kids) { this.children.push(...kids); }
  replaceChildren() { this.children = []; }
  setAttribute() {}
  /** @type {Record<string, Function>} */
  get on() { return (this._on ??= {}); }
  /** @param {string} type @param {Function} fn */
  addEventListener(type, fn) { this.on[type] = fn; }
  get classList() {
    const self = this;
    const list = () => self.className.split(' ').filter(Boolean);
    return {
      contains: (/** @type {string} */ c) => list().includes(c),
      toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { self.className = [...list().filter((x) => x !== c), ...(on ? [c] : [])].join(' '); },
    };
  }
  /** 带这个类名的节点，照先后 @param {string} cls @returns {FakeNode[]} */
  all(cls) {
    const here = this.className.split(' ').includes(cls) ? [this] : [];
    return [...here, ...this.children.flatMap((c) => c.all(cls))];
  }
}
Object.assign(globalThis, {
  Node: FakeNode,
  document: {
    createElement: () => new FakeNode(),
    createElementNS: () => new FakeNode(),
    createTextNode: (/** @type {string} */ s) => new FakeNode(s),
  },
});

const { Reports } = await import('../../packages/asking/report.js');
const { reportOf } = await import('../../packages/asking/model.js');

const words = /** @type {Record<string, string>} */ ({
  answered_head: '你回答了 {n} 个问题', unanswered: '未回答', answered_who: ' · {who}', notes_line: '补充：{notes}',
});
const text = (/** @type {string} */ key, /** @type {Record<string, any>} */ fields = {}) =>
  (words[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(fields[k]));

test('答完留下的：头一行「你回答了 N 个问题」，下面一问一答（问题原文、回答，不带「→」），不写短名；自己写的几行照原样留着', () => {
  const long = '这条规则只对这个项目生效，还是写进全局配置，以后每个项目都照它办？';
  const asked = { seq: 1, kind: 'question.asked', body: { call_id: 'c1', questions: [
    { header: '规则范围', question: long, options: [{ label: '只这个项目' }, { label: '不写' }] },
    { header: '说明', question: '还有要说的吗？', options: [{ label: '没有' }] },
    { header: '提交', question: '要我顺手提交吗？', options: [{ label: '要' }] },
  ] } };
  const settle = { seq: 2, kind: 'question.answered', body: { call_id: 'c1', answers: [{ picked: ['不写'] }, { text: '第一行\n第二行\n' }, {}] } };
  const got = reportOf(settle, asked);
  const node = /** @type {any} */ (new Reports(text).node(got, false));
  assert.equal(node.all('asked-line')[0].textContent, '你回答了 3 个问题', '头一行数真的问题个数');
  assert.deepEqual(node.all('asked-question').map((/** @type {FakeNode} */ n) => n.textContent), [long, '还有要说的吗？', '要我顺手提交吗？'], '问题原文整句都在');
  assert.deepEqual(node.all('asked-reply').map((/** @type {FakeNode} */ n) => n.textContent), ['不写', '第一行\n第二行', '未回答'], '回答不带「→」（2026-12-11 主人看过草样），自己写的几行照原样分行');
  assert.ok(!node.textContent.includes('规则范围'), '不写短名');
  assert.equal(node.all('asked-pair').length, 3, '一问一块，几问之间的空行照 .asked-pair + .asked-pair 空');
});

test('头一行点一下收起、再点展开（2026-12-11 主人）；默认展开；收着的重画以后照旧收着，别的那一块不受影响', () => {
  const asked = { seq: 1, kind: 'question.asked', body: { call_id: 'c9', questions: [{ question: '哪一步？' }] } };
  const settle = { seq: 2, kind: 'question.answered', body: { call_id: 'c9', answers: [{ text: '开播' }] } };
  const reports = new Reports(text);
  const node = /** @type {any} */ (reports.node(reportOf(settle, asked), false, 'k1'));
  assert.ok(!node.classList.contains('is-folded'), '默认展开');
  const head = node.all('asked-head')[0];
  head.on.click();
  assert.ok(node.classList.contains('is-folded'), '点了收起');
  const again = /** @type {any} */ (reports.node(reportOf(settle, asked), false, 'k1'));
  assert.ok(again.classList.contains('is-folded'), '重画以后照旧收着');
  assert.ok(!(/** @type {any} */ (reports.node(reportOf(settle, asked), false, 'k2'))).classList.contains('is-folded'), '别的那一块照旧展开');
  head.on.keydown({ key: 'Enter', preventDefault() {} });
  assert.ok(!node.classList.contains('is-folded'), 'Enter 再展开');
});
