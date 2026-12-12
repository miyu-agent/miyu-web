// @ts-check
//! 确认和提问的抽屉（蓝图 `web.md`「确认和提问」，照 `tui.md`「确认和提问的抽屉」）：按键怎么走、交出去的形状
//! （`question.answered`、`tool.approval_decided`）、确认的问题行、了结以后留下的几行。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { optionMark, openAsk, openApproval, press, saveEdit, approvalHead, report, pendingFromStatus, reportOf, multiReady, submitMulti, withReason, askKey, answerParams, countdown, rowEdge } from '../../packages/asking/model.js';

const fake = JSON.parse(readFileSync(new URL('../fixtures/asking.json', import.meta.url), 'utf8'));
const ask = (id) => fake.asks.find((a) => a.body.call_id === id);
const approval = (id) => fake.approvals.find((a) => a.body.call_id === id);

/** 连着按几下，交回最后的抽屉和交出去的（有的话）。 */
function keys(d, ...list) {
  let out = { d, done: null, edit: null };
  for (const k of list) out = press(out.d, k);
  return out;
}

test('一道单选题：↑↓ 选，Enter 选了就直接交；交出去照 question.answered 的形状', () => {
  const d = openAsk(ask('demo_ask_1'));
  const r = keys(d, 'down', 'enter');
  assert.deepEqual(r.done, { kind: 'ask', answers: [{ picked: ['保留'] }] });
});

test('数字键等于移过去按 Enter；超出的不理', () => {
  assert.deepEqual(keys(openAsk(ask('demo_ask_1')), '2').done, { kind: 'ask', answers: [{ picked: ['保留'] }] });
  assert.equal(keys(openAsk(ask('demo_ask_1')), '9').done, null);
});

test('两道题：答了一道跳到下一道，都答了到「确认」页，Enter 交整份；多选的 Space 勾、Enter 交这一道', () => {
  const d = openAsk(ask('demo_ask_2'));
  let r = keys(d, 'space', 'down', 'space', 'enter');
  assert.equal(r.d.tab, 1);
  r = keys(r.d, 'down', 'enter');
  assert.equal(r.d.tab, 2, '到「确认」页');
  assert.equal(r.done, null);
  r = press(r.d, 'enter');
  assert.deepEqual(r.done, { kind: 'ask', answers: [{ picked: ['输入框', '时间线'] }, { picked: ['连伪终端走查一起跑'] }] });
});

test('多选一个没勾时 Enter 交光标所在的那一项；←→ 换题、到头停住', () => {
  const r = keys(openAsk(ask('demo_ask_2')), 'down', 'down', 'enter');
  assert.deepEqual([...r.d.checked[0]], [2]);
  assert.equal(keys(r.d, 'left', 'left', 'left').d.tab, 0);
  assert.equal(keys(r.d, 'right', 'right', 'right').d.tab, 2);
});

test('「输入其他答案」：Enter 进编辑，保存了算答了这一道（单选的清掉选的）；空的不算', () => {
  const d = openAsk(ask('demo_ask_1'));
  const r = keys(d, 'down', 'down', 'enter');
  assert.deepEqual(r.edit, 'other');
  assert.equal(saveEdit(r.d, '   ').done, null);
  assert.deepEqual(saveEdit(r.d, ' 先问问再说 ').done, { kind: 'ask', answers: [{ picked: [], text: '先问问再说' }] });
});

test('没有选项的题（核心不写 options）：只有「输入其他答案」一行，Enter 进编辑，写了就算答了；两道都答了交整份', () => {
  const d = openAsk({ body: { call_id: 'free', questions: [
    { header: '失效表现', question: '具体是哪一步报错？' },
    { header: '测试授权', question: '你同意测到哪一步？' },
  ] } });
  let r = press(d, 'enter');
  assert.equal(r.edit, 'other');
  r = saveEdit(r.d, '开播那一步');
  assert.equal(r.d.tab, 1, '跳到第二道');
  r = saveEdit(press(r.d, 'enter').d, '只调 update');
  r = press(r.d, 'enter');
  assert.deepEqual(r.done, { kind: 'ask', answers: [{ picked: [], text: '开播那一步' }, { picked: [], text: '只调 update' }] });
});

