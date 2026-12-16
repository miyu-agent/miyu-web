// @ts-check
//! 设置页的纯逻辑（蓝图 `web.md`「设置页」）：核心的配置清单（`config.schema`）和最终值（`config.get`）合成一页页、一组组的项；
//! 每一项来自哪一层、写在哪一层、`expect` 写什么、搜索对不对得上。不碰 DOM、不发请求。

import { coverOf, shadowed } from '../../src/lib/packages.js';
import { bare } from '../../src/lib/fuzzy.js';

/**
 * @typedef {{key: string, type: string, control: string, name: string, description: string, page: string, group: string,
 *   common?: boolean, layers: string[], applies: string, default?: any, options?: {value: any, name: string}[],
 *   min?: number, max?: number, max_chars?: number, element?: string, suggestions?: string[]}} SchemaItem 清单里的一项（`suggestions`：
 *   控件是 `combo` 的建议值，核心照连接的语言排好先后，核心 P-9 补）
 * @typedef {{origin: {layer: string, file?: string, line?: number, env?: string, from?: string}, used: boolean, value: any}} LayerValue
 * @typedef {{value?: any, origin?: LayerValue['origin'], layers?: LayerValue[]}} Entry `config.get` 里一项的最终值和每一层
 * @typedef {{key?: string, level: string, message: string, file?: string, line?: number}} Problem
 * @typedef {SchemaItem & {entry: Entry|null, problems: Problem[], fact?: {value: any}}} Item 合好的一项（`fact`：配置里没写时模型目录给的值，
 *   模型那一页用）
 * @typedef {{id: string, name: string, items: Item[], sections?: any[]}} Group 合好的组（`sections`：包那一组的分组，W-1141）
 * @typedef {{id: string, name: string, groups: Group[], problems: Problem[]}} Page
 */

/** 键里有人起的名字的项（`providers.<id>.base_url`）不照通用的行画：交给模型那一页的编辑器。 */
export const isTemplate = (key) => key.includes('<');

/**
 * 合成一页页：照 `pages`、`groups` 的先后，组里常用的排前面；带占位的项不列。项少的页并进别的页（`merge`：页 → 并进哪一页），
 * 个别组挪到别的页（`moveGroups`：组 → 哪一页）；并掉的页不再单列。别的头的项（键名以 `hide` 里的哪一个打头，`tui.`）不列（蓝图第 17 条）。
 * 个别项挪到别的页、另起一组（`moveItems`：键名开头 → `页/组`，组名照 `groupName`；2026-12-15 主人：网页的时间线样式放通用页）：
 * 挪走的项带上它在包里那一节的条件（`when`，节的 `shown_when`），画的时候照它藏项、不画节标题。
 * 对不上哪一项的问题挂在 `fallback` 那一页顶上。
 * @param {{pages: {id: string, name: string}[], groups: {id: string, name: string, page: string}[], items: SchemaItem[]}} schema
 * @param {{items: Record<string, Entry>, problems?: Problem[]}} got
 * @param {{fallback?: string, merge?: Record<string, string>, moveGroups?: Record<string, string>, moveItems?: Record<string, string>, groupName?: (id: string) => string, hide?: string[]}} [opts]
 * @returns {Page[]}
 */
export function buildPages(schema, got, opts = {}) {
  const { fallback = 'advanced', merge = {}, moveGroups = {}, moveItems = {}, groupName = (id) => id, hide = [] } = opts;
  /** 挪到哪一页哪一组（`页/组`），不挪的交 `null` @param {string} key */
  const movedTo = (key) => Object.entries(moveItems).find(([prefix]) => key.startsWith(prefix))?.[1] ?? null;
  /** @type {Map<string, any[]>} */
  const moved = new Map();
  const foreign = (key) => hide.some((prefix) => key.startsWith(prefix));
  const known = new Set(schema.items.map((i) => i.key));
  const problems = got.problems ?? [];
  const pages = schema.pages.filter((p) => !merge[p.id]).map((p) => ({ id: p.id, name: p.name, groups: /** @type {Group[]} */ ([]), problems: /** @type {Problem[]} */ ([]) }));
  const byPage = new Map(pages.map((p) => [p.id, p]));
  for (const g of schema.groups) {
    let items = schema.items
      // 界面提示 `hidden` 的（核心 9-1 下：网页服务的空闲秒数这类）不画，照样能写、能查
      .filter((i) => i.group === g.id && !i.hidden && !isTemplate(i.key) && !foreign(i.key))
      .map((i) => ({ ...i, entry: got.items?.[i.key] ?? null, problems: problems.filter((x) => x.key === i.key) }))
      .sort((a, b) => Number(!!b.common) - Number(!!a.common));
    const home = moveGroups[g.id] ?? g.page;
    // 包那一组的分组（W-1141，核心 SG-1：`sections` 只写在 `groups` 里这个包自己那一组上）：原样带上，`package-sections.js` 照它分卡片
    const sections = /** @type {any} */ (g).sections;
    for (const item of items.filter((i) => movedTo(i.key))) {
      const to = /** @type {string} */ (movedTo(item.key));
      const when = Array.isArray(sections) ? sections.find((x) => x?.id === item.section)?.shown_when : undefined;
      moved.set(to, [...(moved.get(to) ?? []), when ? { ...item, when } : item]);
    }
    items = items.filter((i) => !movedTo(i.key));
    // 组的英文名字（核心 NS-1：连接不是英文时才有）：只拿来搜
    const nameEn = typeof (/** @type {any} */ (g).name_en) === 'string' ? /** @type {any} */ (g).name_en : '';
    if (items.length) byPage.get(merge[home] ?? home)?.groups.push({ id: g.id, name: g.name, items, ...(nameEn ? { name_en: nameEn } : {}), ...(Array.isArray(sections) && sections.length ? { sections } : {}) });
  }
  for (const [to, items] of moved) {
    const [page, group] = to.split('/');
    byPage.get(merge[page] ?? page)?.groups.push({ id: group, name: groupName(group), items });
  }
  // 对不上清单里哪一项的（整份写坏了这类、只属于带占位那几项的不算）：放那一页顶上。别的头的项连它的问题一起不列。
  // 不认识的键（核心的 `unknown_key`：撤掉的设置、卸掉的包留在文件里的那几行）不提示（2026-12-07 主人：「配置项 X 不存在。已忽略
  // 这一行」删不掉、越堆越多，「应该是不再显示」；原来 10 月定的是不管叫什么都要提示）。核心本来就忽略这几行，`miyu config check`
  // 照样列得出来。
  const loose = problems.filter((x) => x.code !== 'unknown_key' && (!x.key || (!known.has(x.key) && !templateOf(x.key, schema.items))));
  (byPage.get(fallback) ?? pages.at(-1))?.problems.push(...loose);
  return pages.filter((p) => p.groups.length || p.problems.length);
}

