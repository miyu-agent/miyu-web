// @ts-check
//! 换模型的菜单要列什么（蓝图 `web.md`「换模型的菜单」，照 Claude 网页端的模型菜单）：照核心的 `model.list`（核心施工 8-7、
//! 8-8、8-9）排出模型、模型池两页；框下面那一截怎么拆。纯函数，画在 `ui/model-menu.js`。

import { res, t } from '../util/res.js';
import { hhmm } from './format.js';
import { poolOrder, isFixedPool } from '../lib/fixed-pools.js';
import { bare } from '../lib/fuzzy.js';

/**
 * @typedef {{ref: string, title: string, desc: string, current: boolean, usable: boolean, why: string, find: string, retryable: boolean, logo?: any, brand?: string}} Row 一行：选了交给
 *   核心的引用、上面一行、下面一行小字、是不是现在用着的、能不能选、不能选为什么（悬停写）、搜索照着找的字（显示名、模型名、供应商）；
 *   `retryable` 是不是在冷却、能不能「立刻试一下」；`logo`、`brand` 是供应商的图标和名称（核心给图标的才有，`src/lib/logo.js`）
 */

/**
 * @param {any} list `model.list` 的回应；还没有的是 `null`
 * @param {string|null} current 会话现在的引用（选过还没生效的照选的）
 * @returns {{models: Row[], pools: Row[]}}
 */
export function menuOf(list, current) {
  if (!list) return { models: [], pools: [] };
  // 上面写显示名（目录里没有的写模型名），下面写供应商的显示名；显示名重了的（同一个模型的几条线路）下面接模型名分开它们
  const all = (list.providers ?? []).flatMap((p) => (p.models ?? []).map((m) => ({ p, m, name: m.facts?.name?.value || m.model, provider: providerName(p) })));
  // 供应商的图标：核心给 `logo` 的每一行都带（没有的 `null`，画名称的第一个字），老核心的不带
  const logos = (list.providers ?? []).some((p) => p && typeof p === 'object' && 'logo' in p);
  /** 每个显示名出现在哪几处（编号 + 模型名） @type {Map<string, Set<string>>} */
  const seen = new Map();
  for (const x of all) seen.set(x.name, (seen.get(x.name) ?? new Set()).add(`${x.p.id}/${x.m.model}`));
  const models = all.map(({ p, m, name, provider }) => {
    const usable = m.state === 'ok';
    const desc = (seen.get(name)?.size ?? 0) > 1 && name !== m.model ? `${provider} · ${m.model}` : provider;
    return { ref: m.ref, title: name, desc, current: m.ref === current, usable, why: usable ? '' : why(m), retryable: m.state === 'cooling', find: `${name}\n${m.model}\n${provider}`, ...(logos ? { logo: p.logo ?? null, brand: provider, pkg: p.package ?? null } : {}) };
  });
  // 三个固定池（核心 Q-1：`fixed`）排最前，照旗舰、日常、轻量；后面是人建的，照列表的先后（同设置页的模型池，`lib/fixed-pools.js`）
  const pools = poolOrder(list.pools ?? []).map((pool) => {
    const ref = `@${pool.name}`;
    const members = pool.models.map((r) => footerOf(r).model).join(t('list_sep'));
    // 轮流用的写一句；出错了换下一个是池本来的样子，不写（2026-10-10 项目主人：「出错时切换」没必要）
    const how = pool.strategy === 'rotate' ? t('model_menu.rotate') : '';
    // 成员是空的（下架的模型被核心拿空了，核心 8-23 的 `usable`）：暗着选不了，照它挑会是 `no_model`
    const usable = pool.usable !== false && pool.models.length > 0;
    // 固定池写 `@旗舰池`（2026-10-26 项目主人定名；2026-11-09 改成「旗舰池」这样、写成 `@旗舰池`，暗字里不再接 `@flagship`，同终端，W-1118）
    const name = poolName(pool.name);
    const desc = [how, members].filter(Boolean).join(' · ');
    return { ref, title: name ? `@${name}` : ref, desc, current: ref === current, usable, why: usable ? '' : t('model_menu.pool_empty'), retryable: false, find: `${name ?? ''}\n${ref}\n${members}` };
  });
  return { models, pools };
}

/** 固定池的显示名（旗舰池、日常池、轻量池，照界面语言）；人建的池没有，交回 `null`。 @param {string} name 池名，不带 `@` */
export const poolName = (name) => (isFixedPool(name) ? t(`model_menu.fixed_pools.${name}`) : null);

/** 供应商的显示名（核心 8-21：`name.value`，已经照配置、目录、编号退好；旧核心是字或没有）。 */
const providerName = (p) => (typeof p.name === 'object' ? p.name?.value : p.name) || p.id;