test('n 补一句话：带在这一道的回答里（notes），不跳题', () => {
  const r = keys(openAsk(ask('demo_ask_1')), 'n');
  assert.equal(r.edit, 'note');
  const saved = saveEdit(r.d, '缓存留着');
  assert.equal(saved.done, null);
  assert.deepEqual(press(saved.d, 'enter').done, { kind: 'ask', answers: [{ picked: ['删掉'], notes: '缓存留着' }] });
});

test('确认：只有允许本次、不允许两项（核心 PV-RM 起不带放行规则）；允许交 decision；不允许按一下 Enter 就交，理由照光标在它上面时写的（2026-10-07）', () => {
  const full = openApproval(approval('demo_approve_1'));
  assert.deepEqual(full.questions[0].options.map((o) => o.decision), ['once', 'deny']);
  assert.deepEqual(keys(full, 'enter').done, { kind: 'approve', decision: 'once' });
  const bare = openApproval(approval('demo_approve_2'));
  assert.deepEqual(keys(bare, 'down', 'enter').done, { kind: 'approve', decision: 'deny' }, '不用再按一次 Enter');
  assert.deepEqual(keys(bare, '2').done, { kind: 'approve', decision: 'deny' }, '数字键也一样');
  const onDeny = keys(bare, 'down').d;
  assert.deepEqual(press(withReason(onDeny, ' 别清 '), 'enter').done, { kind: 'approve', decision: 'deny', reason: '别清' });
  assert.deepEqual(keys(withReason(onDeny, '别清'), 'up', 'down').d.reason, '别清', '移走再回来，写的字留着');
  assert.deepEqual(saveEdit(withReason(onDeny, '别清'), '别清了').done, { kind: 'approve', decision: 'deny', reason: '别清了' }, '理由框里按 Enter');
});

test('确认的问题行：运行的写短标题和命令（SEC-8 起不再标高危）；别的照 access 写；不再列碰到的路径（核心 PV-RM 起 detail 没有 paths）', () => {
  // 照 ctx.text：有的键写成「键+字段」，没有的交回键本身
  const has = new Set(['access.exec', 'access_other']);
  const text = (key, fields) => (has.has(key) ? `${key}${JSON.stringify(fields)}` : key);
  const head = approvalHead(approval('demo_approve_1').body, '/home/alice', text);
  assert.deepEqual([head.title, head.command, 'hazard' in head, 'paths' in head], ['清掉编译产物', 'cargo clean', false, false]);
  // 跑命令的（D-4）：问题行是短标题，带命令原文；没有短标题的写「要运行一条命令」；老的只有 `tool` 的照原来
  const exec = approvalHead(approval('demo_approve_2').body, null, text);
  assert.deepEqual([exec.title, exec.command, 'outsideSandbox' in exec], ['清掉另一个仓库的编译产物', 'cargo clean --manifest-path ~/src/other/Cargo.toml', false], 'LV-3 起不再标沙盒外');
  const bare = approvalHead({ call_id: 'x', access: 'execute', detail: { command: 'ls', tool: 'shell' } }, null, text);
  assert.deepEqual([bare.title, bare.command], ['exec_untitled', 'ls']);
  assert.equal(approvalHead({ call_id: 'x', access: 'execute', detail: { tool: 'shell' } }, null, text).title, 'access.exec{"tool":"shell"}');
  assert.equal(approvalHead({ call_id: 'x', access: 'network', detail: { tool: 'web_fetch' } }, null, text).title, 'access_other{"tool":"web_fetch"}');
});

