// @ts-check
//! 模型详情里的「思考程度」一行（`packages/settings/model-effort.js`；蓝图 `web.md`「设置页」第 14 条）：2026-12-12 主人定，目录还不认识的
//! 新模型档位表是空的，原来的下拉又只在有档位时才出，没处设思考强度。改成一行：每档一个小标签，点哪个用哪个、再点选中的回到默认，悬停露 ×
//! 删掉，行尾「＋」原地加一档；任何模型都有这一行，档位表空着只有「＋」；不配说明文字。档位写进 `providers.<id>.models."<模型>".reasoning`，
//! 选的写进 `effort`。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shownLevels, chosenLevel, pickChanges, dropChanges, addChanges, LEVEL_MAX } from '../../packages/settings/model-effort.js';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../../packages/settings/${path}`, import.meta.url), 'utf8');
const written = (/** @type {any} */ value) => ({ value, layers: [{ origin: { layer: 'system' }, value }] });
const keys = { levels: 'providers.dev.models.fake.reasoning', effort: 'providers.dev.models.fake.effort' };

test('显示哪几档：手写的盖过目录的（照核心规整：none、disabled 读成 off，重复的只留第一个）；没写的照资料；都没有的是空的', () => {
  const facts = { reasoning: { value: ['off', 'low', 'high', 'max'], from: 'catalog' } };
  assert.deepEqual(shownLevels(null, facts), ['off', 'low', 'high', 'max']);
  assert.deepEqual(shownLevels(written(['none', 'low', 'disabled', 'low']), facts), ['off', 'low']);
  assert.deepEqual(shownLevels(written([]), facts), [], '删光了的是手写的空表，不退回目录的');
  assert.deepEqual(shownLevels({ value: null }, { reasoning: { value: null, from: 'default' } }), []);
  assert.deepEqual(shownLevels(undefined, {}), []);
});

test('选中的那档：配置里写着、又在档位里的（照规整的名字比）；没写、写的不在档位里的都不选（照默认）', () => {
  assert.equal(chosenLevel(written('high'), ['low', 'high']), 'high');
  assert.equal(chosenLevel(written('none'), ['off', 'low']), 'off');
  assert.equal(chosenLevel(written('max'), ['low', 'high']), null);
  assert.equal(chosenLevel({ value: null }, ['low']), null);
});

test('点一档：没选的写进思考程度；点选中的那档删掉这一项（回到默认）；都带这一层读到的 expect', () => {
  assert.deepEqual(pickChanges(keys, null, null, 'low'), [{ key: keys.effort, value: 'low', expect: {} }]);
  assert.deepEqual(pickChanges(keys, written('low'), 'low', 'low'), [{ key: keys.effort, unset: true, expect: { value: 'low' } }]);
  assert.deepEqual(pickChanges(keys, written('low'), 'low', 'high'), [{ key: keys.effort, value: 'high', expect: { value: 'low' } }]);
});

test('删一档：整条照显示的写成手写的；删的正是选中的那档，思考程度一起删掉（不留一个不在档位里的值）', () => {
  const levels = ['off', 'low', 'high'];
  assert.deepEqual(dropChanges(keys, { levels: null, effort: null }, levels, null, 'low'),
    [{ key: keys.levels, value: ['off', 'high'], expect: {} }]);
  assert.deepEqual(dropChanges(keys, { levels: written(levels), effort: written('high') }, levels, 'high', 'high'), [
    { key: keys.levels, value: ['off', 'low'], expect: { value: levels } },
    { key: keys.effort, unset: true, expect: { value: 'high' } },
  ]);
});

test('加一档：去掉前后空白接在最后；空的、已经有的（none 和 off 算同一档）不存', () => {
  assert.deepEqual(addChanges(keys, null, ['low'], ' high '), [{ key: keys.levels, value: ['low', 'high'], expect: {} }]);
  assert.deepEqual(addChanges(keys, null, [], 'low'), [{ key: keys.levels, value: ['low'], expect: {} }]);
  assert.equal(addChanges(keys, null, ['low'], '   '), null);
  assert.equal(addChanges(keys, null, ['low'], 'low'), null);
  assert.equal(addChanges(keys, null, ['off'], 'none'), null);
});