/**
 * 搜索框：照 `find`（显示名、模型名、供应商，一行一样）找，空格分开的几段都要有（哪一行都行，一段不跨行），不分大小写；比的时候两边都去掉标点、空白
 * （2026-11-10 项目主人：搜 `opus5.5` 找不到 `claude-opus-5-5`；同 im I-191，`opus5.5`、`OPUS 5-5`、`opus55` 都对得上），只有标点的那一段不算；
 * 空的全给。
 * @param {Row[]} rows @param {string} query
 */
export function filterRows(rows, query) {
  const words = query.split(/\s+/).map(bare).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const lines = r.find.split('\n').map(bare);
    return words.every((w) => lines.some((l) => l.includes(w)));
  });
}

/**
 * 「立刻试一下」发给核心的东西：只问这个模型（单引用：冷却中也发——这正是为了清冷却）；一句短问答，
 * 别把额度耗在试探上。照 `model.call` 的参数。
 * @param {string} ref 供应商/模型
 * @returns {{model: string, purpose: string, messages: {role: string, text: string}[], max_tokens: number}}
 */
export function probeParams(ref) {
  return { model: ref, purpose: 'probe', messages: [{ role: 'user', text: t('model_menu.probe_prompt') }], max_tokens: 16 };
}

/**
 * 试过以后的话：成了说一声；不成照核心的原话，还在冷却的接着写还得等到几点（`model.list` 里它的 `until`）。
 * @param {boolean} ok
 * @param {string} ref 供应商/模型
 * @param {{message?: string, until?: string}|null} failed
 * @returns {string}
 */
export function probeResultText(ok, ref, failed) {
  if (ok) return t('model_menu.probe_ok', { model: ref });
  const wait = failed?.until ? t('model_menu.probe_wait', { time: hhmm(failed.until) }) : '';
  return t('model_menu.probe_fail', { model: ref, message: failed?.message ?? '', wait });
}

/** 用不了的为什么：冷却到几点（本地时间）、没设 key。 */
function why(m) {
  if (m.state === 'cooling') return t('model_menu.cooling', { time: m.until ? hhmm(m.until) : '' });
  return t('model_menu.no_key');
}

/**
 * 框下面那一截：引用照第一个 `/` 拆成模型名和供应商（模型名里可以带 `/`）；池照原样写，不写供应商。
 * @param {string} ref
 * @returns {{model: string, endpoint: string|null}}
 */
export function footerOf(ref) {
  const cut = ref.startsWith('@') ? -1 : ref.indexOf('/');
  return cut > 0 ? { model: ref.slice(cut + 1), endpoint: ref.slice(0, cut) } : { model: ref, endpoint: null };
}

/**
 * 框下面那一截给人看的样子（蓝图「换模型的菜单」第 1 条）：模型写显示名（`facts.name`；重名的也写显示名，这一截只有一行），
 * 列表里找不到的写模型名；供应商写它的显示名；`full` 是悬停写的完整 `供应商/模型`。池（`@名字`）、还没有列表的照原样。
 * @param {{model: string|null, endpoint: string|null}} left 照引用、核心报的拆出来的模型名和供应商编号
 * @param {any} list `model.list` 的回应
 * @returns {{model: string|null, endpoint: string|null, full?: string}}
 */
export function footerLabel(left, list) {
  // 用着固定池的写 `@旗舰池`，不写 `@flagship`（2026-10-26 项目主人定名；2026-11-09 改，同终端，W-1118）
  const fixed = left.model?.startsWith('@') ? poolName(left.model.slice(1)) : null;
  if (fixed && left.model) return { model: `@${fixed}`, endpoint: null };
  if (!left.model || !left.endpoint || left.model.startsWith('@')) return left;
  const full = `${left.endpoint}/${left.model}`;
  const p = list ? (list.providers ?? []).find((x) => x.id === left.endpoint) : null;
  if (!p) return left;
  const m = p.models?.find((x) => x.model === left.model);
  return { model: m?.facts?.name?.value || left.model, endpoint: providerName(p), full };
}

/**
 * 框里模型按钮前面的供应商图标（2026-12-07 主人：模型挪进框里，「模型有 logo」）：同菜单里那一行的来源（`menuOf` 的 `logo`、`brand`、`pkg`），
 * 照供应商编号找那一家。池、列表里没有这一家的、老核心不给图标的（`hasLogos` 的判法：哪一家都没有 `logo` 这一格）交 `null`，不画图标位。
 * @param {{model: string|null, endpoint: string|null}} left 照引用、核心报的拆出来的模型名和供应商编号
 * @param {any} list `model.list` 的回应
 * @returns {{logo: any, brand: string, pkg: string|null}|null}
 */