test('扩展的守卫要问人（核心 HK-1）：问题行写是哪个包、哪件工具，下面原样写它的话；只有允许这一次、不允许', () => {
  const text = (key, fields) => `${key}${fields ? JSON.stringify(fields) : ''}`;
  const body = { call_id: 'g', access: 'execute', detail: { guard: 'company-policy', tool: 'shell', reason: '  这条命令会删生产库的表\n请先找 DBA 确认  ' } };
  const head = approvalHead(body, null, text);
  assert.equal(head.title, 'guard_title{"guard":"company-policy","tool":"shell"}');
  assert.equal(head.guard, '这条命令会删生产库的表\n请先找 DBA 确认', '头尾空白去掉，中间的换行留着');
  assert.equal(head.command, null);
  assert.equal(approvalHead({ ...body, detail: { guard: 'company-policy', tool: 'write' } }, null, text).guard, null, '没写理由的不画');
  assert.equal(approvalHead({ call_id: 'x', access: 'execute', detail: { tool: 'shell' } }, null, text).guard, null, '不是守卫的照旧');
  const d = openApproval({ body });
  assert.deepEqual(d.questions[0].options.map((o) => o.decision), ['once', 'deny']);
});

test('了结以后留下的：提问一道一块、记下是谁问的，多选用「、」接、补充接在后面、没答的写未回答；确认允许的不留、不允许的带理由；取消的一行', () => {
  const d = openAsk(ask('demo_ask_2'));
  assert.deepEqual(report(d, { kind: 'ask', answers: [{ picked: ['输入框', '时间线'], notes: '先小改' }, { picked: [] }] }), {
    type: 'answered', who: null, rows: [{ question: '这次重构先动哪几块？', answer: { text: '输入框、时间线', notes: '先小改' } }, { question: '改完要跑哪一档测试？', answer: null }],
  });
  const other = openAsk(ask('demo_ask_3'));
  assert.deepEqual(report(other, { kind: 'ask', answers: [{ picked: [], text: '都不用' }] }).rows, [{ question: other.questions[0].question, answer: { text: '都不用', notes: null } }]);
  assert.equal(report(other, { kind: 'ask', answers: [{ picked: [] }] }).who, '子代理 查资料', '子代理、后台命令问的记下是谁');
  const a = openApproval(approval('demo_approve_1'));
  assert.equal(report(a, { kind: 'approve', decision: 'once' }), null);
  assert.equal(report(a, { kind: 'approve', decision: 'deny', reason: '别动' }), null);
  assert.deepEqual(report(a, { kind: 'approve', cancelled: true }), { type: 'cancelled', kind: 'approve' });
});

test('还没了结的：会话状态的 waiting 照先后开；提问照那一步的参数、确认照那一步的 approval；条目里找不到、参数读不懂的跳过', () => {
  const questions = [{ header: 'build', question: '删掉还是保留？', options: [{ label: '删掉' }, { label: '保留' }] }];
  const entries = [
    { id: 'b65.0', kind: 'tool', name: 'write', call: 'c0', state: 'running', args: '{"file_path":"a"}', approval: { access: 'write' } },
    { id: 'b76.0', kind: 'tool', name: 'ask_user', call: 'c1', state: 'running', args: JSON.stringify({ questions }) },
    { id: 'b77.0', kind: 'tool', name: 'ask_user', call: 'c2', state: 'running', args: '{"quest' },
  ];
  const waiting = (...w) => ({ state: 'running', waiting: w });
  const approve = { what: 'approve', entry: 'b65.0', call: 'c0' };
  const ask = { what: 'ask', entry: 'b76.0', call: 'c1' };
  assert.deepEqual(pendingFromStatus(waiting(approve, ask), entries).map((d) => [d.kind, d.id]), [['approve', 'c0'], ['ask', 'c1']]);
  assert.equal(pendingFromStatus(waiting(ask), entries)[0].questions[0].question, '删掉还是保留？');
  assert.deepEqual(pendingFromStatus(waiting({ what: 'ask', entry: 'nope', call: 'c9' }, { what: 'ask', entry: 'b77.0', call: 'c2' }), entries), [], '找不到的、读不懂的');
  assert.deepEqual(pendingFromStatus({ state: 'idle' }, entries), []);
  assert.deepEqual(pendingFromStatus(waiting(approve), entries).at(0)?.questions[0].options.map((o) => o.decision), ['once', 'deny']);
});

