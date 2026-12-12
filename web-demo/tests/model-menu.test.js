// @ts-check
//! 换模型的菜单（蓝图 `web.md`「换模型的菜单」，照 Claude 网页端的模型菜单）：照 `model.list` 排出模型和模型池两页；一行两行字
//! （名字、小字供应商或池的分法和成员）；现在用着的打勾；用不了的写原因、不能选。框下面那一截怎么拆。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { menuOf, filterRows, footerOf, footerLabel, effortLevels, effortRows, effortLabel, effortOf, effortChange, defaultModelChange, subSide, probeParams, probeResultText } from '../src/model/model-menu.js';

loadRes();

const model = (provider, name, more = {}) => ({ model: name, ref: `${provider}/${name}`, facts: {}, state: 'ok', ...more });
const LIST = {
  providers: [
    { id: 'dev', models: [model('dev', 'relay-pass/deepseek-v4.1-flash'), model('dev', 'deepseek-v4-pro')] },
    { id: 'bigmodel', models: [model('bigmodel', 'glm-5.3-flash', { state: 'cooling', until: '2026-10-01T14:41:00.000Z', class: 'rate_limited' })] },
    { id: 'anthropic', models: [model('anthropic', 'claude-sonnet-5', { state: 'no_key' })] },
  ],
  pools: [
    { name: 'duo', strategy: 'pin', models: ['bigmodel/glm-5.3-flash', 'dev/relay-pass/deepseek-v4.1-flash'], subagent: true, description: 'Two fast models.' },
    { name: 'spread', strategy: 'rotate', models: ['dev/deepseek-v4-pro'], subagent: false, description: '' },
  ],
  uses: { chat: 'dev/relay-pass/deepseek-v4.1-flash', vision: null },
};

test('模型那一页：一个模型一行，上面模型名、下面供应商，别的不写；现在用着的打勾；用不了的不能选、写原因', () => {
  const { models } = menuOf(LIST, 'dev/deepseek-v4-pro');
  assert.deepEqual(models.map((r) => [r.ref, r.title, r.desc, r.current, r.usable, r.why]), [
    ['dev/relay-pass/deepseek-v4.1-flash', 'relay-pass/deepseek-v4.1-flash', 'dev', false, true, ''],
    ['dev/deepseek-v4-pro', 'deepseek-v4-pro', 'dev', true, true, ''],
    ['bigmodel/glm-5.3-flash', 'glm-5.3-flash', 'bigmodel', false, false, '冷却到 14:41'],
    ['anthropic/claude-sonnet-5', 'claude-sonnet-5', 'anthropic', false, false, '未设置密钥'],
  ]);
});

test('模型池那一页：@名字，下面写它的模型（照先后，只写模型名）；轮流用的打头写一句，出错时换下一个的不写；没配池的是空的', () => {
  const { pools } = menuOf(LIST, '@duo');
  assert.deepEqual(pools.map((r) => [r.ref, r.title, r.desc, r.current, r.usable]), [
    ['@duo', '@duo', 'glm-5.3-flash、relay-pass/deepseek-v4.1-flash', true, true],
    ['@spread', '@spread', '轮流使用 · deepseek-v4-pro', false, true],
  ]);
  assert.deepEqual(menuOf({ ...LIST, pools: [] }, null).pools, []);
});

test('还没有列表（问着、问不到）：两页都是空的', () => {
  assert.deepEqual(menuOf(null, null), { models: [], pools: [] });
});

test('框下面那一截：引用照第一个 / 拆成模型名和供应商（模型名里可以带 /）；池照原样写、不写供应商', () => {
  assert.deepEqual(footerOf('dev/relay-pass/deepseek-v4.1-flash'), { model: 'relay-pass/deepseek-v4.1-flash', endpoint: 'dev' });
  assert.deepEqual(footerOf('@duo'), { model: '@duo', endpoint: null });
  assert.deepEqual(footerOf('cheap'), { model: 'cheap', endpoint: null });
});

test('思考强度有哪几档：照这个模型的资料（facts.reasoning）；池、认不出的、没写的都没有', () => {
  const list = { ...LIST, providers: [{ id: 'dev', models: [
    model('dev', 'deepseek-v4-pro', { facts: { reasoning: { value: ['max', 'low', 'off', 'high'] } } }),
    model('dev', 'plain'),
  ] }] };
  assert.deepEqual(effortLevels(list, 'dev/deepseek-v4-pro'), ['max', 'low', 'off', 'high']);
  assert.deepEqual(effortLevels(list, 'dev/plain'), []);
  assert.deepEqual(effortLevels(list, '@duo'), []);
  assert.deepEqual(effortLevels(null, 'dev/deepseek-v4-pro'), []);
});

