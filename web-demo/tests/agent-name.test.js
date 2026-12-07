// @ts-check
//! 子代理叫什么（`lib/jobs.js` 的名字规则，蓝图 `web.md`「仪表盘」第 4 条「子代理」）：起了名字的照标题，没起的（空、任务编号、会话编号）
//! 写「子代理 N」，N 是它在派它的会话里第几个派出去的子代理。2026-12-07 网页验收：同一个没名字的子代理左栏空白、后台任务卡写
//! 「j18 · j18」、子代理图写「子代理 15」。守住各处算出来的 N 是同一个、写法是同一句。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { tasksFromStatus, childrenFromStatus, agentNumbers, agentName, isPlaceholder } from '../src/lib/jobs.js';
import { agentForest } from '../packages/dashboard/graph-model.js';
import { taskTree } from '../packages/dashboard/model.js';
import { itemsOf, stepOf } from '../src/model/entries.js';
import { speakerOf, agentLabel } from '../src/model/notes.js';
import { row } from '../src/model/words.js';

loadRes();

const AT = '2026-12-07T03:00:00Z';
const UUID = '01a24e71-41ee-7121-b2ad-37fe806341ae';
/** 主会话的任务表：后台命令夹在中间（不算数），j4 没起名字（标题空），j6 的标题就是任务编号，j7 的标题是会话编号 */
const JOBS = [
  { job: 'j1', what: 'command', title: '跑测试', state: 'done', started: AT },
  { job: 'j2', what: 'agent', title: '调研现有做法', state: 'running', started: AT, session: 's2' },
  { job: 'j3', what: 'command', title: '编译', state: 'running', started: AT },
  { job: 'j4', what: 'agent', title: '', state: 'running', started: AT, session: 's4' },
  { job: 'j5', what: 'agent', title: '补单元测试', state: 'done', started: AT, session: 's5' },
  { job: 'j6', what: 'agent', title: 'j6', state: 'done', started: AT, session: 's6' },
  { job: 'j7', what: 'agent', title: UUID, state: 'running', started: AT, session: UUID },
];
const nth = (/** @type {number|null} */ n) => `子代理 ${n}`;

test('第几个派出去的：只数子代理，照派出去的先后（任务编号照编号，不是任务编号的照开始的时刻）', () => {
  assert.deepEqual([...agentNumbers(tasksFromStatus(JOBS))], [['j2', 1], ['j4', 2], ['j5', 3], ['j6', 4], ['j7', 5]]);
  // 场所的并行支线：编号是会话编号，照开始的时刻
  assert.deepEqual([...agentNumbers([{ job: 'bbb', what: 'agent', since: 20 }, { job: 'aaa', what: 'agent', since: 10 }, { job: 'ccc', what: 'agent', since: null }])],
    [['aaa', 1], ['bbb', 2], ['ccc', 3]]);
  // 任务表照「在跑的在前、新的在前」排过，N 不跟着这个先后变
  const tasks = tasksFromStatus(JOBS);
  assert.notDeepEqual(tasks.map((x) => x.job), JOBS.map((x) => x.job));
  assert.deepEqual(Object.fromEntries(tasks.map((x) => [x.job, x.n])), { j1: null, j2: 1, j3: null, j4: 2, j5: 3, j6: 4, j7: 5 });
  assert.deepEqual(childrenFromStatus(JOBS).map((x) => [x.job, x.n]), [['j7', 5], ['j6', 4], ['j5', 3], ['j4', 2], ['j2', 1]], '左栏那棵树也带着');
});

test('写成什么：起了名字的照标题，空的、任务编号、会话编号写「子代理 N」', () => {
  const name = (/** @type {string} */ job) => {
    const x = /** @type {any} */ (tasksFromStatus(JOBS).find((t) => t.job === job));
    return agentName(x, nth);
  };
  assert.deepEqual(['j2', 'j4', 'j5', 'j6', 'j7'].map(name), ['调研现有做法', '子代理 2', '补单元测试', '子代理 4', '子代理 5']);
  assert.ok(isPlaceholder('  ', 'j4', null));
  assert.equal(agentName({ title: '  补单元测试 ', job: 'j5' }, nth), '补单元测试', '两头的空白去掉');
});

test('右栏的子代理图、后台任务卡、左栏、正文的回报那一行、谁说的、时间线派子代理那一步：同一个没名字的子代理写成同一句', () => {
  const statuses = /** @type {Record<string, any>} */ ({ main: { jobs: JOBS } });
  const tree = taskTree('main', statuses.main, (id) => statuses[id] ?? null);
  // 子代理图
  const forest = agentForest(tree);
  const graph = /** @type {any} */ (forest.find((x) => x.job === 'j4'));
  assert.equal(graph.name, null, '图上照 n 写');
  assert.equal(graph.n, 2);
  // 后台任务卡（右栏）、后台任务浮层：树上的那一项照名字规则
  const card = /** @type {any} */ (tree.find((x) => x.job === 'j4'));
  assert.equal(agentName(card, nth), `子代理 ${graph.n}`);
  // 左栏、正文（共用一句「子代理 N」，字表 notes.agent_nth）
  const kid = /** @type {any} */ (childrenFromStatus(JOBS).find((x) => x.job === 'j4'));
  assert.equal(agentLabel(kid), '子代理 2');
  // 正文里的回报那一行：核心给的标题是空的
  const notes = itemsOf([
    { id: 'e1', kind: 'notice', what: 'job', job: 'j4', job_kind: 'agent', title: '', mark: 'done', report: '做完了', at: AT },
    { id: 'e2', kind: 'notice', what: 'job', job: 'j6', job_kind: 'agent', title: 'j6', mark: 'stopped', reason: 'stopped', at: AT },
    { id: 'e3', kind: 'notice', what: 'job', job: 'j2', job_kind: 'agent', title: '调研现有做法', mark: 'done', report: '好了', at: AT },
  ], { state: 'idle', jobs: JOBS }).items.map((it) => it.text);
  assert.deepEqual(notes, ['子代理已提交报告 · 子代理 2', '子代理已停止 · 子代理 4', '子代理已提交报告 · 调研现有做法']);
  // 谁说的（子代理交来的话）
  const jobs = new Map(tasksFromStatus(JOBS).map((x) => [x.job, x]));
  assert.equal(speakerOf({ kind: 'session', id: 's4' }, /** @type {any} */ (jobs)).name, '子代理 · 子代理 2');
  assert.equal(speakerOf({ kind: 'session', id: 's2' }, /** @type {any} */ (jobs)).name, '子代理 · 调研现有做法');
  // 时间线里派子代理那一步：「j4 · 子代理 2」，起了名字的照旧「j2 · 调研现有做法」
  const step = (/** @type {string} */ job, /** @type {string|null} */ object) => row(stepOf({ id: `b${job}`, kind: 'tool', name: 'subagent', state: 'ok', job, args: '{}', title: { name: '派出子代理', object }, at: AT }, /** @type {any} */ (jobs))).subject;
  assert.equal(step('j4', null), 'j4 · 子代理 2');
  assert.equal(step('j2', '调研现有做法'), 'j2 · 调研现有做法');
  // 不知道第几个的（任务表里没有）：只写编号，不留半截「j9 · 」
  assert.equal(row(stepOf({ id: 'b9', kind: 'tool', name: 'subagent', state: 'ok', job: 'j9', args: '{}', title: { name: '派出子代理', object: null }, at: AT })).subject, 'j9');
});