test('脚本里调的确认（核心 M-7 上；BS-1中上 起装包在命令里跑 miyu pkg）：答的时候带 nested、call 是那次 shell 的；同一次 shell 先后问的两件认成两问；装包卡片照旧认得出', () => {
  const preview = { package: 'notes', version: '0.2.0', skills: ['notes'] };
  const shell = (nested) => ({ id: 'b80.0', kind: 'tool', name: 'shell', call: 'c5', state: 'running', args: '{"command":"miyu pkg install ./notes"}',
    approval: { access: 'install', nested, detail: { tool: 'package', install: '/home/u/notes', preview } } });
  const waiting = (w) => ({ state: 'running', waiting: [w] });
  const first = pendingFromStatus(waiting({ what: 'approve', entry: 'b80.0', call: 'c5', nested: 2 }), [shell(2)])[0];
  assert.equal(first.id, 'c5');
  assert.deepEqual(answerParams('s1', first, { decision: 'once' }), { session: 's1', call: 'c5', nested: 2, decision: 'once' });
  const second = pendingFromStatus(waiting({ what: 'approve', entry: 'b80.0', call: 'c5', nested: 3 }), [shell(3)])[0];
  assert.notEqual(askKey('s1', first), askKey('s1', second), '答了第一件，第二件跟着来时照样开');
  // waiting 那一项没写的照那一步的 approval；都没有的不带（旧核心、直接调的）
  assert.equal(pendingFromStatus(waiting({ what: 'approve', entry: 'b80.0', call: 'c5' }), [shell(4)])[0].body.nested, 4);
  const plain = pendingFromStatus(waiting({ what: 'approve', entry: 'b80.0', call: 'c5' }), [shell(undefined)])[0];
  assert.deepEqual(answerParams('s1', plain, { decision: 'deny' }), { session: 's1', call: 'c5', decision: 'deny' });
  assert.equal(askKey('s1', plain), 's1 c5');
  assert.equal(approvalHead(first.body, '/home/u', (k, f) => `${k}${f?.id ? `:${f.id}` : ''}`).plan?.title, 'plan.install:notes 0.2.0', '装包卡片照 detail.tool 认');
});

test('留下的照了结的那一条和问的那一条算：答了的卡片（题目照问的那一条）、确认了的（允许、不允许）都不留、问过没答就取消的一行', () => {
  const asked = { seq: 79, kind: 'question.asked', body: { call_id: 'c1', questions: [{ header: 'build', question: '删掉还是保留？', options: [{ label: '删掉' }, { label: '保留' }] }] } };
  const answered = reportOf({ seq: 80, kind: 'question.answered', body: { call_id: 'c1', answers: [{ picked: ['保留'], notes: '下次再说' }] } }, asked);
  assert.deepEqual([answered?.type, answered?.rows], ['answered', [{ question: '删掉还是保留？', answer: { text: '保留', notes: '下次再说' } }]]);
  const req = { seq: 81, kind: 'tool.approval_requested', body: { call_id: 'a', access: 'write' } };
  const denied = reportOf({ seq: 82, kind: 'tool.approval_decided', body: { call_id: 'a', decision: 'deny', reason: '别覆盖' } }, req);
  assert.equal(denied, null);
  assert.equal(reportOf({ seq: 85, kind: 'tool.approval_decided', body: { call_id: 'a', decision: 'once' } }, req), null, '允许了的不留');
  const cancelled = reportOf({ seq: 87, kind: 'tool.result', body: { call_id: 'c1', status: 'cancelled' } }, asked);
  assert.deepEqual([cancelled?.type, cancelled?.kind], ['cancelled', 'ask']);
});