/** 一个真键对得上哪一项带占位的（`providers.dev.base_url` → `providers.<id>.base_url`）。 */
export function templateOf(key, items) {
  const parts = splitKey(key);
  return items.find((i) => {
    if (!isTemplate(i.key)) return false;
    const t = i.key.split('.');
    return t.length === parts.length && t.every((seg, n) => seg.startsWith('<') || seg === parts[n]);
  }) ?? null;
}

/** 照 TOML 点号连着的键拆开：带双引号的一段里的点不算（`providers.dev.models."a.b".window`）。 */
export function splitKey(key) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (const ch of key) {
    if (ch === '"') quoted = !quoted;
    else if (ch === '.' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 设置写在哪一层：只有系统配置一份（核心 SU-3上，1481b2115；蓝图「设置页」第 6 条）。 */
export const LAYER = 'system';

/**
 * `config.set` 的 `expect`：这一层里这一项现在写着什么，`{value}` 或者没写 `{}`（数照数值比：`1` 对得上文件里的 `1.0`，核心 8-3 再补）。
 * @param {Entry|null} entry
 * @param {string} layer
 */
export function expectFor(entry, layer) {
  const had = entry?.layers?.find((l) => l.origin.layer === layer);
  return had ? { value: had.value } : {};
}

/** 这一层写了这一项没有：写了的能「恢复默认」。 */
export const writtenIn = (entry, layer) => !!entry?.layers?.some((l) => l.origin.layer === layer);

/** 值是环境变量引用（`{env: X}`）：交回名字，不是的交 `null`。 */
/**
 * 借来的值（核心 NS-1，协议参考 `config.md`）：哪一层都没写、照别的一项的值用的（来源 `{layer: 'inherited', from}`，值是 `null`，现在只有
 * `net.search.deepseek.key` 借官方 DeepSeek 供应商的 key），交回给人看的「从哪借的」：`providers.<编号>.key` 照模型列表里那一家的显示名
 * （没写名字的、列表还没读到的照编号），别的照原样写那一项；不是借来的交 `null`。
 * @param {Entry|null|undefined} entry `config.get` 的一项 @param {any} models `model.list` 的回应
 * @returns {string|null}
 */
export function inheritedFrom(entry, models) {
  const origin = /** @type {any} */ (entry?.origin);
  if (origin?.layer !== 'inherited' || typeof origin.from !== 'string') return null;
  const parts = splitKey(origin.from);
  if (parts.length !== 3 || parts[0] !== 'providers') return origin.from;
  const p = (models?.providers ?? []).find((/** @type {any} */ x) => x.id === parts[1]);
  return p ? providerName(p) : parts[1];
}

export const envRef = (value) => (value && typeof value === 'object' && !Array.isArray(value) && typeof value.env === 'string' ? value.env : null);

/**
 * 列表加的一个元素（控件 `list`）：核心说元素是 `int`、`float` 的，照数交（接入QQ的群白名单是群号，交字会被核心拒，2026-10-17
 * O-41）；读不成数的、超出能准确表示的整数的照原样交，由核心说错在哪。别的照字。
 * @param {string|undefined} element @param {string} text
 */
export function listElement(element, text) {
  if (element === 'int' && /^[+-]?\d+$/.test(text) && Number.isSafeInteger(Number(text))) return Number(text);
  if (element === 'float' && text !== '' && Number.isFinite(Number(text))) return Number(text);
  return text;
}

/**
 * 控件里写的字：`text`、`number` 控件照它显示；人改了以后整串作为 `input` 交给核心，核心照这一项的类型读（时长写 `10m`）。
 * @param {any} value
 */
export function inputText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/**
 * 搜索用的写法：不分大小写，`-`、`_`、`.` 当空格（`web search` 找得到 `web-search`、`net search` 找得到 `net.search.source`）。
 * @param {string} text
 */
const searchable = (text) => text.toLowerCase().replace(/[-_.]+/g, ' ');

/**
 * 搜索：名字、键、说明、组名里有这几个字（不分大小写）；`more` 给一项再添几样字（它归的那个包的名字、编号、功能，`pkgWords`：核心的清单
 * 只有连接语言的名字，联网搜索的键是 `net.*`，搜 `web` 要靠功能编号 `web-search` 才找得到，2026-11-17 主人验收第 10 条，W-1206）。项、组的英文
 * 名字（`name_en`，核心 NS-1：连接不是英文时才有）也算，中文界面打 web 找得到「网络搜索」（W-1210）。
 * 交回对得上的项，带上在哪一页。
 * @param {Page[]} pages
 * @param {string} query
 * @param {(item: Item) => Array<string|null|undefined>} [more]
 * @returns {{page: Page, group: Group, item: Item}[]}
 */
export function search(pages, query, more = () => []) {
  const q = searchable(query.trim());
  if (!q.trim()) return [];
  const out = [];
  for (const page of pages) {
    for (const group of page.groups) {
      for (const item of group.items) {
        const extra = more(item).filter((x) => typeof x === 'string');
        const en = [/** @type {any} */ (item).name_en, /** @type {any} */ (group).name_en].filter((x) => typeof x === 'string');
        const hay = searchable([item.name, item.key, item.description, group.name, ...en, ...extra].join('\n'));
        if (hay.includes(q)) out.push({ page, group, item });
      }
    }
  }
  return out;
}

/** 哪几页有错误（左栏名字后面一个红点）。 */
export function pagesWithErrors(pages) {
  const bad = (p) => p.problems.some((x) => x.level === 'error') || p.groups.some((g) => g.items.some((i) => i.problems.some((x) => x.level === 'error')));
  return new Set(pages.filter(bad).map((p) => p.id));
}

/** 照 TOML 点号连着的键写一段：只有字母、数字、`-`、`_` 的裸着写，别的带双引号（`"relay-pass/deepseek-v4.1-flash"`）。 */
export const keySegment = (name) => (/^[A-Za-z0-9_-]+$/.test(name) ? name : `"${name.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`);

/**
 * 带占位的键换成真键：`providers.<id>.models.<model>.window` + `{id: 'dev', model: 'a/b'}` → `providers.dev.models."a/b".window`。
 * @param {string} template @param {Record<string, string>} names
 */
export function realKey(template, names) {
  return template.split('.').map((seg) => (seg.startsWith('<') ? keySegment(names[seg.slice(1, -1)] ?? seg) : seg)).join('.');
}

/**
 * 模型那一页的一项：照清单里带占位的那一项，换成真键，配上最终值；配置里没写的带上目录给的值（`fact`）。清单里没有这一项的交 `null`。
 * @param {{items: SchemaItem[]}} schema @param {{items: Record<string, Entry>, problems?: Problem[]}} got
 * @param {string} template @param {Record<string, string>} names @param {{value: any}} [fact]
 * @returns {Item|null}
 */
export function itemFor(schema, got, template, names, fact) {
  const spec = schema.items.find((i) => i.key === template);
  if (!spec) return null;
  const key = realKey(template, names);
  return { ...spec, key, entry: got.items?.[key] ?? null, problems: (got.problems ?? []).filter((p) => p.key === key), ...(fact ? { fact } : {}) };
}

/**
 * 清单里一项不带占位的（`models.chat`）配上最终值。
 * @param {{items: SchemaItem[]}} schema @param {{items: Record<string, Entry>, problems?: Problem[]}} got @param {string} key
 * @returns {Item|null}
 */
export function plainItem(schema, got, key) {
  return itemFor(schema, got, key, {});
}

/**
 * 「默认模型」一行的名字、说明（蓝图 `web.md`「设置页」第 14 条）：对话（`models.chat`）、多模态（`models.vision`）照核心配置清单里
 * 这一项的 `name`、`description`（2026-11-21 主人：两个头都照核心的字表，核心改名网页跟着变）；核心没给的（空的、旧核心）照网页自己的字。
 * @param {{text: (key: string) => string}} ctx @param {{name?: string, description?: string}|null} item @param {'chat'|'vision'} which
 * @returns {{name: string, description: string}}
 */
export function useWords(ctx, item, which) {
  const core = (/** @type {unknown} */ v) => (typeof v === 'string' && v ? v : null);
  return {
    name: core(item?.name) ?? ctx.text(`models.uses.${which}`),
    description: core(item?.description) ?? ctx.text(`models.uses.${which}_desc`),
  };
}

/**
 * 选项由包在运行时给的文字项（核心 SG-2，`config.schema` 的 `choices_from: {package, method}`）：问哪个包的哪个方法；不是这个样子的、
 * 旧核心没有这一格的是 `null`（照文字框画）。
 * @param {any} item
 * @returns {{package: string, method: string}|null}
 */
export function choicesFrom(item) {
  const from = item?.choices_from;
  return item?.type === 'text' && typeof from?.package === 'string' && from.package && typeof from?.method === 'string' && from.method
    ? { package: from.package, method: from.method } : null;
}

/**
 * 包回的选项（`package.call` 的回应 `{choices: [{value, name?, description?}]}`）读成下拉的几项：`value` 不是字的不要，名字没写的照
 * `value`。一项都没有、不是这个样子的是 `null`（退回文字框）。
 * @param {any} got
 * @returns {{value: string, name: string, desc?: string}[]|null}
 */
export function packageChoices(got) {
  if (!Array.isArray(got?.choices)) return null;
  const list = got.choices
    .filter((/** @type {any} */ c) => typeof c?.value === 'string')
    .map((/** @type {any} */ c) => ({ value: c.value, name: typeof c.name === 'string' && c.name ? c.name : c.value, ...(typeof c.description === 'string' && c.description ? { desc: c.description } : {}) }));
  return list.length ? list : null;
}

/**
 * 下拉里列哪几项：头一项「不设」（值 `null`，从这一层删掉），接着包给的；现在存着的值不在里面的照原样多留一项（核心不照列表查值，
 * 写什么存什么）。包给的里有值是空的那一项（语音输入的「本机的 SenseVoice」：不设就是它）的，它就是「不设」，照它的名字写、选了从这一层删掉，
 * 不再另列一项「不设」（W-1208：原来没设时写「不设」，看不出用的是哪个引擎）。
 * @param {{value: string, name: string, desc?: string}[]} list @param {any} value 现在的值 @param {string} unset 「不设」
 * @returns {{value: string|null, name: string, desc?: string}[]}
 */
export function choiceOptions(list, value, unset) {
  const blank = list.some((c) => c.value === '');
  /** @type {{value: string|null, name: string, desc?: string}[]} */
  const options = blank ? list.map((c) => (c.value === '' ? { ...c, value: null } : c)) : [{ value: null, name: unset }, ...list];
  if (typeof value === 'string' && value !== '' && !list.some((c) => c.value === value)) options.push({ value, name: value });
  return options;
}

/**
 * 平台接入的包的信息页上画不画「终端管理员在这个平台上的号」：有 `connection.platform`、又没带 `owner_builtin: true` 的才画（核心 SG-2：
 * 现在只有 `voice` 带，主人不用填号）。旧核心没有这一格的照旧画。
 * @param {any} connection `package.list` 一项的 `connection`
 */
export function asksOwnerNumber(connection) {
  return typeof connection?.platform === 'string' && !!connection.platform && connection.owner_builtin !== true;
}

/** 窗口这类大数写短：`1000000` → `1M`，`128000` → `128k`。 */
export function shortCount(n) {
  if (typeof n !== 'number') return '';
  if (n >= 1e6) return `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(n % 1e3 ? 1 : 0)}k`;
  return String(n);
}

/** 同一家里重了的显示名（同一个模型的几条线路）：这几个名字下面要写模型名分开它们。 @param {string[]} names */
export function duplicates(names) {
  const seen = new Set();
  const dup = new Set();
  for (const n of names) (seen.has(n) ? dup : seen).add(n);
  return dup;
}

/** 人起的编号（供应商、池）：小写字母开头，只有小写字母、数字、`-`、`_`，最长 32 个字符（`kernel/ids.md`「路径里的名字」）。 */
export const validId = (id) => /^[a-z][a-z0-9_-]{0,31}$/.test(id);

/** 粘贴的密钥存成的新名字：`<编号>-<时刻>`（不覆盖原来的，照终端第 7 条）；名字最长 64。 @param {string} id @param {number} now */
export const secretName = (id, now) => `${id}-${now.toString(36)}`.slice(0, 64);

/**
 * 存一家供应商的表要发的 `config.set` 的 `changes`（蓝图「设置页」第 14 条）：显示名、地址、接口、密钥，每项带这一层读到的
 * `expect`；空着的显示名、地址是删掉（新建的不写），地址是 `null` 的不改（原来是环境变量引用、框空着）；密钥 `keep` 是不改。
 * @param {string} id
 * @param {{name: string, base_url: string|null, driver: string, key: {kind: 'keep'|'secret'|'env', value: string}}} form
 * @param {{items: Record<string, Entry>}} got
 * @param {string} layer
 * @param {string|null} secret 粘贴的密钥存成的名字（`kind` 是 `secret` 时）
 */
export function providerChanges(id, form, got, layer, secret) {
  const key = (field) => `providers.${keySegment(id)}.${field}`;
  const changes = [];
  const put = (field, change) => {
    const entry = got.items?.[key(field)] ?? null;
    const had = writtenIn(entry, layer);
    if ('unset' in change && !had) return;
    changes.push({ key: key(field), ...change, expect: expectFor(entry, layer) });
  };
  put('name', form.name.trim() ? { value: form.name.trim() } : { unset: true });
  if (form.base_url !== null) put('base_url', form.base_url.trim() ? { input: form.base_url.trim() } : { unset: true });
  if (form.driver) put('driver', { value: form.driver });
  // 一家一个 key（核心 8-25）：`providers.<编号>.key` 是一个引用
  if (form.key.kind === 'secret' && secret) put('key', { value: { secret } });
  if (form.key.kind === 'env' && form.key.value.trim()) put('key', { value: { env: form.key.value.trim() } });
  return changes;
}

/**
 * 只换一家的密钥（供应商页头下面那一块，蓝图「设置页」第 14 条）：一条改动，写 `providers.<编号>.key` 的引用。
 * @param {string} id @param {{secret: string}|{env: string}} ref @param {{items?: Record<string, Entry>}} got @param {string} layer
 */
export function keyChange(id, ref, got, layer) {
  const key = `providers.${keySegment(id)}.key`;
  return [{ key, value: ref, expect: expectFor(got.items?.[key] ?? null, layer) }];
}

/**
 * 地址的主机名（供应商那一列第二行：同名的两家靠它分开）：写成环境变量的、写坏的是 `null`。
 * @param {any} url
 */
export function hostOf(url) {
  if (typeof url !== 'string') return null;
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/**
 * 地址从哪来，给人分开同名的两家用：主机名，写成环境变量的是 `$变量名`；都没有的 `null`。
 * @param {any} url
 */
export function whereOf(url) {
  return hostOf(url) ?? (url && typeof url === 'object' && typeof url.env === 'string' ? `$${url.env}` : null);
}

/**
 * 显示名重了的几家（2026-10-11 项目主人：两个 DeepSeek 分不出）：交回这些家的编号，画的地方在名字旁边多写地址从哪来（`whereOf`）。
 * @param {any[]} providers
 */
export function sameNamed(providers) {
  const names = duplicates(providers.map(providerName));
  return new Set(providers.filter((p) => names.has(providerName(p))).map((p) => p.id));
}

/**
 * 选默认模型的选择器按供应商分组（蓝图「设置页」第 14 条）：一家一组，组里是这一家的模型；`keep` 挑哪些列（看图的只列看得了图的），
 * 一个模型都不剩的家不列。同一家里名字重了的标出来（行下面写模型名）。
 * @template M
 * @param {{id: string, models?: M[]}[]} providers @param {(m: M) => boolean} keep @param {(m: M) => string} nameOf
 * @returns {{provider: any, models: {m: M, dup: boolean}[]}[]}
 */
export function pickGroups(providers, keep, nameOf) {
  return providers.map((provider) => {
    const models = (provider.models ?? []).filter(keep);
    const dup = duplicates(models.map(nameOf));
    return { provider, models: models.map((m) => ({ m, dup: dup.has(nameOf(m)) })) };
  }).filter((g) => g.models.length);
}

/** 池的成员往前（`-1`）、往后（`1`）挪一格；到头了不动。 @param {string[]} list @param {number} i @param {number} dir */
export function moveMember(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** 删一家供应商：它在这一层写着的几项（`providers.<id>.*`）各一条 `unset`（2026-10-19 项目主人：设置页原来少了删除）。 @param {string} id @param {{items: Record<string, Entry>}} got @param {string} layer */
export function providerRemoval(id, got, layer) {
  const prefix = `providers.${keySegment(id)}.`;
  return Object.keys(got.items ?? {}).filter((k) => k.startsWith(prefix) && writtenIn(got.items[k], layer)).map((k) => ({ key: k, unset: true, expect: expectFor(got.items[k], layer) }));
}

/**
 * 这一家是不是软件包带的（核心 PV-4，协议参考 `config.md`）：`providers.<id>.*` 有一项的来源是 `{layer: 'package', package}` 的，交那个包的编号；
 * 人全改过的，核心在系统配置里写了 `providers.<id>.package`，照它。包的「启用」也是 `layer: 'package'`，但不带 `package`，不算。不是的交 `null`。
 * @param {string} id @param {{items?: Record<string, any>}|null|undefined} got `config.get`（`all`）
 * @returns {string|null}
 */
export function providerPackage(id, got) {
  const prefix = `providers.${keySegment(id)}.`;
  const items = got?.items ?? {};
  for (const [key, entry] of Object.entries(items)) {
    const from = entry?.origin;
    if (key.startsWith(prefix) && from?.layer === 'package' && typeof from.package === 'string') return from.package;
  }
  const written = items[`${prefix}package`]?.value;
  return typeof written === 'string' && written ? written : null;
}

/** 模型池那一页的先后（蓝图「设置页」第 14 条）：同换模型的菜单，固定池照旗舰、日常、轻量排最前 */
export { poolOrder } from '../../src/lib/fixed-pools.js';

/**
 * 新建模型池写哪几项（「＋ 新建模型池」那张白卡回车，蓝图「设置页」第 14 条）：固定（`pin`）、没有成员，「子代理能选」照白卡上的开关
 * （2026-11-14 主人：「新建模型池的时候没法设置子代理可选」；默认关）。都带 `expect: {}`：这一层原来没有这个池。
 * @param {string} id @param {boolean} subagent
 * @returns {{key: string, value: any, expect: {}}[]}
 */
export function newPoolChanges(id, subagent) {
  const base = `pools.${keySegment(id)}`;
  return [
    { key: `${base}.strategy`, value: 'pin', expect: {} },
    { key: `${base}.models`, value: [], expect: {} },
    { key: `${base}.subagent`, value: !!subagent, expect: {} },
  ];
}

/** 删一个池：它在这一层写着的几项（`pools.<id>.*`）各一条 `unset`。 @param {string} id @param {{items: Record<string, Entry>}} got @param {string} layer */
export function poolRemoval(id, got, layer) {
  const prefix = `pools.${keySegment(id)}.`;
  return Object.keys(got.items ?? {}).filter((k) => k.startsWith(prefix) && writtenIn(got.items[k], layer)).map((k) => ({ key: k, unset: true, expect: expectFor(got.items[k], layer) }));
}

/**
 * 找模型（蓝图「设置页」第 14 条的搜索框）：显示名、模型名、供应商名里有这几个字（不分大小写，空格分开的几段都要有）；空的全给。
 * @template {{name: string, model: string, provider?: string}} T
 * @param {T[]} rows @param {string} query
 * @returns {T[]}
 */
export function filterModels(rows, query) {
  // 比的时候两边都去掉标点、空白（`bare`：`opus5.5` 找得到 `claude-opus-5-5`），一段不跨行；只有标点的那一段不算
  const words = query.split(/\s+/).map(bare).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const lines = [r.name, r.model, r.provider ?? ''].map(bare);
    return words.every((w) => lines.some((l) => l.includes(w)));
  });
}

/** 供应商的显示名（核心 8-21：`name.value`，已经照配置、目录、编号退好；旧核心是字或没有）。 @param {{id: string, name?: any}} p */
/**
 * 选模型的项（`type: reference`，例如整理记忆的模型）下拉里列什么：模型（显示名，有好几家的后面暗字写哪一家）、能用的模型池（`@名字`）。
 * 能选的不做成手写（2026-10-09 项目主人：手写「供应商/模型」人不知道写什么）。
 * @param {any} list `model.list` 的回应（还没读到是 `null`）
 * @returns {{value: string, name: string, note?: string}[]}
 */
export function referenceOptions(list) {
  const providers = list?.providers ?? [];
  const many = providers.length > 1;
  const rows = providers.flatMap((p) => (p.models ?? []).filter((m) => m.ref).map((m) => ({ p, m, name: m.facts?.name?.value ?? m.model })));
  // 显示名重了的（同一个模型从好几条线路接进来）后面再写模型名，分得开
  const dup = duplicates(rows.map((r) => r.name));
  const models = rows.map(({ p, m, name }) => {
    const note = [many ? providerName(p) : null, dup.has(name) && m.model !== name ? m.model : null].filter(Boolean).join(' · ');
    return { value: m.ref, name, ...(note ? { note } : {}) };
  });
  const pools = (list?.pools ?? []).filter((x) => x.usable !== false).map((x) => ({ value: `@${x.name}`, name: `@${x.name}` }));
  return [...models, ...pools];
}

/**
 * 除了网页界面没有别的界面的（只装了桌面端、没装终端界面）：「默认界面」没得选、「终端会话」那一组用不上，都不列（蓝图「设置页」第 18 条）。
 * @param {{package: string}[]|undefined} heads @returns {string[]}
 */
export const headless = (heads) => ((heads ?? []).some((p) => p.package !== 'webui') ? [] : ['ui.head', 'terminal.']);

/**
 * 选人格、预设、知识库的项（核心设计 53 第四节，PC-3；预设是核心 e9c2b52cd 加的，W-1096）的选项：照 `persona.list`、`preset.list`
 * （写错的不列）、`kb.list` 列，名字没有的写编号。
 * @param {'persona'|'preset'|'knowledge'} kind @param {any} list 那条请求的回应
 * @returns {{value: string, name: string}[]}
 */
export function pickOptions(kind, list) {
  if (kind === 'persona') return (list?.personas ?? []).filter((p) => p?.persona && !p.problem).map((p) => ({ value: p.persona, name: p.name || p.persona }));
  // 旧核心末尾那一项「无工具」（`preset: null`）不是编号，不列
  if (kind === 'preset') return (list?.presets ?? []).filter((p) => p?.preset && !p.problem).map((p) => ({ value: p.preset, name: p.name || p.preset }));
  return (list?.bases ?? []).filter((b) => b?.id).map((b) => ({ value: b.id, name: b.name || b.id }));
}

export const providerName = (p) => (typeof p.name === 'object' ? p.name?.value : p.name) || p.id;

/** 网页包的设置项里有控件能改的类型；结构复杂的（`json`、`map`、`list`）在设置页改不了，不列（蓝图「设置页」第 11 条）。 */
const EDITABLE = new Set(['boolean', 'choice', 'number', 'duration', 'color', 'text', 'key']);

/** 一个包能在设置页列出来的设置项（照清单的先后）。 @param {Record<string, {type: string}>} settings */
export const editableKeys = (settings) => Object.keys(settings ?? {}).filter((k) => EDITABLE.has(settings[k].type));

/**
 * 软件包列表收到一条 `package.changed`（订阅 `packages`，核心 F-8 三补）：整项换；`entry` 是空的从列表拿掉；没有的照编号排进去。
 * @param {any[]} list @param {string} id @param {any|null} entry
 */
export function applyPackageChange(list, id, entry) {
  // 推来的是被上面一层盖住的那份（核心 SD-1，W-1106）：认的那份不动，只换它下面挂的同一层那一项
  if (shadowed(entry)) {
    const one = coverOf(entry);
    return list.map((p) => (p.package === id ? { ...p, covers: [...(p.covers ?? []).filter((/** @type {any} */ c) => c.layer !== one.layer), one] } : p));
  }
  const rest = list.filter((p) => p.package !== id);
  if (!entry) return rest;
  if (rest.length === list.length) return [...rest, entry].sort((a, b) => a.package.localeCompare(b.package));
  return list.map((p) => (p.package === id ? entry : p));
}

/** 包开着、它带的 MCP 服务有停下的（核心 X-4：`mcp` 每一格的 `state`；被自制的同名服务替代了的不算，F-9 补的 `covered`；要浏览器登录的另算，X-42 上）。 @param {any} p */
export const mcpStopped = (p) => p.enabled !== false && (p.mcp ?? []).some((s) => s.state === 'stopped' && !s.covered && s.reason !== 'needs_login');

/** 包开着、带的网址服务有要浏览器登录的（核心 X-42 上；不算「服务已停止」）。 @param {any} p */
export const mcpNeedsLogin = (p) => p.enabled !== false && (p.mcp ?? []).some((s) => s.state === 'stopped' && !s.covered && s.reason === 'needs_login');

/**
 * 几个包的编号换成给人看的名字（核心 F-11：缺的依赖 `missing`、依赖它的 `by` 都是编号）：列表里有、有名字的照名字，没装的照原文；先后照原样。
 * 依赖可以带版本下限（核心 PK-2，`onebot>=1.2.0`，只有 `>=` 一种写法）：在第一个 `>=` 处切开，前半段当编号查名字，下限原样接在名字后面
 * （「接入QQ >=1.2.0」）（W-1103）。
 * @param {any[]|null|undefined} packages `package.list` 的 `packages` @param {string[]} ids
 */
export const packageNames = (packages, ids) => ids.map((dep) => {
  const cut = dep.indexOf('>=');
  const id = cut < 0 ? dep : dep.slice(0, cut);
  const name = (packages ?? []).find((p) => p.package === id)?.name;
  return name ? (cut < 0 ? name : `${name} ${dep.slice(cut)}`) : dep;
});

/**
 * 自己写的 MCP 服务推来一项（`mcp.changed {name, server}`，核心 F-9 补）：换掉同名的；新的接在后面（照配置里自己写的先后，新写的在最后）；
 * `server` 是 `null` 的拿掉。
 * @param {any[]} list @param {string} name @param {any|null} server
 */
export function applyServerChange(list, name, server) {
  if (!server) return list.filter((s) => s.name !== name);
  return list.some((s) => s.name === name) ? list.map((s) => (s.name === name ? server : s)) : [...list, server];
}

/**
 * 下拉加「其他」手写（`combo`，核心 P-9 补）现在停在哪：没设的是「不设」（`null`），在建议里的是那一项，别的是「其他」、那一行字里是它。
 * @param {string[]} suggestions @param {any} value 最终值
 * @returns {{choice: string|null|typeof COMBO_OTHER, custom: string}}
 */
export function comboState(suggestions, value) {
  if (typeof value !== 'string' || !value) return { choice: null, custom: '' };
  if (suggestions.includes(value)) return { choice: value, custom: '' };
  return { choice: COMBO_OTHER, custom: value };
}

/** 「其他」那一项的值：和哪个建议值都不会一样。 */
export const COMBO_OTHER = Object.freeze({ other: true });

/**
 * 左栏的分组（2026-10-20 项目主人分的四组）：`heads` 是每一组开头的那一页；一页在第几组照它在 `order` 里排在哪个开头后面（开头排在 `order` 里的位置）。
 * `order` 里没有的页（核心多出来的）排在「高级」前面，算最后一组。交回「页 → 第几组」。
 * @param {string[]} order @param {string[]} heads @returns {(id: string) => number}
 */
export function navGroups(order, heads) {
  const at = heads.map((id) => order.indexOf(id)).filter((i) => i >= 0).sort((a, b) => a - b);
  return (id) => {
    const i = order.indexOf(id);
    if (i < 0) return at.length;
    return at.filter((x) => x <= i).length;
  };
}

/** 软件包页的筛选（2026-10-20 项目主人：技能、脚本、MCP、网页、扩展混在一起，要能筛）：先后照这里；`web` 是网页自己的组件 */
export const PKG_FILTERS = /** @type {const} */ (['all', 'builtin', 'extension', 'connection', 'ui', 'mascot', 'skill', 'script', 'mcp']);

/**
 * 一个核心的软件包落在哪几个筛选里（照包带了什么，一个包带好几样的几个里都有）：内置（`builtin`）、扩展（`process`、`worker`）、
 * 接入（带 `connection` 的）、界面（`ui`）、吉祥物（`mascot`，或者别的种类多带一张吉祥物）、技能、脚本（`skill.list`、`script.list` 里
 * `package` 是它的，`carried` 记着；核心 X-27）、MCP（`mcp` 里有服务的）。
 * @param {any} p `package.list` 的一项 @param {{skills?: Set<string>, scripts?: Set<string>}} [carried] 带了技能、脚本的包 @returns {string[]}
 */
export function pkgKinds(p, carried = {}) {
  const kinds = [];
  if (p.kind === 'builtin') kinds.push('builtin');
  if (p.kind === 'process' || p.kind === 'worker') kinds.push('extension');
  if (p.connection) kinds.push('connection');
  if (p.kind === 'ui') kinds.push('ui');
  if (p.kind === 'mascot' || p.mascot) kinds.push('mascot');
  if (carried.skills?.has(p.package)) kinds.push('skill');
  if (carried.scripts?.has(p.package)) kinds.push('script');
  if (Array.isArray(p.mcp) && p.mcp.length) kinds.push('mcp');
  return kinds;
}

/**
 * 一行右边的小标签写它是哪一种（文字表 `pkg.kind.*` 的键）：接入的写接入；只带技能、脚本的 `bundle` 写技能包，带服务的写 MCP，只带运行
 * 状态行的词的写词包（核心的 `provides` 只有 `status_words`，2026-12-12 主人定名）
 * @param {any} p
 */
export function pkgTag(p) {
  if (p.connection) return 'connection';
  if (p.kind === 'process' || p.kind === 'worker') return 'extension';
  if (p.kind === 'bundle' && Array.isArray(p.mcp) && p.mcp.length) return 'mcp';
  if (p.kind === 'bundle') return onlyWords(p.provides) ? 'words' : 'bundle';
  return ['builtin', 'ui', 'mascot'].includes(p.kind) ? p.kind : 'builtin';
}

/** 带的只有运行状态行的词 @param {Record<string, string[]>|undefined} provides */
const onlyWords = (provides) => !!provides?.status_words && Object.keys(provides).every((kind) => kind === 'status_words');

/**
 * 搜索：名字、一句说明、编号里有这几个字（不分大小写，前后空白不算，`-`、`_`、`.` 当空格；空的都算）
 * @param {string} query @param {...(string|null|undefined)} fields
 */
export function pkgMatch(query, ...fields) {
  const q = searchable(String(query ?? '').trim());
  return !q.trim() || fields.some((f) => typeof f === 'string' && searchable(f).includes(q));
}

/**
 * 一个包拿来搜的字：名字、一句说明、编号，再加它的功能（`package.list` 的 `features`：编号、名字、说明）。功能编号是英文的（联网搜索
 * `base-net` 的 `web-search`），搜 `web` 靠它找得到（W-1206）；连接不是英文时包还带英文名字（`name_en`，核心 NS-1），也算（W-1210）；
 * 英文的一句说明（`summary_en`，核心 PK-10）也算：中文名、中文说明里都没有 voice 的「朗读」，搜 voice 照它找得到（2026-12-02 主人）。
 * @param {any} p `package.list` 的一项
 * @returns {Array<string|null>}
 */
export function pkgWords(p) {
  const features = Array.isArray(p?.features) ? p.features : [];
  const str = (/** @type {any} */ x) => (typeof x === 'string' ? x : null);
  return [str(p?.name), str(p?.summary), str(p?.package), ...(typeof p?.name_en === 'string' ? [p.name_en] : []), ...(typeof p?.summary_en === 'string' ? [p.summary_en] : []), ...features.flatMap((/** @type {any} */ f) => [str(f?.id), str(f?.name), str(f?.summary)])];
}

/**
 * 一项配置是哪个软件包的：`package` 是装着的包的照它；对不上的（核心 2026-10-20 以前把组当包编号填，联网搜索 `net` 的 key 和地址在组 `net_keys`）
 * 照键的头一段认（`net.search.exa.key` 归 `net`）；都对不上的是 `null`（核心自己的模块，照旧一组一组摊开）。
 * @param {{key: string, package?: string}} item @param {Set<string>} ids 装着的包
 */
export function ownerOf(item, ids) {
  if (typeof item.package === 'string' && ids.has(item.package)) return item.package;
  const head = String(item.key ?? '').split('.')[0];
  return ids.has(head) ? head : null;
}

/**
 * 带了技能、脚本的包（软件包页的筛选照它）：`skill.list`、`script.list` 每一项的 `package`。旧核心没有这两个方法的是空的。
 * @param {any} skills `skill.list` 的回应 @param {any} scripts `script.list` 的回应
 */
export function carriedBy(skills, scripts) {
  const ids = (/** @type {any} */ list) => new Set((Array.isArray(list) ? list : []).map((x) => x.package).filter((x) => typeof x === 'string'));
  return { skills: ids(skills?.skills), scripts: ids(scripts?.scripts) };
}

/**
 * 一个包右边的开关画成哪一种（蓝图「设置页」第 13 条）：必需的写「必需」（`required`）；别的都是总闸（`system`，核心 UX-1补：每个包都有开关，
 * 皮肤、吉祥物、只带技能脚本的也有）。
 * 总闸现在开没开扩展照它的 `on`，别的照 `enabled`（`core-packages.js` 的 `controlFor`）。
 * @param {{required?: boolean, enabled?: boolean}} p
 * @returns {{kind: 'required'}|{kind: 'system'}}
 */
export function pkgSwitch(p) {
  return p.required ? { kind: 'required' } : { kind: 'system' };
}

/**
 * 软件包页的组（核心 BS-1 下上的 `groups`，2026-10-27 项目主人：基础系统收成一行，点进去看）：`rows` 里属于某个组的包拿出来，
 * 交回还单列的包和一组一组的（照 `groups` 的先后，组里一个都没有的不交）；`query` 不是空的（在搜）全单列，没有 `groups` 的（旧核心）照旧。
 * @param {any[]} rows 这一刻筛完的包 @param {{id: string, name?: string, summary?: string}[]|null|undefined} groups @param {string} query
 * @returns {{rows: any[], groups: {group: {id: string, name?: string, summary?: string}, members: any[]}[]}}
 */
export function pkgGroupsOf(rows, groups, query) {
  if (query.trim() || !groups?.length) return { rows, groups: [] };
  const ids = new Set(groups.map((g) => g.id));
  const inGroup = (/** @type {any} */ p) => (Array.isArray(p.groups) ? p.groups.find((/** @type {string} */ g) => ids.has(g)) : undefined);
  return {
    rows: rows.filter((p) => !inGroup(p)),
    groups: groups.map((group) => ({ group, members: rows.filter((p) => inGroup(p) === group.id) })).filter((g) => g.members.length),
  };
}

/** 一个包安装的时刻（毫秒）；没有 `installed_at`（出厂的）、读不出时刻的是 `null` @param {any} p @returns {number|null} */
export function installedTime(p) {
  const t = typeof p?.installed_at === 'string' ? Date.parse(p.installed_at) : NaN;
  return Number.isNaN(t) ? null : t;
}

/**
 * 「软件包」页列表一行一行的先后（`pkgGroupsOf` 分好的）：自己装的（有安装时刻的）整段在最上面，照安装时刻新到旧；再是内置分组（基础系统、
 * 任务和定时……），分组之间照原来的先后；最后是没进分组的出厂包。2026-12-07 主人照推荐定（问「要不要把你自己装的包整段挪到内置分组上面」，
 * 选「自己装的挪到最上面」），取代 2026-10-27「分组排最前」。`rows` 已经照 `byInstalled` 排过。
 * @template T, G @param {{rows: T[], groups: G[]}} split @returns {({row: T}|{group: G})[]}
 */
export function pkgListing(split) {
  const mine = split.rows.filter((p) => installedTime(p) !== null);
  const rest = split.rows.filter((p) => installedTime(p) === null);
  return [...mine.map((row) => ({ row })), ...split.groups.map((group) => ({ group })), ...rest.map((row) => ({ row }))];
}

/**
 * 「软件包」页的先后：照安装的时刻（`package.list` 的 `installed_at`，RFC 3339）从新到旧，最新装的在最上面；没有这一格的（出厂的）、
 * 读不出时刻的排在后面，彼此照原来的先后（2026-12-07 主人：「如果软件包页是按照安装时间排序的，最新装的在最上面，也能更好地寻找软件包。
 * 现在找起来是有些麻烦的」；核心 `packages.md`：头根据它排列）。不改原来的数组。
 * @template T @param {T[]} rows @returns {T[]}
 */
export function byInstalled(rows) {
  return rows.map((p, i) => ({ p, i, t: installedTime(p) }))
    .sort((a, b) => (a.t === null || b.t === null ? (a.t === null ? 1 : 0) - (b.t === null ? 1 : 0) || a.i - b.i : b.t - a.t || a.i - b.i))
    .map((x) => x.p);
}

/**
 * 池的调用方式有哪几段：照清单这一项的 `options`（核心 Q-4 上多了 `ordered` 照先后），网页认得字的才列；旧核心没给的照旧固定、轮换两段。
 * @param {{options?: {value: string}[]}|null} item `pools.<id>.strategy`
 */
export function strategiesOf(item) {
  const known = ['pin', 'rotate', 'ordered'];
  const listed = (item?.options ?? []).map((o) => o.value).filter((v) => known.includes(v));
  return listed.length ? listed : ['pin', 'rotate'];
}

/**
 * `config.set` 的回应里有没有要重启核心才生效的（`keys` 每一项的 `applies` 是 `restart`）。
 * @param {any} got
 */
export function needsRestart(got) {
  return Object.values(got?.keys ?? {}).some((k) => /** @type {any} */ (k)?.applies === 'restart');
}
