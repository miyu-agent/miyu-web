// @ts-check
//! 包的「选思考强度」设置项（核心 PC-5，`type: "effort"`）：跟着指着的那个选模型的项走，档位照对话里那个思考强度控件。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { effortOptions, followedModel, unsetName } from '../../packages/settings/effort-setting.js';

const list = {
  providers: [{ id: 'og', models: [
    { ref: 'og/flash', facts: { reasoning: { value: ['high', 'off', 'low', 'turbo'] } } },
    { ref: 'og/plain', facts: {} },
  ] }],
  pools: [{ name: 'daily', models: ['og/flash'] }],
};
const schema = { items: [{ key: 'talk.judge.model', type: 'reference', default: 'og/plain' }, { key: 'talk.judge.effort', type: 'effort', model: 'talk.judge.model' }] };

test('指着的那一项：配置里的值；没有照它的 default；都没有是 null', () => {
  assert.equal(followedModel('talk.judge.model', schema, { items: { 'talk.judge.model': { value: 'og/flash' } } }), 'og/flash');
  assert.equal(followedModel('talk.judge.model', schema, { items: {} }), 'og/plain');
  assert.equal(followedModel('talk.judge.model', { items: [{ key: 'talk.judge.model' }] }, { items: {} }), null);
  assert.equal(followedModel(undefined, schema, { items: {} }), null);
});

test('选项：第一项跟随模型，后面是档位（照原样、照目录的先后，同模型那一页）；存着、不在档位里的多列一项', () => {
  const opts = effortOptions('og/flash', list, null, '跟随模型的设置');
  assert.deepEqual(opts[0], { value: null, name: '跟随模型的设置' });
  assert.deepEqual(opts.slice(1).map((o) => [o.value, o.name]), [['high', 'high'], ['off', 'off'], ['low', 'low'], ['turbo', 'turbo']]);
  assert.deepEqual(effortOptions('og/dup', { providers: [{ models: [{ ref: 'og/dup', facts: { reasoning: { value: ['none', 'off', 'high'] } } }] }] }, null, 'x').map((o) => o.value),
    [null, 'off', 'high'], 'none、disabled 读成 off，重复的只留一个');
  assert.deepEqual(effortOptions('og/flash', list, 'max', 'x').map((o) => o.value), [null, 'high', 'off', 'low', 'turbo', 'max']);
  assert.deepEqual(effortOptions('og/flash', list, 'low', 'x').filter((o) => o.value === 'low').length, 1, '在档位里的不重复列');
});

test('没有档位的：池、目录没写的、模型列表还没读到的、指着的那一项没值的，只剩第一项（和存着的值）', () => {
  for (const [ref, l] of [['@daily', list], ['og/plain', list], ['og/flash', null], [null, list]]) {
    assert.deepEqual(effortOptions(/** @type {any} */ (ref), l, null, 'x').map((o) => o.value), [null], String(ref));
  }
  assert.deepEqual(effortOptions('@daily', list, 'high', 'x').map((o) => o.value), [null, 'high']);
});

test('设置页认这个类型：effort 画成下拉，选第一项从这一层删掉', () => {
  const src = readFileSync(new URL('../../packages/settings/rows.js', import.meta.url), 'utf8');
  assert.match(src, /if \(item\.type === 'effort' && !env\) \{/);
  assert.match(src, /followedModel\(\/\*\* @type \{any\} \*\/ \(item\)\.model, dialog\.schema, dialog\.got\)/);
  assert.match(src, /select\(dialog, options, own \?\? null, \(v\) => save\(v === null \? \{ unset: true \} : \{ value: v \}\)\)/);
});

test('空值那一项：这一项自己写了 default 的写「默认（off）」（删掉以后用的是它），没写的写跟随模型', () => {
  const text = (/** @type {string} */ path, /** @type {any} */ fields) => (path === 'effort_default' ? `默认（${fields.value}）` : '跟随模型的设置');
  assert.equal(unsetName({ default: 'off' }, text), '默认（off）');
  assert.equal(unsetName({}, text), '跟随模型的设置');
  assert.equal(unsetName({ default: '' }, text), '跟随模型的设置');
  const src = readFileSync(new URL('../../packages/settings/rows.js', import.meta.url), 'utf8');
  assert.match(src, /const own = writtenIn\(item\.entry, LAYER\) \? value : null;/, '用默认值的照没设算');
  assert.match(src, /effortOptions\(ref, dialog\.models, own, unsetName\(item,/);
});