test('思考强度的子菜单：默认一直有，别的只列这个模型有的那几档（这个模型没有的不列），照 关、默认、极低、低、中、高、更高、最高 排；只有开关的是 关、默认、开；认不出的名字照原样排在后面；现在那一档打勾', () => {
  const rows = effortRows(['max', 'weird', 'low', 'off', 'high'], 'high');
  assert.deepEqual(rows.map((r) => [r.level, r.title, r.current]), [
    ['off', '关', false], [null, '默认', false], ['low', '低', false], ['high', '高', true], ['max', '最高', false], ['weird', 'weird', false],
  ]);
  assert.deepEqual(effortRows(['off', 'on'], null).map((r) => [r.title, r.current]), [['关', false], ['默认', true], ['开', false]]);
  assert.deepEqual(effortRows([], null).map((r) => r.title), ['默认'], '一档都没报的：只有默认');
  assert.equal(effortLabel('xhigh'), '更高');
  assert.equal(effortLabel(null), '默认');
});

test('现在那一档照 model.list 的 facts.effort：配置里写了的（来源是配置的 system 那一层，核心 SU-3上）照写；项目配置的、没写的就是默认；键名照抄核心给的', () => {
  const list = { providers: [{ id: 'dev', models: [
    model('dev', 'mine', { facts: { effort: { value: 'high', from: 'config', layer: 'system', file: 'system/settings.toml', line: 4, key: 'providers.dev.models.mine.effort' } } }),
    model('dev', 'sys', { facts: { effort: { value: 'low', from: 'config', layer: 'project', file: '.miyu/settings.toml', line: 9, key: 'providers.dev.models.sys.effort' } } }),
    model('dev', 'none', { facts: { effort: { value: null, from: 'default', key: 'providers.dev.models."v4.1".effort' } } }),
    model('dev', 'old'),
  ] }] };
  assert.deepEqual(effortOf(list, 'dev/mine'), { level: 'high', key: 'providers.dev.models.mine.effort' });
  assert.deepEqual(effortOf(list, 'dev/sys'), { level: null, key: 'providers.dev.models.sys.effort' });
  assert.deepEqual(effortOf(list, 'dev/none'), { level: null, key: 'providers.dev.models."v4.1".effort' });
  assert.deepEqual(effortOf(list, 'dev/old'), { level: null, key: null }, '核心没给键名的：选不了');
  assert.deepEqual(effortOf(list, '@duo'), { level: null, key: null });
  assert.deepEqual(effortOf(null, 'dev/mine'), { level: null, key: null });
});

test('选了一档写进配置（config.set，系统那一层）；选默认的删掉这一项', () => {
  assert.deepEqual(effortChange('providers.dev.models.mine.effort', 'off'),
    { layer: 'system', changes: [{ key: 'providers.dev.models.mine.effort', value: 'off' }] });
  assert.deepEqual(effortChange('providers.dev.models.mine.effort', null),
    { layer: 'system', changes: [{ key: 'providers.dev.models.mine.effort', unset: true }] });
});

test('开发端点那个 DeepSeek 的档位（off、low、high、max）；目录里叫 default 的那一档照原样写', () => {
  assert.deepEqual(effortRows(['off', 'low', 'high', 'max'], null).map((r) => r.title), ['关', '默认', '低', '高', '最高']);
  assert.deepEqual(effortRows(['default', 'low'], 'default').map((r) => [r.level, r.title, r.current]),
    [[null, '默认', false], ['low', '低', false], ['default', 'default', true]]);
});

test('手动选的模型记成新会话的默认（2026-10-02 项目主人定）：写 models.chat（系统那一层），模型、池照原样', () => {
  assert.deepEqual(defaultModelChange('dev/deepseek-v4-pro'), { layer: 'system', changes: [{ key: 'models.chat', value: 'dev/deepseek-v4-pro' }] });
  assert.deepEqual(defaultModelChange('@duo'), { layer: 'system', changes: [{ key: 'models.chat', value: '@duo' }] });
});

