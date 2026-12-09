// @ts-check
//! 软件包 settings（设置页）的纯逻辑：核心的配置清单和最终值合成一页页；写在哪一层、`expect`；带占位的键换成真键；搜索；
//! 清单合法。底料照 2026-10-07 问真核心 `config.schema`、`config.get {all: true}` 回的样子剪的。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPages, listElement, duplicates, LAYER, expectFor, writtenIn, envRef, inputText, search, pagesWithErrors, splitKey, templateOf, realKey, itemFor, shortCount, comboState, COMBO_OTHER } from '../../packages/settings/model.js';
import { problems } from '../../src/kernel/config.js';

const schema = {
  pages: [{ id: 'general', name: '通用' }, { id: 'models', name: '模型' }, { id: 'advanced', name: '高级' }],
  groups: [{ id: 'display', name: '显示', page: 'general' }, { id: 'uses', name: '用途', page: 'models' }, { id: 'providers', name: '供应商', page: 'models' }, { id: 'log', name: '运行日志', page: 'advanced' }],
  items: [
    { key: 'ui.language', type: 'option', control: 'select', name: '界面语言', description: '给你看的字用哪种话', page: 'general', group: 'display', common: true, layers: ['system'], applies: 'now', default: 'auto' },
    { key: 'models.vision', type: 'reference', control: 'text', name: '看图的模型', description: '', page: 'models', group: 'uses', layers: ['system'], applies: 'next_turn' },
    { key: 'models.chat', type: 'reference', control: 'text', name: '主对话的模型', description: '新会话默认用的模型', page: 'models', group: 'uses', common: true, layers: ['system'], applies: 'new_session' },
    { key: 'providers.<id>.base_url', type: 'url', control: 'text', name: '地址', description: '', page: 'models', group: 'providers', layers: ['system'], applies: 'next_turn' },
    { key: 'providers.<id>.models.<model>.window', type: 'int', control: 'number', name: '窗口', description: '', page: 'models', group: 'providers', layers: ['system'], applies: 'next_turn', min: 1, max: 100000000 },
    { key: 'log.level', type: 'option', control: 'select', name: '运行日志的级别', description: '', page: 'advanced', group: 'log', layers: ['system'], applies: 'now', default: 'info' },
  ],
};

const got = {
  items: {
    'ui.language': { layers: [{ origin: { layer: 'default' }, used: true, value: 'auto' }], origin: { layer: 'default' }, value: 'auto' },
    'models.chat': {
      layers: [
        { origin: { file: 'system/settings.toml', layer: 'system', line: 7 }, used: true, value: 'dev/deepseek-v4.1-flash' },
        { origin: { file: 'system/config.toml', layer: 'system', line: 14 }, used: false, value: 'dev/relay-pass/deepseek-v4.1-flash' },
      ],
      origin: { file: 'system/settings.toml', layer: 'system', line: 7 },
      value: 'dev/deepseek-v4.1-flash',
    },
    'providers.dev.base_url': { layers: [{ origin: { file: 'system/config.toml', layer: 'system', line: 6 }, used: true, value: { env: 'MIYU_DEV_BASE_URL' } }], origin: { file: 'system/config.toml', layer: 'system', line: 6 }, value: { env: 'MIYU_DEV_BASE_URL' } },
    'log.level': { layers: [{ origin: { layer: 'default' }, used: true, value: 'info' }], origin: { layer: 'default' }, value: 'info' },
  },
  problems: [
    { code: 'env_not_set', key: 'providers.dev.base_url', level: 'warning', message: '引用的环境变量没有设置。' },
    { code: 'bad_format', key: 'log.level', level: 'error', message: 'log.level 只能是 error、warn……' },
    { code: 'syntax', level: 'error', message: 'TOML 语法错误：expected `=`' },
  ],
};

test('合成一页页：照 pages、groups 的先后；组里常用的排前面；带占位的项不列；问题挂在那一项上，对不上哪一项的放在「高级」页顶上', () => {
  const pages = buildPages(schema, got);
  assert.deepEqual(pages.map((p) => p.id), ['general', 'models', 'advanced']);
  const models = pages[1];
  assert.deepEqual(models.groups.map((g) => g.id), ['uses'], '供应商那一组只有带占位的项：不列');
  assert.deepEqual(models.groups[0].items.map((i) => i.key), ['models.chat', 'models.vision'], '常用的在前');
  assert.equal(models.groups[0].items[0].entry?.value, 'dev/deepseek-v4.1-flash');
  assert.equal(models.groups[0].items[1].entry, null, '哪一层都没写、没有默认值的：没有最终值');
  const log = pages[2].groups[0].items[0];
  assert.deepEqual(log.problems.map((p) => p.code), ['bad_format']);
  assert.deepEqual(pages[2].problems.map((p) => p.code), ['syntax'], '带占位那几项的问题（env_not_set）不算对不上');
  assert.deepEqual([...pagesWithErrors(pages)], ['advanced']);
});

test('写在哪一层：只有系统配置一份（核心 SU-3上）；expect 照这一层写着的，没写的是 {}', () => {
  assert.equal(LAYER, 'system');
  assert.deepEqual(expectFor(got.items['models.chat'], 'system'), { value: 'dev/deepseek-v4.1-flash' });
  assert.deepEqual(expectFor(got.items['ui.language'], 'system'), {});
  assert.deepEqual(expectFor(null, 'system'), {});
  assert.deepEqual(expectFor({ layers: [{ origin: { layer: 'system' }, used: true, value: 1 }] }, 'system'), { value: 1 }, '小数项写着整数值的照样带（核心照数值比，8-3 再补）');
  assert.equal(writtenIn(got.items['models.chat'], 'system'), true, '写过的能恢复默认');
  assert.equal(writtenIn(got.items['ui.language'], 'system'), false);
});

test('环境变量引用、控件里的字', () => {
  assert.equal(envRef({ env: 'MIYU_DEV_BASE_URL' }), 'MIYU_DEV_BASE_URL');
  assert.equal(envRef('https://x'), null);
  assert.deepEqual([inputText(null), inputText('10m'), inputText(3), inputText(true), inputText(['a'])], ['', '10m', '3', 'true', '["a"]']);
});

test('搜索：名字、键、说明都算，不分大小写，跨页；空的不搜', () => {
  const pages = buildPages(schema, got);
  assert.deepEqual(search(pages, '模型').map((f) => f.item.key), ['models.chat', 'models.vision']);
  assert.deepEqual(search(pages, 'LOG').map((f) => f.item.key), ['log.level']);
  assert.deepEqual(search(pages, '默认用').map((f) => f.page.id), ['models'], '说明里的字也算');
  assert.deepEqual(search(pages, '  '), []);
});