test('详情里一行「思考程度」：小标签、选中的加深一档、行尾「＋」、框最多 32 个字；原来的下拉和「思考档位」那一行都没了', () => {
  const detail = read('model-detail.js');
  assert.match(detail, /effortRow\(dialog, item, f\)/);
  assert.ok(!detail.includes("row('reasoning'") && !detail.includes('effort.options'), '不再单画档位、下拉');
  const src = read('model-effort.js');
  assert.equal(LEVEL_MAX, 32);
  assert.match(src, /maxLength = LEVEL_MAX/, '框里打不进第 33 个字');
  assert.match(src, /'set-dismiss'/, '`Esc` 收回框，不关小窗');
  const css = read('style.css');
  assert.match(css, /\.set-chip\.is-level\.is-on \{ background: var\(--surface-3\);/, '选中的深一档');
  assert.ok(!/\.set-chip\.is-level[^{]*\{[^}]*(outline|border)\s*:/.test(css), '不描边');
});

test('三种语言：拒了的一句短话，不出配置键名；不再有「思考档位」', () => {
  const text = JSON.parse(read('manifest.json')).text;
  assert.equal(text.zh.models.level_rejected, '每个档位最多 32 个字');
  for (const lang of ['zh', 'en', 'ja']) {
    assert.ok(text[lang].models.level_rejected && !text[lang].models.level_rejected.includes('providers'), lang);
    assert.equal(text[lang].models.reasoning, undefined, lang);
  }
});

test('详情小窗里正打着字的算正在改：存完重读、模型列表回来都不重画冲掉它（连着加几档时第二档只存进去头几个字）', async () => {
  const { SettingsDialog } = await import('../../packages/settings/dialog.js');
  const field = { dataset: { dirty: '1' }, matches: () => true };
  const inside = (/** @type {any[]} */ nodes) => ({ contains: (/** @type {any} */ el) => nodes.includes(el) });
  // 小窗挂在设置框上（`providers.js` 的 `dialog.panel.append(detail)`），不在右边那一栏里
  const dialog = { body: inside([]), panel: inside([field]) };
  const was = globalThis.document;
  globalThis.document = /** @type {any} */ ({ activeElement: field });
  try {
    assert.equal(SettingsDialog.prototype.editing.call(dialog), true);
    field.dataset.dirty = '';
    assert.equal(SettingsDialog.prototype.editing.call(dialog), false, '没改字的照常重画');
  } finally {
    globalThis.document = was;
  }
});

test('详情里名字下面写了问题的：名字和问题占满一行、控件换到下一行靠右；这一行自己的拒绝原因写在整行下面', () => {
  const css = read('style.css');
  assert.match(css, /\.set-model-pop \.set-row:has\(> \.set-text :is\(\.set-problem, \.set-error:not\(\[hidden\]\)\)\) \{ flex-wrap: wrap; \}/);
  assert.match(css, /\.set-model-pop \.set-row:has\(> \.set-text :is\(\.set-problem, \.set-error:not\(\[hidden\]\)\)\) > \.set-text \{ flex: 1 1 100%; \}/);
  assert.match(css, /\.set-model-pop \.set-row:has\(> \.set-text :is\(\.set-problem, \.set-error:not\(\[hidden\]\)\)\) > \.set-control \{ flex: 0 1 auto; margin-left: auto; \}/);
  assert.match(css, /\.set-model-pop \.set-row:has\(> \.set-error:not\(\[hidden\]\)\) \{ flex-wrap: wrap; \}/);
  assert.match(css, /\.set-model-pop \.set-row > \.set-error \{ flex: 1 1 100%;/);
});