test('模型那一行写显示名（目录给的），下面写供应商的显示名；显示名重了的下面接模型名；搜索照显示名、模型名、供应商找', () => {
  const named = (provider, name, display) => ({ model: name, ref: `${provider}/${name}`, facts: { name: { value: display, from: 'catalog' } }, state: 'ok' });
  const list = { providers: [
    { id: 'gateway', name: { value: 'gateway', from: 'id' }, models: [named('gateway', 'relaypass/relay-pass/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'), named('gateway', 'workbuddy/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'), named('gateway', 'relaypass/relay-pass/qwen3.7-max', 'Qwen3.7 Max')] },
    { id: 'dev', name: { value: 'DeepSeek', from: 'catalog' }, models: [named('dev', 'glm-5.3-flash', 'GLM-5.3-Flash')] },
  ], pools: [] };
  const { models } = menuOf(list, null);
  assert.deepEqual(models.map((r) => [r.title, r.desc]), [
    ['DeepSeek V4.1 Flash', 'gateway · relaypass/relay-pass/deepseek-v4.1-flash'],
    ['DeepSeek V4.1 Flash', 'gateway · workbuddy/deepseek-v4.1-flash'],
    ['Qwen3.7 Max', 'gateway'],
    ['GLM-5.3-Flash', 'DeepSeek'],
  ]);
  assert.deepEqual(filterRows(models, 'qwen').map((r) => r.title), ['Qwen3.7 Max']);
  assert.deepEqual(filterRows(models, 'workbuddy flash').map((r) => r.ref), ['gateway/workbuddy/deepseek-v4.1-flash'], '模型名也算，几段都要有');
  assert.deepEqual(filterRows(models, 'deepseek').map((r) => r.title), ['DeepSeek V4.1 Flash', 'DeepSeek V4.1 Flash', 'GLM-5.3-Flash'], '供应商的显示名也算');
  assert.equal(filterRows(models, '  ').length, 4);
  // 标点、空白不算（2026-11-10 项目主人：搜 opus5.5 找不到 claude-opus-5-5；同 im I-191）
  assert.deepEqual(filterRows(models, 'qwen37').map((r) => r.title), ['Qwen3.7 Max'], '不打点也对得上');
  assert.deepEqual(filterRows(models, 'GLM 5-3').map((r) => r.title), ['GLM-5.3-Flash'], '点换成横线、大写也对得上');
  assert.deepEqual(filterRows(models, 'v4.1flash').map((r) => r.ref).length, 2, '名字里的空格也跳过');
  assert.equal(filterRows(models, '- .').length, 4, '只有标点的那一段不算');
  assert.deepEqual(filterRows(models, 'workbuddy max').map((r) => r.ref), [], '几段都要在同一个模型上有');
});

test('框下面那一截写显示名和供应商的显示名（重名的也写显示名，悬停写完整的）；找不到的写模型名；池、没有列表的照原样', () => {
  const named = (name, display) => ({ model: name, ref: `gateway/${name}`, facts: { name: { value: display } }, state: 'ok' });
  const list = { providers: [{ id: 'gateway', name: { value: 'Gateway', from: 'config' }, models: [
    named('relaypass/relay-free/mimo-v2.6-flash', 'MiMo-V2.6-Flash'),
    named('a/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'), named('b/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'),
  ] }] };
  assert.deepEqual(footerLabel({ model: 'relaypass/relay-free/mimo-v2.6-flash', endpoint: 'gateway' }, list), { model: 'MiMo-V2.6-Flash', endpoint: 'Gateway', full: 'gateway/relaypass/relay-free/mimo-v2.6-flash' });
  assert.equal(footerLabel({ model: 'a/deepseek-v4.1-flash', endpoint: 'gateway' }, list).model, 'DeepSeek V4.1 Flash', '显示名重了也写显示名');
  assert.deepEqual(footerLabel({ model: 'gone', endpoint: 'gateway' }, list), { model: 'gone', endpoint: 'Gateway', full: 'gateway/gone' }, '列表里找不到这个模型');
  assert.deepEqual(footerLabel({ model: '@duo', endpoint: null }, list), { model: '@duo', endpoint: null });
  assert.deepEqual(footerLabel({ model: 'x', endpoint: 'nope' }, null), { model: 'x', endpoint: 'nope' }, '还没有列表');
});