test('带占位的键：拆键认双引号，真键对得上哪一项，人起的名字照 TOML 写（带斜杠、点的加引号）', () => {
  assert.deepEqual(splitKey('providers.dev.models."relay-pass/deepseek-v4.1-flash".window'), ['providers', 'dev', 'models', 'relay-pass/deepseek-v4.1-flash', 'window']);
  assert.equal(templateOf('providers.dev.base_url', schema.items)?.key, 'providers.<id>.base_url');
  assert.equal(templateOf('ui.language', schema.items), null);
  assert.equal(realKey('providers.<id>.models.<model>.window', { id: 'dev', model: 'relay-pass/deepseek-v4.1-flash' }), 'providers.dev.models."relay-pass/deepseek-v4.1-flash".window');
  assert.equal(realKey('providers.<id>.models.<model>.window', { id: 'dev', model: 'deepseek-v4-pro' }), 'providers.dev.models.deepseek-v4-pro.window');
  const item = itemFor(schema, got, 'providers.<id>.base_url', { id: 'dev' });
  assert.equal(item?.key, 'providers.dev.base_url');
  assert.deepEqual(item?.entry?.value, { env: 'MIYU_DEV_BASE_URL' });
  assert.deepEqual(item?.problems.map((p) => p.code), ['env_not_set']);
  const window = itemFor(schema, got, 'providers.<id>.models.<model>.window', { id: 'dev', model: 'x' }, { value: 1000000 });
  assert.deepEqual([window?.entry, window?.fact?.value], [null, 1000000], '配置里没写的带上目录给的值');
  assert.equal(itemFor(schema, got, 'no.such', {}), null);
});

test('大数写短', () => {
  assert.deepEqual([shortCount(1000000), shortCount(128000), shortCount(131072), shortCount(300), shortCount(undefined)], ['1M', '128k', '131.1k', '300', '']);
});

test('清单合法：出厂值过得了自己的校验；有用到的字', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../packages/settings/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(problems(manifest.settings), []);
  assert.ok(manifest.text.zh.layers.none && manifest.text.zh.models.tabs.pools);
});

test('项少的页并进别的页、个别组挪页；并掉的页不单列，空了的页不列', () => {
  const pages = buildPages(schema, got, { merge: { models: 'general' }, moveGroups: { log: 'general' } });
  assert.deepEqual(pages.map((p) => p.id), ['general', 'advanced'], '模型页并进通用；高级页只剩对不上哪一项的那条问题');
  assert.deepEqual(pages[0].groups.map((g) => g.id), ['display', 'uses', 'log'], '组照 groups 的先后，组名照留');
  assert.deepEqual(pages[1].groups, []);
  const none = buildPages(schema, { items: got.items, problems: [] }, { merge: { models: 'general' }, moveGroups: { log: 'general' } });
  assert.deepEqual(none.map((p) => p.id), ['general'], '一项都没有、也没有问题的页不列');
});

test('网页自己的高级项单独成组放进「高级」页最后；旧核心没有这一页的留在原来的组（2026-12-10 主人：运行状态行自定义词）', () => {
  const web = (key) => ({ key, type: 'bool', control: 'toggle', name: key, description: '', page: 'packages', group: 'webui', layers: ['system'], applies: 'now' });
  const extra = {
    pages: [...schema.pages, { id: 'packages', name: '软件包' }],
    groups: [...schema.groups, { id: 'webui', name: '网页界面', page: 'packages' }],
    items: [...schema.items, web('web.port'), web('web.status_words'), web('web.status_words_only')],
  };
  const ownGroups = [{ prefix: 'web.status_words', id: 'status_line', name: '运行状态行', page: 'advanced' }];
  const pages = buildPages(extra, { items: got.items, problems: [] }, { ownGroups });
  const advanced = pages.find((p) => p.id === 'advanced');
  assert.deepEqual(advanced?.groups.map((g) => g.id), ['log', 'status_line'], '排在核心的几组后面');
  assert.deepEqual(advanced?.groups[1].items.map((i) => i.key), ['web.status_words', 'web.status_words_only']);
  assert.equal(advanced?.groups[1].name, '运行状态行');
  assert.deepEqual(pages.find((p) => p.id === 'packages')?.groups[0].items.map((i) => i.key), ['web.port'], '挪走的不在原来的组里重复');
  const old = buildPages({ ...extra, pages: extra.pages.filter((p) => p.id !== 'advanced') }, { items: got.items, problems: [] }, { ownGroups });
  assert.deepEqual(old.find((p) => p.id === 'packages')?.groups[0].items.map((i) => i.key), ['web.port', 'web.status_words', 'web.status_words_only']);
});

test('同一家里重了的显示名', () => {
  assert.deepEqual([...duplicates(['DeepSeek V4.1 Flash', 'GLM', 'DeepSeek V4.1 Flash', 'DeepSeek V4.1 Flash'])], ['DeepSeek V4.1 Flash']);
  assert.deepEqual([...duplicates(['a', 'b'])], []);
});

test('别的头的项不列：键名以 hide 里的开头的（tui.），连它的问题也不挂；不认识的键不提示（2026-12-07 主人：「应该是不再显示」），整份写坏了照提示', () => {
  const extra = {
    ...schema,
    groups: [...schema.groups, { id: 'tui', name: '终端界面', page: 'general' }],
    items: [...schema.items, { key: 'tui.startup', type: 'option', control: 'select', name: '启动时打开', description: '', page: 'general', group: 'tui', layers: ['system'], applies: 'head_start' }],
  };
  const withBad = { items: got.items, problems: [{ key: 'tui.startup', level: 'error', message: '写错了' }, { key: 'tui.gone', code: 'unknown_key', level: 'warning', message: '配置项 tui.gone 不存在' }, { code: 'syntax', level: 'error', message: '第 3 行写坏了' }] };
  const shown = buildPages(extra, withBad, { hide: ['tui.'] });
  assert.deepEqual(shown[0].groups.map((g) => g.id), ['display']);
  assert.deepEqual(shown.flatMap((p) => p.problems).map((p) => p.message), ['第 3 行写坏了'], '别的头的项的问题不挂；不认识的键（撤掉的设置、卸掉的包留下的）不提示；整份写坏了照提示');
  assert.deepEqual(buildPages(extra, withBad)[0].groups.map((g) => g.id), ['display', 'tui'], '不写 hide 的照列');
});

