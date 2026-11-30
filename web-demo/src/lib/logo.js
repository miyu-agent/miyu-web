// @ts-check
//! 供应商的图标（蓝图 `web.md`「供应商的图标」；2026-10-11 项目主人看过两套的对比定：有彩色的用 lobe-icons 的彩色版，其余用 models.dev 的
//! 单色）：核心在 `provider.catalog`、`model.list` 的每一家给 `logo: {svg, tint}`，图标由核心拉好存在本地，网页不连外网。
//!
//! - 单色的（`tint`）照字色画：CSS 遮罩铺 `currentColor`，深色、浅色、跟着人格的配色都跟着走；
//! - 彩色的照原样画：`<img>` 的 data 地址；
//! - 都不把 SVG 插进页面（图里带脚本也跑不了）；没有图的画名称的第一个字；
//! - 老核心没有 `logo` 这一格：不画图标位，照原来的样子（`hasLogos`）。
//! - 软件包带的供应商（那一项带 `package`，例如扩展 miyu-antigravity 的 Antigravity）不在目录里、核心给不出图标：画那个包自带的图标
//!   （`[package] logo`，`package.logo` 取，2026-11-30 主人：「这一项改进一下」）；包没带图标、取不到的照旧画名称的第一个字。
//!   取的办法由内核起来时交进来（`usePackageLogos`），取到的记在这个页面里，同一个包只取一次。

import { h } from './dom.js';

/** @typedef {{svg: string, tint: boolean}|null|undefined} Logo 核心给的一家的图标 */

/** 核心给不给图标：有一项带 `logo` 这一格（哪怕是 `null`）就是给。 @param {any[]|null|undefined} items */
export const hasLogos = (items) => (items ?? []).some((x) => x && typeof x === 'object' && 'logo' in x);

/** SVG 原文写成 data 地址。 @param {string} svg */
export const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * 画成哪一种：单色（`tint`，照字色）、彩色（`color`，照原样）、没有图的写名称的第一个字（`initial`）。
 * @param {Logo} logo @param {string} name
 * @returns {{kind: 'tint'|'color', url: string}|{kind: 'initial', text: string}}
 */
export function logoPlan(logo, name) {
  if (logo && typeof logo.svg === 'string' && logo.svg) return { kind: logo.tint ? 'tint' : 'color', url: svgUrl(logo.svg) };
  return { kind: 'initial', text: ([...String(name ?? '').trim()][0] ?? '').toUpperCase() };
}

/** 取一个软件包自带图标的办法（交回 `package.logo` 的回应），内核交进来；没交的不取 @type {((id: string) => Promise<any>)|null} */
let fetchPackageLogo = null;
/** 取过的包：编号 → 图的 data 地址（取不到的是 `null`） @type {Map<string, string|null>} */
const packageLogos = new Map();
/** 在取的包 @type {Map<string, Promise<string|null>>} */
const asking = new Map();

/** 内核起来时交进取包图标的办法（重连以后再交一次也行：取过的清掉重取）。 @param {((id: string) => Promise<any>)|null} fn */
export function usePackageLogos(fn) {
  fetchPackageLogo = fn;
  packageLogos.clear();
  asking.clear();
}

/** 一个软件包自带的图标：取过的当场交回（没有的 `null`），没取过的交 `undefined` 并开始取。 @param {string} id */
function packageLogo(id) {
  if (packageLogos.has(id)) return packageLogos.get(id);
  if (!fetchPackageLogo || asking.has(id)) return undefined;
  const run = Promise.resolve(fetchPackageLogo(id))
    .then((got) => (typeof got?.data === 'string' && typeof got?.media_type === 'string' ? `data:${got.media_type};base64,${got.data}` : null), () => null)
    .then((src) => {
      packageLogos.set(id, src);
      asking.delete(id);
      return src;
    });
  asking.set(id, run);
  return undefined;
}

/**
 * 一家的图标。`pkg` 是带这一家的软件包（`model.list` 那一项的 `package`）：核心没给图标的，画这个包自带的图标；还在取的先画第一个字，
 * 取到了换掉。
 * @param {Logo} logo @param {string} name @param {string|null} [pkg]
 */
export function logoEl(logo, name, pkg = null) {
  const plan = logoPlan(logo, name);
  if (plan.kind === 'initial' && typeof pkg === 'string' && pkg) {
    const img = (/** @type {string} */ src) => h('img.prov-logo.is-package', { src, alt: '', 'aria-hidden': 'true' });
    const got = packageLogo(pkg);
    if (got) return img(got);
    const el = h('span.prov-logo.is-initial', { 'aria-hidden': 'true' }, plan.text);
    // 换的时候带上调用的那一边后加的类（设置页大图标的 `is-big`）
    if (got === undefined) asking.get(pkg)?.then((src) => {
      if (!src) return;
      const next = img(src);
      for (const c of el.classList) if (c !== 'is-initial') next.classList.add(c);
      el.replaceWith(next);
    });
    return el;
  }
  if (plan.kind === 'color') return h('img.prov-logo', { src: plan.url, alt: '', 'aria-hidden': 'true' });
  if (plan.kind === 'tint') {
    const el = h('span.prov-logo.is-tint', { 'aria-hidden': 'true' });
    el.style.setProperty('--logo', `url("${plan.url}")`);
    return el;
  }
  return h('span.prov-logo.is-initial', { 'aria-hidden': 'true' }, plan.text);
}