test('答完留下的写问题原文和回答，不写短名（2026-12-07 主人：「选择了回答之后显示的不是问题和回答」，原来只剩「规则范围：不写」）；问题是空的才退回短名', () => {
  const long = '这条规则只对这个项目生效，还是写进全局配置，以后每个项目都照它办？写进全局的话以后要改得去配置文件里改。';
  const asked = { seq: 1, kind: 'question.asked', body: { call_id: 'c1', questions: [
    { header: '规则范围', question: long, options: [{ label: '只这个项目' }, { label: '不写' }] },
    { header: '提交', question: '  改完要我顺手提交吗？\n', options: [{ label: '要' }, { label: '不要' }] },
    { header: '只有短名', question: '', options: [{ label: '好' }] },
  ] } };
  const got = reportOf({ seq: 2, kind: 'question.answered', body: { call_id: 'c1', answers: [{ picked: ['不写'] }, { picked: ['要'] }, { picked: ['好'] }] } }, asked);
  assert.deepEqual(got?.rows.map((/** @type {any} */ r) => [r.question, r.answer?.text]), [
    [long, '不写'],
    ['改完要我顺手提交吗？', '要'],
    ['只有短名', '好'],
  ], '一问一答排，长的问题整句留着、不截');
  assert.ok(got?.rows.every((/** @type {any} */ r) => !('label' in r)), '不再带短名那一格');
});

test('核心记下的回答里空的格不写：只写了自己的字的没有 picked、没答的那道是空的，留下的卡片照样画（发版前 check：此区块出错 got.picked is not iterable）', () => {
  const asked = { seq: 1, kind: 'question.asked', body: { call_id: 'c1', questions: [
    { header: 'a', question: '用哪个？', options: [{ label: '甲' }, { label: '乙' }] },
    { header: 'b', question: '还有吗？', options: [{ label: '有' }] },
    { header: 'c', question: '备注？', options: [{ label: '无' }] },
  ] } };
  const got = reportOf({ seq: 2, kind: 'question.answered', body: { call_id: 'c1', answers: [{ text: '都不要' }, {}, { notes: '回头说' }] } }, asked);
  assert.deepEqual(got?.rows, [
    { question: '用哪个？', answer: { text: '都不要', notes: null } },
    { question: '还有吗？', answer: null },
    { question: '备注？', answer: { text: '', notes: '回头说' } },
  ]);
});

test('多选题最下面的按钮：勾了才能点；点了交这一道、跳到下一道没答的（光标停在「输入其他答案」上也一样）；只有一道的直接交', () => {
  const two = openAsk({ body: { call_id: 'm', questions: [
    { header: 'a', question: '多选', multiple: true, options: [{ label: 'x' }, { label: 'y' }] },
    { header: 'b', question: '单选', options: [{ label: 'p' }] },
  ] } });
  assert.equal(multiReady(two), false, '一项都没勾');
  const ticked = press(press(two, 'space').d, 'down').d;
  const onOtherRow = press(press(ticked, 'down').d, 'noop').d;
  assert.equal(multiReady(onOtherRow), true);
  const r = submitMulti(onOtherRow);
  assert.deepEqual([r.done, r.d.tab, r.d.done], [null, 1, [true, false]], '跳到第二道，不进编辑');
  const one = openAsk({ body: { call_id: 'o', questions: [{ question: '多选', multiple: true, options: [{ label: 'x' }, { label: 'y' }] }] } });
  const done = submitMulti(press(one, 'space').d).done;
  assert.deepEqual(done, { kind: 'ask', answers: [{ picked: ['x'] }] }, '只有一道的直接交');
  assert.equal(multiReady(openAsk({ body: { call_id: 's', questions: [{ question: '单选', options: [{ label: 'x' }] }] } })), false, '单选的没有这个按钮');
});