test('供应商的表：编号的写法、密钥存成的新名字、要发的几项（带 expect，空着的删、新建的不写空的，密钥 keep 不动）', async () => {
  const { validId, secretName, providerChanges, moveMember, poolRemoval } = await import('../../packages/settings/model.js');
  assert.deepEqual(['dev', 'my-api_2', 'Dev', '2x', '', 'a'.repeat(33)].map(validId), [true, true, false, false, false, false]);
  assert.equal(secretName('dev', 1700000000000), 'dev-loyw3v28');
  const got = { items: { 'providers.dev.name': { layers: [{ origin: { layer: 'system' }, used: true, value: '开发' }], value: '开发' } } };
  const edit = providerChanges('dev', { name: '', base_url: 'https://x/v1', driver: 'openai-chat', key: { kind: 'keep', value: '' } }, got, 'system', null);
  assert.deepEqual(edit, [
    { key: 'providers.dev.name', unset: true, expect: { value: '开发' } },
    { key: 'providers.dev.base_url', input: 'https://x/v1', expect: {} },
    { key: 'providers.dev.driver', value: 'openai-chat', expect: {} },
  ]);
  const fresh = providerChanges('new-one', { name: '', base_url: '', driver: 'anthropic', key: { kind: 'secret', value: 'sk-…' } }, { items: {} }, 'system', 'new-one-x');
  assert.deepEqual(fresh.map((c) => c.key), ['providers.new-one.driver', 'providers.new-one.key'], '新建的空着的不写');
  assert.deepEqual(fresh[1].value, { secret: 'new-one-x' }, '明文不进配置，只写密钥的名字；一家一个 key（核心 8-25）');
  const env = providerChanges('dev', { name: '', base_url: '', driver: '', key: { kind: 'env', value: ' KEY ' } }, { items: {} }, 'system', null);
  assert.deepEqual(env, [{ key: 'providers.dev.key', value: { env: 'KEY' }, expect: {} }]);
  const urlKept = providerChanges('dev', { name: '', base_url: null, driver: '', key: { kind: 'keep', value: '' } }, { items: { 'providers.dev.base_url': { layers: [{ origin: { layer: 'system' }, used: true, value: { env: 'U' } }] } } }, 'system', null);
  assert.deepEqual(urlKept, [], '地址是 null（原来是环境变量、框空着）的不动');
  assert.deepEqual(moveMember(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(moveMember(['a', 'b'], 0, -1), ['a', 'b'], '到头了不动');
  const pools = { items: {
    'pools.fast.models': { layers: [{ origin: { layer: 'system' }, used: true, value: [] }] },
    'pools.fast.strategy': { layers: [{ origin: { layer: 'project' }, used: true, value: 'pin' }] },
    'pools.faster.models': { layers: [{ origin: { layer: 'system' }, used: true, value: [] }] },
  } };
  assert.deepEqual(poolRemoval('fast', pools, 'system'), [{ key: 'pools.fast.models', unset: true, expect: { value: [] } }], '只删这一层写着的，不碰同前缀的别的池');
});

test('删一家供应商：这一层写着的 providers.<id>.* 各一条 unset，不碰同前缀的别家、别的层（2026-10-19）', async () => {
  const { providerRemoval } = await import('../../packages/settings/model.js');
  const at = (layer, value) => ({ layers: [{ origin: { layer }, used: true, value }], value });
  const got = { items: {
    'providers.dev.base_url': at('system', 'https://x/v1'), 'providers.dev.key': at('system', { env: 'K' }),
    'providers.dev2.base_url': at('system', 'https://y/v1'), 'providers.proj.base_url': at('project', 'https://z/v1'),
  } };
  assert.deepEqual(providerRemoval('dev', got, 'system').map((c) => c.key), ['providers.dev.base_url', 'providers.dev.key']);
  assert.ok(providerRemoval('dev', got, 'system').every((c) => c.unset === true));
  assert.deepEqual(providerRemoval('proj', got, 'system'), [], '别的层写的不删');
});

test('找模型：显示名、模型名、供应商名都算，空格分开的几段都要有，不分大小写；空的全给', async () => {
  const { filterModels } = await import('../../packages/settings/model.js');
  const rows = [
    { name: 'DeepSeek V4.1 Flash', model: 'relay-pass/deepseek-v4.1-flash', provider: 'gateway' },
    { name: 'GLM-5.3', model: 'relaypass/relay-pass/glm-5.3', provider: 'gateway' },
    { name: 'DeepSeek V4 Pro', model: 'deepseek-v4-pro', provider: 'DeepSeek' },
  ];
  assert.equal(filterModels(rows, '').length, 3);
  assert.deepEqual(filterModels(rows, 'glm').map((r) => r.name), ['GLM-5.3']);
  assert.deepEqual(filterModels(rows, 'deepseek GATEWAY').map((r) => r.name), ['DeepSeek V4.1 Flash'], '几段都要有');
  assert.deepEqual(filterModels(rows, 'v4-pro').map((r) => r.provider), ['DeepSeek'], '模型名也算');
});

test('网页包的设置项只列有控件能改的：json、map、list 不列', async () => {
  const { editableKeys } = await import('../../packages/settings/model.js');
  const settings = { a: { type: 'number' }, words: { type: 'json' }, b: { type: 'boolean' }, m: { type: 'map' }, l: { type: 'list' }, c: { type: 'color' }, d: { type: 'duration' } };
  assert.deepEqual(editableKeys(settings), ['a', 'b', 'c', 'd']);
  assert.deepEqual(editableKeys({ only: { type: 'json' } }), [], '全是复杂项的一项都不列（不出展开箭头）');
  assert.deepEqual(editableKeys(undefined), []);
});

test('扩展「运行」那一行：关着的只写关着（不管上一次为什么停）；开着的照状态、停了照原因、认不出的原因写停了；几秒后再试照毫秒算', async () => {
  const { stateText } = await import('../../packages/settings/extensions.js');
  // 字表里有的交 <键>；没有的照真的 text() 交回键本身
  const t = (key, f) => (key === 'ext.reason.weird' ? key : `<${key}${f ? JSON.stringify(f) : ''}>`);
  assert.equal(stateText(t, { package: 'x', name: 'x', on: false, state: 'stopped', reason: 'not_installed' }), '<ext.state.off>');
  assert.equal(stateText(t, { package: 'x', name: 'x', on: true, state: 'running' }), '<ext.state.running>');
  assert.equal(stateText(t, { package: 'x', name: 'x', on: true, state: 'stopped', reason: 'needs_approval' }), '<ext.reason.needs_approval>');
  assert.equal(stateText(t, { package: 'x', name: 'x', on: true, state: 'stopped', reason: 'weird' }), '<ext.state.stopped>');
  assert.equal(stateText(t, { package: 'x', on: true, state: 'off' }), '<ext.state.off>');
  // 开着、停了的算故障（核心 SU-2下 起没有空闲退出的 retired 了）
  const { failed } = await import('../../packages/settings/extensions.js');
  assert.equal(failed({ on: true, state: 'stopped', reason: 'failed_repeatedly' }), true);
  assert.equal(failed({ on: false, state: 'stopped' }), false);
  // 人用「停止」停掉的（核心 EX-9，`reason: requested`）不算出错，不用报错的红（rc.11 实测）
  assert.equal(failed({ on: true, state: 'stopped', reason: 'requested' }), false);
  const { runAction } = await import('../../packages/settings/extensions.js');
  assert.deepEqual(runAction({ on: true, state: 'running' }), ['extension.stop', 'ext.stop']);
  assert.deepEqual(runAction({ on: true, state: 'waiting' }), ['extension.stop', 'ext.stop'], '在等重试的也能停');
  assert.deepEqual(runAction({ on: true, state: 'stopped', reason: 'requested' }), ['extension.start', 'ext.start']);
  assert.equal(runAction({ on: false, state: 'off' }), null, '关着的没有');
  assert.equal(stateText(t, { package: 'x', name: 'x', on: true, state: 'waiting', retry_in: 2500, failures: 2 }), '<ext.state.waiting{"seconds":3,"failures":2}>');
});

test('扩展的状态推过来：软件包列表那一项的状态、开关跟着换；关着的算 off、waiting 算 starting；程序不在的不动', async () => {
  const { followExtension } = await import('../../packages/settings/core-packages.js');
  const dialog = { packages: [
    { package: 'onebot', kind: 'process', status: 'off', enabled: false },
    { package: 'gone', kind: 'process', status: 'program_missing', enabled: false },
  ] };
  assert.equal(followExtension(dialog, { package: 'onebot', on: true, state: 'waiting' }), true);
  assert.deepEqual([dialog.packages[0].status, dialog.packages[0].enabled], ['starting', true]);
  assert.equal(followExtension(dialog, { package: 'onebot', on: true, state: 'starting' }), false, '一样的不换');
  assert.equal(followExtension(dialog, { package: 'onebot', on: true, state: 'running' }), true);
  assert.equal(dialog.packages[0].status, 'running');
  assert.equal(followExtension(dialog, { package: 'onebot', on: false, state: 'stopped' }), true);
  assert.deepEqual([dialog.packages[0].status, dialog.packages[0].enabled], ['off', false]);
  assert.equal(followExtension(dialog, { package: 'gone', on: true, state: 'running' }), false);
  assert.equal(followExtension(dialog, { package: 'nope', on: true, state: 'running' }), false);
});

test('选模型的项的下拉：模型照显示名，有好几家的写是哪一家；能用的模型池写 @名字，用不了的不列；没有 ref 的不列', async () => {
  const { referenceOptions } = await import('../../packages/settings/model.js');
  const list = {
    providers: [
      { id: 'a', name: 'DeepSeek', models: [{ ref: 'a/flash', model: 'flash', facts: { name: { value: 'Flash' } } }, { model: 'broken' }] },
      { id: 'b', name: { value: 'Other' }, models: [{ ref: 'b/x', model: 'x' }] },
    ],
    pools: [{ name: 'fast', usable: true }, { name: 'empty', usable: false }],
  };
  assert.deepEqual(referenceOptions(list), [
    { value: 'a/flash', name: 'Flash', note: 'DeepSeek' },
    { value: 'b/x', name: 'x', note: 'Other' },
    { value: '@fast', name: '@fast' },
  ]);
  assert.deepEqual(referenceOptions({ providers: [{ id: 'a', models: [{ ref: 'a/m', model: 'm' }] }] }), [{ value: 'a/m', name: 'm' }], '只有一家的不写是哪一家');
  assert.deepEqual(referenceOptions(null), []);
});

test('供应商页（2026-10-11 改版）：地址的主机名、只换密钥的那一条改动、选模型按供应商分组', async () => {
  const { hostOf, keyChange, pickGroups } = await import('../../packages/settings/model.js');
  assert.equal(hostOf('https://api.deepseek.com/v1'), 'api.deepseek.com');
  assert.equal(hostOf('http://192.0.2.10:3425/v1'), '192.0.2.10:3425');
  assert.equal(hostOf({ env: 'MIYU_URL' }), null, '写成环境变量的不写主机名');
  assert.equal(hostOf('不是地址'), null);
  const got = { items: { 'providers.ds.key': { layers: [{ origin: { layer: 'system' }, used: true, value: { env: 'A' } }], origin: { layer: 'system' }, value: { env: 'A' } } } };
  const [change] = keyChange('ds', { secret: 'ds-1' }, got, 'system');
  assert.equal(change.key, 'providers.ds.key');
  assert.deepEqual(change.value, { secret: 'ds-1' });
  assert.ok(change.expect, '带着这一层读到的 expect');
  assert.equal(keyChange('a.b', { env: 'X' }, { items: {} }, 'system')[0].key, 'providers."a.b".key', '编号里有点的加引号');
  const providers = [
    { id: 'a', models: [{ model: 'x', name: 'X', vision: true }, { model: 'x2', name: 'X', vision: false }] },
    { id: 'b', models: [{ model: 'y', name: 'Y', vision: false }] },
    { id: 'c', models: [] },
  ];
  const all = pickGroups(providers, () => true, (m) => m.name);
  assert.deepEqual(all.map((g) => g.provider.id), ['a', 'b'], '一个模型都没有的家不列');
  assert.deepEqual(all[0].models.map((r) => r.dup), [true, true], '同一家里名字重了的标出来');
  const seeing = pickGroups(providers, (m) => m.vision, (m) => m.name);
  assert.deepEqual(seeing.map((g) => [g.provider.id, g.models.length]), [['a', 1]], '看图的只列看得了图的');
});

test('同名的几家：标出来，地址从哪来（主机名、$环境变量）', async () => {
  const { whereOf, sameNamed } = await import('../../packages/settings/model.js');
  assert.equal(whereOf('https://api.deepseek.com'), 'api.deepseek.com');
  assert.equal(whereOf({ env: 'MIYU_DEV_BASE_URL' }), '$MIYU_DEV_BASE_URL');
  assert.equal(whereOf(null), null);
  const same = sameNamed([{ id: 'deepseek', name: { value: 'DeepSeek' } }, { id: 'dev', name: { value: 'DeepSeek' } }, { id: 'fake', name: { value: 'fake' } }]);
  assert.deepEqual([...same].sort(), ['deepseek', 'dev']);
});

test('软件包列表的推送：整项换、空的拿掉、新的照编号排进去；有服务停了（包开着）', async () => {
  const { applyPackageChange, mcpStopped } = await import('../../packages/settings/model.js');
  const list = [{ package: 'a', v: 1 }, { package: 'c', v: 1 }];
  assert.deepEqual(applyPackageChange(list, 'a', { package: 'a', v: 2 }), [{ package: 'a', v: 2 }, { package: 'c', v: 1 }]);
  assert.deepEqual(applyPackageChange(list, 'c', null), [{ package: 'a', v: 1 }]);
  assert.deepEqual(applyPackageChange(list, 'b', { package: 'b', v: 1 }).map((p) => p.package), ['a', 'b', 'c']);
  assert.equal(mcpStopped({ enabled: true, mcp: [{ name: 'x', state: 'running' }, { name: 'y', state: 'stopped' }] }), true);
  assert.equal(mcpStopped({ enabled: false, mcp: [{ name: 'y', state: 'stopped' }] }), false, '关着的不算');
  assert.equal(mcpStopped({ enabled: true }), false);
  // 要浏览器登录的另算「服务需要登录」（核心 X-42 上）
  const { mcpNeedsLogin } = await import('../../packages/settings/model.js');
  const login = { enabled: true, mcp: [{ name: 'notion', state: 'stopped', reason: 'needs_login' }] };
  assert.equal(mcpStopped(login), false);
  assert.equal(mcpNeedsLogin(login), true);
  assert.equal(mcpNeedsLogin({ ...login, enabled: false }), false, '关着的不算');
});

test('依赖的编号换成名字：列表里有名字的照名字，没装的照编号，先后照原样；三种语言都有「缺少依赖」（核心 F-11）', async () => {
  const { packageNames } = await import('../../packages/settings/model.js');
  const list = [{ package: 'onebot', name: '接入QQ' }, { package: 'nameless' }];
  assert.deepEqual(packageNames(list, ['ghost', 'onebot', 'nameless']), ['ghost', '接入QQ', 'nameless']);
  assert.deepEqual(packageNames(null, ['onebot']), ['onebot']);
  // 带版本下限的（核心 PK-2，W-1103）：照 `>=` 前面的编号查名字，下限接在后面；没装的照原文
  assert.deepEqual(packageNames(list, ['onebot>=1.2.0', 'ghost>=2.0', 'nameless>=0.1']), ['接入QQ >=1.2.0', 'ghost>=2.0', 'nameless>=0.1']);
  const manifest = JSON.parse(readFileSync(new URL('../../packages/settings/manifest.json', import.meta.url), 'utf8'));
  for (const lang of ['zh', 'en', 'ja']) {
    const pkg = manifest.text[lang].pkg;
    assert.ok(pkg.status.depends_missing && pkg.sep, lang);
    assert.ok(pkg.depends_missing.includes('{names}') && pkg.depended.includes('{names}'), lang);
  }
});

test('个人设置里的 MCP 服务推来一项：换掉同名的、新的接在后面、null 拿掉；被替代的服务不算停下（核心 F-9 补）', async () => {
  const { applyServerChange, mcpStopped } = await import('../../packages/settings/model.js');
  const list = [{ name: 'a', state: 'running' }, { name: 'b', state: 'stopped' }];
  assert.deepEqual(applyServerChange(list, 'b', { name: 'b', state: 'running' }).map((s) => `${s.name}:${s.state}`), ['a:running', 'b:running']);
  assert.deepEqual(applyServerChange(list, 'c', { name: 'c', state: 'starting' }).map((s) => s.name), ['a', 'b', 'c']);
  assert.deepEqual(applyServerChange(list, 'a', null).map((s) => s.name), ['b']);
  assert.equal(mcpStopped({ enabled: true, mcp: [{ name: 'x', state: 'stopped', covered: true }] }), false, '被替代的照旧 off/stopped 也不报「服务已停止」');
  assert.equal(mcpStopped({ enabled: true, mcp: [{ name: 'x', state: 'stopped' }] }), true);
});

test('测试连接那一行：只列了模型的写列出几个，发了一句的写模型和首字，要模型名的接一句怎么再测（核心 8-11 五补）', async () => {
  const { testLine } = await import('../../packages/settings/model-bits.js');
  const ctx = { text: (k, f) => `${k}${f ? JSON.stringify(f) : ''}` };
  assert.equal(testLine(ctx, { ok: true, checked: 'list', models: ['a', 'b'], model: 'a' }), 'models.test_listed{"count":2}');
  assert.equal(testLine(ctx, { ok: true, checked: 'request', models: [], model: 'm', first_token_ms: 812 }), 'models.test_ok{"model":"m","ms":812}');
  assert.equal(testLine(ctx, { ok: false, stage: 'list', need_model: true, error: { message: 'not found' } }), 'not found · models.test_need_model');
  assert.equal(testLine(ctx, { ok: false, stage: 'list', error: { class: 'auth', message: 'bad key' } }), 'bad key');
});

test('下拉加「其他」手写（combo，核心 P-9 补）：没设停在「不设」，在建议里的停在那一项，不在的停在「其他」、那一行字里是它', () => {
  const langs = ['简体中文', 'English', '日本語'];
  assert.deepEqual(comboState(langs, undefined), { choice: null, custom: '' });
  assert.deepEqual(comboState(langs, ''), { choice: null, custom: '' });
  assert.deepEqual(comboState(langs, 'English'), { choice: 'English', custom: '' });
  assert.deepEqual(comboState(langs, '粤语'), { choice: COMBO_OTHER, custom: '粤语' });
  assert.deepEqual(comboState([], '粤语'), { choice: COMBO_OTHER, custom: '粤语' });
});

test('列表加的一个元素：int、float 的照数交，读不成数的、太大的整数照原样交给核心说错；别的照字（接入QQ的群白名单，2026-10-17）', () => {
  assert.equal(listElement('int', '123456789'), 123456789);
  assert.equal(listElement('int', '-3'), -3);
  assert.equal(listElement('int', '12a'), '12a');
  assert.equal(listElement('int', '1.5'), '1.5');
  assert.equal(listElement('int', '99999999999999999999'), '99999999999999999999');
  assert.equal(listElement('float', '0.5'), 0.5);
  assert.equal(listElement('float', 'x'), 'x');
  assert.equal(listElement('text', '123'), '123');
  assert.equal(listElement(undefined, '123'), '123');
});

test('模型池的先后（核心 Q-1）：三个固定池排最前、照旗舰、日常、轻量（2026-10-26 项目主人）；人建的照原来的先后在后面', async () => {
  const { poolOrder } = await import('../../packages/settings/model.js');
  const got = poolOrder([{ name: 'duo' }, { name: 'flagship', fixed: true }, { name: 'aaa' }, { name: 'lite', fixed: true }, { name: 'normal', fixed: true }]);
  assert.deepEqual(got.map((p) => p.name), ['flagship', 'normal', 'lite', 'duo', 'aaa']);
  assert.deepEqual(poolOrder([{ name: 'b' }, { name: 'a' }]).map((p) => p.name), ['b', 'a'], '旧核心（没有 fixed）照原样');
});

test('软件包的开关：必需的写「必需」，别的都是总闸（核心 UX-1补：每个包都有开关）', async () => {
  const { pkgSwitch } = await import('../../packages/settings/model.js');
  const p = { package: 'kit', enabled: true };
  assert.deepEqual(pkgSwitch(p), { kind: 'system' });
  assert.deepEqual(pkgSwitch({ package: 'x' }), { kind: 'system' }, '没有 enabled 那一格的也有');
  assert.deepEqual(pkgSwitch({ ...p, required: true }), { kind: 'required' });
});

test('软件包页的组：没在搜时组里的包拿出来收成一组（照 groups 的先后，空的不交）；搜着、旧核心没有 groups 的照旧单列（2026-10-27 项目主人）', async () => {
  const { pkgGroupsOf } = await import('../../packages/settings/model.js');
  const rows = [{ package: 'read', groups: ['basesystem'] }, { package: 'net' }, { package: 'shell', groups: ['basesystem'] }, { package: 'x', groups: ['other'] }];
  const groups = [{ id: 'basesystem', name: '基础系统' }, { id: 'empty', name: '空的' }];
  const got = pkgGroupsOf(rows, groups, '');
  assert.deepEqual(got.rows.map((p) => p.package), ['net', 'x'], '不认得的组照单列');
  assert.deepEqual(got.groups.map((g) => [g.group.id, g.members.map((p) => p.package)]), [['basesystem', ['read', 'shell']]]);
  assert.deepEqual(pkgGroupsOf(rows, groups, '读').rows.length, 4, '在搜：全单列');
  assert.deepEqual(pkgGroupsOf(rows, [], '').rows.length, 4, '旧核心');
  assert.deepEqual(pkgGroupsOf(rows, undefined, '').groups, []);
});

test('点进去的一层能叠：child 的叠在上面，返回一层一层退；换页、搜索全收掉', async () => {
  const { Subpage } = await import('../../packages/settings/subpage.js');
  const sub = new Subpage();
  const left = [];
  sub.open('基础系统', () => null, 120, { leave: () => left.push('group') });
  sub.open('读文件', () => null, 30, { child: true, leave: () => left.push('read') });
  assert.equal(sub.page?.title, '读文件');
  assert.equal(sub.close(), 30);
  assert.equal(sub.page?.title, '基础系统', '回到组那一层');
  assert.equal(sub.close(), 120);
  assert.equal(sub.page, null);
  assert.deepEqual(left, ['read', 'group']);
  sub.open('a', () => null, 0);
  sub.open('b', () => null, 0, { child: true });
  sub.open('c', () => null, 0);
  assert.equal(sub.below.length, 0, '不是 child 的换掉整叠');
  sub.open('d', () => null, 0, { child: true });
  sub.closeAll();
  assert.equal(sub.page, null);
});

test('池的调用方式照清单的 options 列（核心 Q-4 上多了 ordered 照先后），认不得的不列，旧核心照旧两段', async () => {
  const { strategiesOf } = await import('../../packages/settings/model.js');
  assert.deepEqual(strategiesOf({ options: [{ value: 'pin' }, { value: 'rotate' }, { value: 'ordered' }] }), ['pin', 'rotate', 'ordered']);
  assert.deepEqual(strategiesOf({ options: [{ value: 'pin' }, { value: 'later' }] }), ['pin']);
  assert.deepEqual(strategiesOf({}), ['pin', 'rotate']);
  assert.deepEqual(strategiesOf(null), ['pin', 'rotate']);
});

test('带 mcp 的包标成 MCP', async () => {
  const { pkgTag } = await import('../../packages/settings/model.js');
  assert.equal(pkgTag({ kind: 'bundle', mcp: [{ name: 'echo', state: 'running' }] }), 'mcp');
});

test('「允许局域网访问」照 web.listen 认开没开：回环（127.*、::1、localhost、空的）是关，0.0.0.0、这台电脑的某一个地址是开', async () => {
  const { loopbackOnly } = await import('../../packages/settings/account.js');
  for (const v of ['127.0.0.1', '127.0.1.1', '::1', '[::1]', 'localhost', ' LOCALHOST ', '', undefined, null]) assert.equal(loopbackOnly(v), true, String(v));
  for (const v of ['0.0.0.0', '192.168.1.5', '::']) assert.equal(loopbackOnly(v), false, v);
});

// W-1153（2026-11-11 项目主人：开关一开就该听所有网卡、没设密码第一次打开弹窗设、二维码卡片上「更多」列全部地址）
test('打开局域网：写的是 0.0.0.0；没设访问密码的先弹窗设，设了的、旧核心不说设没设的直接写', async () => {
  const { ALL, turnOnWay, loopbackOnly } = await import('../../packages/settings/access-model.js');
  assert.equal(ALL, '0.0.0.0');
  assert.equal(loopbackOnly(ALL), false, '写了它开关就是开着');
  assert.equal(turnOnWay(false), 'ask');
  assert.equal(turnOnWay(true), 'write');
  assert.equal(turnOnWay(null), 'write');
  assert.equal(turnOnWay(undefined), 'write');
});

test('别的设备能开的地址：卡上画的是 lan（带它的网卡名），别的网卡的照先后列在「更多地址」里、去掉重的；没有 lan 的什么都不列', async () => {
  const { lanAddrs } = await import('../../packages/settings/access-model.js');
  const info = { lan: 'http://192.168.1.10:8300', lans: [
    { url: 'http://192.168.1.10:8300', card: 'enp5s0' }, { url: 'http://100.64.0.7:8300', card: 'tailscale0' },
    { url: 'http://100.64.0.7:8300', card: 'tailscale0' }, { url: 'http://192.168.1.11:8300' }, { card: 'bad' }, null] };
  assert.deepEqual(lanAddrs(info), {
    main: { url: 'http://192.168.1.10:8300', card: 'enp5s0' },
    others: [{ url: 'http://100.64.0.7:8300', card: 'tailscale0' }, { url: 'http://192.168.1.11:8300', card: null }],
  });
  // 旧的网页软件只有 lan
  assert.deepEqual(lanAddrs({ lan: 'http://192.168.1.10:8300' }), { main: { url: 'http://192.168.1.10:8300', card: null }, others: [] });
  for (const none of [null, undefined, {}, { lans: [{ url: 'http://10.0.0.2:8300' }] }]) assert.deepEqual(lanAddrs(none), { main: null, others: [] });
});

test('端口那一格：1–65535 的整数才收，空的是去掉这一项，别的不收', async () => {
  const { portOf } = await import('../../packages/settings/access-model.js');
  assert.equal(portOf(' 8300 '), 8300);
  assert.equal(portOf('1'), 1);
  assert.equal(portOf('65535'), 65535);
  assert.equal(portOf(''), '');
  assert.equal(portOf('  '), '');
  for (const bad of ['0', '65536', '83a0', '-1', '8300.5', '123456']) assert.equal(portOf(bad), null, bad);
});

// 核心 SG-2（W-1152）：选项由包在运行时给的文字项、不用填号的平台
import { choicesFrom, packageChoices, choiceOptions, asksOwnerNumber } from '../../packages/settings/model.js';

test('choices_from：只认文字项、包名和方法名都写了的；旧核心没有这一格的照文字框', () => {
  assert.deepEqual(choicesFrom({ type: 'text', choices_from: { package: 'say', method: 'voices' } }), { package: 'say', method: 'voices' });
  assert.equal(choicesFrom({ type: 'text' }), null);
  assert.equal(choicesFrom({ type: 'number', choices_from: { package: 'p', method: 'm' } }), null);
  assert.equal(choicesFrom({ type: 'text', choices_from: { package: 'p' } }), null);
});

test('包回的选项：名字没写的照 value，说明暗色写；回空的、不是这个样子的退回文字框（null）', () => {
  assert.deepEqual(packageChoices({ choices: [{ value: 'a', name: '甲', description: '说明' }, { value: 'b' }, { name: '没有值' }] }),
    [{ value: 'a', name: '甲', desc: '说明' }, { value: 'b', name: 'b' }]);
  assert.equal(packageChoices({ choices: [] }), null);
  assert.equal(packageChoices({ choices: 'x' }), null);
  assert.equal(packageChoices(null), null);
});

test('下拉列哪几项：头一项不设；存着的值不在列表里的照样留一项', () => {
  const list = [{ value: 'a', name: '甲' }];
  assert.deepEqual(choiceOptions(list, 'a', '不设'), [{ value: null, name: '不设' }, { value: 'a', name: '甲' }]);
  assert.deepEqual(choiceOptions(list, 'old', '不设').at(-1), { value: 'old', name: 'old' });
  assert.equal(choiceOptions(list, null, '不设').length, 2);
  // 包给的里有空值那一项（W-1208：语音输入的「本机的 SenseVoice」）：它就是不设，照它的名字写，不另列「不设」
  const engines = [{ value: '', name: '本机的 SenseVoice' }, { value: 'deepseek-tools', name: 'DeepSeek 功能全家桶' }];
  assert.deepEqual(choiceOptions(engines, null, '不设'), [{ value: null, name: '本机的 SenseVoice' }, { value: 'deepseek-tools', name: 'DeepSeek 功能全家桶' }]);
  assert.deepEqual(choiceOptions(engines, 'deepseek-tools', '不设').length, 2);
});

test('终端管理员的号那一块：接平台的画；带 owner_builtin 的（voice）不画；旧核心没这一格的照旧画', () => {
  assert.equal(asksOwnerNumber({ platform: 'qq' }), true);
  assert.equal(asksOwnerNumber({ platform: 'voice', owner_builtin: true }), false);
  assert.equal(asksOwnerNumber({ platform: 'telegram', owner_builtin: false }), true);
  assert.equal(asksOwnerNumber(undefined), false);
});

// W-1153（2026-11-11 项目主人：「每次调整这个开关，都会跳到这一页的最上方」）：重画换上去那一刻内容矮一截（主题卡片晚一步才画），滚动位置被收上去
test('设置页重画以后回到原来滚到的地方：内容还没长够高的先记着，长高了接着去；紧跟着再重画照原来要的，不照被收过的；人动了就不再管', async () => {
  const { ScrollKeeper } = await import('../../packages/settings/keep-scroll.js');
  /** 假的一栏：滚不过 `内容高 - 栏高` */
  const body = { height: 1577, view: 622, top: 0, get scrollTop() { return this.top; }, set scrollTop(v) { this.top = Math.max(0, Math.min(v, this.height - this.view)); } };
  /** @type {{again: () => void, drop: () => void}|null} */
  let watching = null;
  let stops = 0;
  const keep = new ScrollKeeper(body, (again, drop) => { watching = { again, drop }; return () => { watching = null; stops += 1; }; });
  body.scrollTop = 955;
  // 第一次重画：换上去时矮了 404，只滚得到 551
  let want = keep.wanted();
  assert.equal(want, 955);
  body.height = 1173;
  keep.restore(want);
  assert.equal(body.scrollTop, 551, '内容不够高，先到这');
  assert.ok(watching, '开始看内容长高');
  // 还没长高又重画一次（存的回执、网页软件换完监听各画一次）：要回的还是 955，不是 551
  want = keep.wanted();
  assert.equal(want, 955, '照原来要的，不照被收过的');
  keep.restore(want);
  assert.equal(body.scrollTop, 551);
  // 长高了：回到原来的地方，不再看
  body.height = 1577;
  watching?.again();
  assert.equal(body.scrollTop, 955);
  assert.equal(watching, null, '到了就不再看');
  assert.equal(keep.wanted(), 955);
  // 人自己动了：不再把他拉回去
  body.height = 1173;
  keep.restore(955);
  body.scrollTop = 100;
  watching?.drop();
  body.height = 1577;
  assert.equal(body.scrollTop, 100);
  assert.equal(keep.wanted(), 100, '照人滚到的');
  assert.equal(watching, null);
  assert.equal(stops, 2);
  // 放得下的当场到，不看
  keep.restore(300);
  assert.equal(body.scrollTop, 300);
  assert.equal(watching, null);
});

test('组不带说明（核心 SEC-8 撤掉了「受保护的命令」那一组和 groups[].description，2026-12-01）：旧核心还给的也不带；组照 schema 的先后', () => {
  const schema = {
    pages: [{ id: 'advanced', name: '高级' }],
    groups: [
      { id: 'other', name: '别的', page: 'advanced', description: '旧核心给的说明' },
      { id: 'permission', name: '权限', page: 'advanced' },
    ],
    items: [
      { key: 'x.other', group: 'other', name: '别的一项', control: 'toggle', layers: ['system'] },
      { key: 'permission.confirm.timeout', group: 'permission', name: '等人确认多久', control: 'number', layers: ['system'] },
    ],
  };
  const [page] = buildPages(/** @type {any} */ (schema), { items: {}, problems: [] });
  assert.deepEqual(page.groups.map((g) => g.id), ['other', 'permission']);
  assert.equal(page.groups.some((g) => 'description' in g), false);
});

test('改了要重启核心才生效的设置（config.set 回应 keys 的 applies 是 restart，核心 CPU-1）：存成了提示一句；别的生效时机不提示（2026-11-12 项目主人）', async () => {
  const { needsRestart } = await import('../../packages/settings/model.js');
  assert.equal(needsRestart({ keys: { 'core.workers': { applies: 'restart', value: 4 } } }), true);
  assert.equal(needsRestart({ keys: { 'ui.language': { applies: 'now' }, 'compaction.line': { applies: 'next_turn' } } }), false);
  assert.equal(needsRestart({ keys: {} }), false);
  assert.equal(needsRestart(null), false);
});

test('新建模型池：固定、没有成员，子代理能选照白卡上的开关一起写（2026-11-14 主人：新建时没法设子代理可选）；名字特殊的键加引号', async () => {
  const { newPoolChanges } = await import('../../packages/settings/model.js');
  assert.deepEqual(newPoolChanges('fast', true), [
    { key: 'pools.fast.strategy', value: 'pin', expect: {} },
    { key: 'pools.fast.models', value: [], expect: {} },
    { key: 'pools.fast.subagent', value: true, expect: {} },
  ]);
  assert.equal(newPoolChanges('fast', false)[2].value, false);
  assert.equal(newPoolChanges('a.b', false)[0].key, 'pools."a.b".strategy');
});

test('默认模型的对话、多模态两行的名字、说明照核心配置清单里那一项的（2026-11-21 主人：两个头都照核心的字表，ACC-1121-#3）；核心没给的才用网页自己的字', async () => {
  const { useWords } = await import('../../packages/settings/model.js');
  const ctx = { text: (/** @type {string} */ k) => `local:${k}` };
  // 核心 FX-9 改名以后的样子（假的清单，不等核心 main）
  const core = { key: 'models.vision', name: '多模态模型', description: '在对话模型不支持多模态时提供多模态能力' };
  assert.deepEqual(useWords(ctx, core, 'vision'), { name: '多模态模型', description: '在对话模型不支持多模态时提供多模态能力' });
  assert.deepEqual(useWords(ctx, { ...core, name: 'Multimodal model' }, 'vision').name, 'Multimodal model');
  // 核心没给（旧核心、空字）的退回网页自己的字
  assert.deepEqual(useWords(ctx, { key: 'models.vision' }, 'vision'), { name: 'local:models.uses.vision', description: 'local:models.uses.vision_desc' });
  assert.deepEqual(useWords(ctx, { key: 'models.vision', name: '', description: '' }, 'vision'), { name: 'local:models.uses.vision', description: 'local:models.uses.vision_desc' });
  // 对话那一行同样照核心的（2026-11-21 core1 转主人：对话那一行也照核心的字表）；核心没给的照网页的字
  assert.deepEqual(useWords(ctx, { key: 'models.chat', name: '主对话的模型', description: '新会话默认用的模型' }, 'chat'), { name: '主对话的模型', description: '新会话默认用的模型' });
  assert.deepEqual(useWords(ctx, { key: 'models.chat' }, 'chat'), { name: 'local:models.uses.chat', description: 'local:models.uses.chat_desc' });
  // 画这一行的照它取字，不再直接写字表的键
  const src = readFileSync(new URL('../../packages/settings/defaults.js', import.meta.url), 'utf8');
  assert.match(src, /useWords\(ctx, item, which\)/);
  assert.doesNotMatch(src, /models\.uses\.\$\{which\}/);
});

test('网页自己的字里不再有「看图」（W-1241）：留着的「多模态」只是核心没给名字时的后备', () => {
  const text = (/** @type {string} */ pkg) => JSON.parse(readFileSync(new URL(`../../packages/${pkg}/manifest.json`, import.meta.url), 'utf8')).text;
  const all = ['settings', 'usage'].map((p) => JSON.stringify(text(p))).join('')
    + ['zh', 'en', 'ja'].map((l) => readFileSync(new URL(`../../resources/text/${l}.json`, import.meta.url), 'utf8')).join('');
  for (const old of ['看图', '"Images"', '"Vision"', 'can\'t see', '画像を見られない']) assert.ok(!all.includes(old), `还写着 ${old}`);
});

test('选人格、预设、模型、知识库的下拉：第一项写「继承默认设置」，选了照核心的默认（2026-11-22 项目主人）', () => {
  const text = JSON.parse(readFileSync(new URL('../../packages/settings/manifest.json', import.meta.url), 'utf8')).text;
  assert.deepEqual([text.zh.ref_unset, text.en.ref_unset, text.ja.ref_unset], ['继承默认设置', 'Inherit default', 'デフォルト設定を継承']);
});

test('侧栏每一页的图标各不相同（对照报告 B21：「用量」和「软件后台」原来都是 gauge），都在整套图标表里（设置弹窗打开时读整套，`dialog.js`）', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../packages/settings/manifest.json', import.meta.url), 'utf8'));
  const icons = Object.values(manifest.settings.icons.default);
  assert.deepEqual(icons.filter((name, i) => icons.indexOf(name) !== i), [], '重复的图标');
  const bundled = JSON.parse(readFileSync(new URL('../../resources/lucide-all.json', import.meta.url), 'utf8')).icons;
  assert.deepEqual(icons.filter((name) => !(name in bundled)), [], '图标表里没有的');
});

test('换了一页从顶上开始：上一页滚到的位置不带过来（2026-11-21 主人本机：「用量」往下滚过再切到「软件包」，列表停在原来的位置，上面的页签被藏住）', async () => {
  const { ScrollKeeper } = await import('../../packages/settings/keep-scroll.js');
  const body = { top: 0, get scrollTop() { return this.top; }, set scrollTop(v) { this.top = v; } };
  const keep = new ScrollKeeper(body, () => () => {});
  body.scrollTop = 900;
  assert.equal(keep.wanted(), 900, '同一页重画回到原来的地方');
  assert.equal(keep.wanted(true), 0, '换了一页回到顶上');
  keep.restore(1200);
  assert.equal(keep.wanted(true), 0, '上一页还没回到的那一处也不带过来');
});

test('已安装列表的筛选也认英文的一句说明（summary_en，核心 PK-10；2026-12-02 主人：搜 voice 搜不到「朗读」）', async () => {
  const { pkgMatch, pkgWords } = await import('../../packages/settings/model.js');
  const say = { package: 'say', name: '朗读', summary: '把 AI 的回答读出来', name_en: 'Read aloud', summary_en: 'Reads replies aloud with a text-to-speech voice' };
  assert.ok(pkgMatch('voice', ...pkgWords(say)));
  assert.ok(!pkgMatch('voice', ...pkgWords({ ...say, summary_en: undefined })), '没有英文说明的照旧搜不到');
});