export function modelLogo(left, list) {
  if (!list || !left.endpoint || !left.model || left.model.startsWith('@')) return null;
  const providers = list.providers ?? [];
  if (!providers.some((p) => p && typeof p === 'object' && 'logo' in p)) return null;
  const p = providers.find((x) => x?.id === left.endpoint);
  return p ? { logo: p.logo ?? null, brand: providerName(p), pkg: p.package ?? null } : null;
}

/**
 * 这个模型的思考强度有哪几档（`model.list` 里它的 `facts.reasoning`，核心施工 8-7；能关的带 `off`，8-18）。池、列表里没有的、
 * 没写的是空的：菜单里就不画思考强度那一行（池不设思考强度，蓝图「换模型的菜单」第 2 条）。
 * @param {any} list
 * @param {string|null} ref
 * @returns {string[]}
 */
export function effortLevels(list, ref) {
  if (!list || !ref || ref.startsWith('@')) return [];
  for (const p of list.providers ?? []) {
    const m = (p.models ?? []).find((x) => x.ref === ref);
    if (m) return Array.isArray(m.facts?.reasoning?.value) ? m.facts.reasoning.value : [];
  }
  return [];
}

/**
 * 这个模型现在那一档和它在配置里的键名（`model.list` 里它的 `facts.effort` `{value, from, layer, key}`，核心施工 8-18 补）：人在配置里写了的
 * （`from` 是 `config`、`layer` 是 `system`，核心 SU-3上起只剩这一层）照写；项目配置的、没写的就是默认（`null`，框下面不写、菜单里勾默认）。池、列表里没有的、核心没给键名的
 * `key` 是 `null`：选不了。
 * @param {any} list
 * @param {string|null} ref
 * @returns {{level: string|null, key: string|null}}
 */
export function effortOf(list, ref) {
  if (!list || !ref || ref.startsWith('@')) return { level: null, key: null };
  for (const p of list.providers ?? []) {
    const e = (p.models ?? []).find((x) => x.ref === ref)?.facts?.effort;
    if (e) return { level: e.from === 'config' && e.layer === 'system' ? e.value ?? null : null, key: typeof e.key === 'string' ? e.key : null };
  }
  return { level: null, key: null };
}

/**
 * 选了一档写进配置的 `config.set` 参数（蓝图「换模型的菜单」第 2 条）：选默认（`null`）的删掉这一项。
 * @param {string} key 完整键名，照抄核心给的
 * @param {string|null} level
 */
export function effortChange(key, level) {
  return { layer: 'system', changes: [level === null ? { key, unset: true } : { key, value: level }] };
}

/**
 * 手动选的模型记成新会话的默认（蓝图「换模型的菜单」第 5 条，2026-10-02 项目主人定，照 `models.md`「头的约定」）：
 * 写 `models.chat` 的 `config.set` 参数。
 * @param {string} ref 模型或 `@池`
 */
export function defaultModelChange(ref) {
  return { layer: 'system', changes: [{ key: 'models.chat', value: ref }] };
}

/** 一档怎么写：`null` 是默认；表里没有的照原样。 @param {string|null} level */
export function effortLabel(level) {
  return level === null ? t('model_menu.effort.default') : res.text.model_menu?.effort?.levels?.[level] ?? level;
}

/**
 * 思考强度的子菜单（蓝图「换模型的菜单」第 2 条）：默认一直有，别的只列这个模型报的那几档（没有的不列，2026-10-02 项目主人定），
 * 照 `layout.json` 的 `effort_order` 排（关、默认、极低、低、中、高、更高、最高；只有开关的是 关、默认、开）。认不出的名字照原样
 * 排在后面。现在那一档打勾（`null` 是默认）。
 * @param {string[]} levels 这个模型报的几档
 * @param {string|null} current
 * @returns {{level: string|null, title: string, current: boolean}[]}
 */
export function effortRows(levels, current) {
  const order = /** @type {(string|null)[]} */ (res.layout.effort_order);
  const known = order.filter((lv) => lv === null || levels.includes(lv));
  const rest = levels.filter((lv) => !order.includes(lv));
  return [...known, ...rest].map((level) => ({ level, title: effortLabel(level), current: level === current }));
}

/**
 * 思考程度子菜单贴在哪一边展开：先看主菜单右边够不够宽；不够再看左边；两边都不够（手机等窄屏）叠在主菜单内部、贴在思考程度行上方。
 * @param {{left: number, right: number}} menu 主菜单在视口里的左右边（px）
 * @param {number} subWidth 子菜单宽（px）
 * @param {number} viewport 视口宽（px）
 * @param {number} [gap] 子菜单与主菜单的间距（px）
 * @param {number} [margin] 离视口边缘至少留多少（px）
 * @returns {'right'|'left'|'over'}
 */
export function subSide(menu, subWidth, viewport, gap = 4, margin = 8) {
  if (viewport - menu.right - gap >= subWidth + margin) return 'right';
  if (menu.left - gap >= subWidth + margin) return 'left';
  return 'over';
}