test('模型池那一页：三个固定池（核心 Q-1）排最前、照旗舰、日常、轻量，写 @旗舰池，暗字里不再接 @flagship（2026-11-09 项目主人，W-1118）；空的暗着选不了', () => {
  const pool = (name, fixed, more = {}) => ({ name, strategy: 'pin', models: [], usable: false, subagent: true, fixed, ...more });
  const { pools } = menuOf({ providers: [], pools: [pool('duo', false), pool('flagship', true, { strategy: 'rotate' }), pool('lite', true), pool('normal', true)] }, null);
  assert.deepEqual(pools.map((r) => [r.ref, r.title, r.desc, r.usable]), [
    ['@flagship', '@旗舰池', '轮流使用', false], ['@normal', '@日常池', '', false], ['@lite', '@轻量池', '', false], ['@duo', '@duo', '', false],
  ]);
  assert.deepEqual(filterRows(pools, '旗舰').map((r) => r.ref), ['@flagship'], '搜显示名找得到');
  assert.deepEqual(filterRows(pools, '@lite').map((r) => r.ref), ['@lite'], '搜池名也找得到');
});

test('框下面那一截用着固定池的：写 @日常池，不写 @normal（2026-11-09 项目主人，W-1118）；人建的池照原样', () => {
  assert.deepEqual(footerLabel(footerOf('@normal'), null), { model: '@日常池', endpoint: null });
  assert.deepEqual(footerLabel(footerOf('@duo'), null), { model: '@duo', endpoint: null });
});

test('固定池的显示名三语同终端：旗舰池、日常池、轻量池，英文 Flagship pool…，日文 フラッグシッププール…（2026-11-09，W-1118）', async () => {
  const { readFileSync } = await import('node:fs');
  const names = (lang) => JSON.parse(readFileSync(new URL(`../resources/text/${lang}.json`, import.meta.url), 'utf8')).model_menu.fixed_pools;
  assert.deepEqual(names('zh'), { flagship: '旗舰池', normal: '日常池', lite: '轻量池' });
  assert.deepEqual(names('en'), { flagship: 'Flagship pool', normal: 'Everyday pool', lite: 'Lite pool' });
  assert.deepEqual(names('ja'), { flagship: 'フラッグシッププール', normal: '日常プール', lite: 'ライトプール' });
});

test('模型池拿空了（核心 8-23 的 usable 是假）：暗着选不了，悬停写原因，下面一行空着（轮流用的只写那一句）', () => {
  const { pools } = menuOf({ ...LIST, pools: [{ name: 'gone', strategy: 'pin', models: [], usable: false }, { name: 'spin', strategy: 'rotate', models: [], usable: false }] }, null);
  assert.deepEqual(pools.map((r) => [r.ref, r.desc, r.usable, r.why]), [['@gone', '', false, '池中没有可用模型'], ['@spin', '轮流使用', false, '池中没有可用模型']]);
});

test('思考程度子菜单展开方向：右边够宽向右，右边不够向左，两边都不够（手机窄屏）叠在主菜单内部', () => {
  assert.equal(subSide({ left: 100, right: 400 }, 150, 1280), 'right');
  assert.equal(subSide({ left: 900, right: 1200 }, 150, 1280), 'left');
  assert.equal(subSide({ left: 110, right: 380 }, 150, 390), 'over');
});


test('冷却中的行：能立刻试一下；没设 key、可用、池不行', () => {
  const { models, pools } = menuOf(LIST, 'dev/deepseek-v4-pro');
  assert.deepEqual(models.map((r) => r.retryable), [false, false, true, false]);
  assert.deepEqual(pools.map((r) => r.retryable), [false, false]);
});

test('立刻试一下发的东西：单个模型、只用一句 user、就这么一点额度', () => {
  assert.deepEqual(probeParams('bigmodel/glm-5.3-flash'), {
    model: 'bigmodel/glm-5.3-flash',
    purpose: 'probe',
    messages: [{ role: 'user', text: '你好。' }],
    max_tokens: 16,
  });
});

test('试过了的结果：成了说一声；不成照核心原话+\'冷却到几点\'', () => {
  assert.equal(probeResultText(true, 'bigmodel/glm-5.3-flash', null), '「bigmodel/glm-5.3-flash」现在可以用了');
  assert.equal(
    probeResultText(false, 'bigmodel/glm-5.3-flash', { message: 'HTTP 403: This model is not available in your country', until: '2026-10-01T14:41:00.000Z' }),
    '「bigmodel/glm-5.3-flash」还不能用：HTTP 403: This model is not available in your country（冷却到 14:41）',
  );
});