test('确认的倒计时（核心 CD-1，todolist 第 49 条）：分:秒，一小时以上带时；没带、读不懂的不画；过了的写 0:00', () => {
  const now = Date.parse('2026-11-12T10:00:00Z');
  assert.equal(countdown('2026-11-12T10:05:00Z', now), '5:00');
  assert.equal(countdown('2026-11-12T10:00:01.200Z', now), '0:02', '不满一秒的往上取');
  assert.equal(countdown('2026-11-12T11:04:32Z', now), '1:04:32');
  assert.equal(countdown('2026-11-12T09:59:00Z', now), '0:00');
  assert.equal(countdown(undefined, now), null, 'permission.confirm.timeout 是 0 的不带 expires_at');
  assert.equal(countdown('不是时刻', now), null);
  // 视图里那一步的 approval 带着 expires_at，开抽屉时一起进 body
  const status = { waiting: [{ what: 'approve', entry: 'e1', call: 'c1' }] };
  const entries = [{ id: 'e1', approval: { access: 'write', expires_at: '2026-11-12T10:05:00Z' } }];
  assert.equal(pendingFromStatus(status, entries)[0].body.expires_at, '2026-11-12T10:05:00Z');
});

test('理由框的 ↑↓（2026-11-27 主人定）：光标前面的字和空框一样高是第一行、和整段一样高是最后一行，只写一行的两头都是', () => {
  // 一行 30 高：三行的字，光标在第一行、中间、最后一行
  assert.deepEqual(rowEdge(30, 30, 90), { top: true, bottom: false });
  assert.deepEqual(rowEdge(60, 30, 90), { top: false, bottom: false });
  assert.deepEqual(rowEdge(90, 30, 90), { top: false, bottom: true });
  // 只写一行：↑↓ 照旧移走
  assert.deepEqual(rowEdge(30, 30, 30), { top: true, bottom: true });
});

test('从会话状态补开的多选题照多选（issue #90）：那一步的参数是模型写的 `multiSelect`，事件里才记成 `multiple`', () => {
  const questions = [{ question: '要哪几样？', options: [{ label: '甲' }, { label: '乙' }], multiSelect: true }, { question: '选一个', options: [{ label: '丙' }] }];
  const entries = [{ id: 'b80.0', kind: 'tool', name: 'ask_user', call: 'c5', state: 'running', args: JSON.stringify({ questions }) }];
  const [d] = pendingFromStatus({ state: 'running', waiting: [{ what: 'ask', entry: 'b80.0', call: 'c5' }] }, entries);
  assert.equal(d.questions[0].multiple, true, '多选');
  assert.ok(!d.questions[1].multiple, '没写的是单选');
  assert.ok(!('multiSelect' in d.questions[0]), '只留事件那一种写法');
  // 空格勾得上，勾了能交
  const ticked = press(d, 'space').d;
  assert.ok(multiReady(ticked), '勾了一项就能交');
  // 实时那条路（`question.asked` 的 `body`）本来就是 `multiple`，照旧
  assert.equal(openAsk({ body: { call_id: 'c6', questions: [{ question: 'q', options: [{ label: 'a' }], multiple: true }] } }).questions[0].multiple, true);
});

test('选项前面的方块：一律写序号；多选题勾上的变主色、写 ✓（2026-12-12 主人：多选题原来整个换成勾选框，序号没了）', () => {
  assert.deepEqual(optionMark(false, false, 0), { text: '1', on: false }, '单选写序号');
  assert.deepEqual(optionMark(false, true, 2), { text: '3', on: false }, '单选选中的照旧写序号');
  assert.deepEqual(optionMark(true, false, 1), { text: '2', on: false }, '多选没勾的写序号');
  assert.deepEqual(optionMark(true, true, 1), { text: '✓', on: true }, '多选勾上的写 ✓、变主色');
});
