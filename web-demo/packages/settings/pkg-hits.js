// @ts-check
//! 软件包页的搜索也搜包里的设置项（蓝图 `web.md`「设置页」第 13 条；2026-12-12 主人：搜「自定义」想找「网页界面」里的「自定义词」，
//! 只写「没有匹配的软件包」）：包自己的字对不上、设置项的名字、说明、键对得上的，照样列出这个包，名字下面一行写对上的是哪几项；
//! 点了进它的信息页，对到头一项、亮一下（`dialog.revealSetting`）。核心的软件包、网页组件同一套。

import { h, icon } from '../../src/lib/dom.js';
import { editableKeys, pkgMatch } from './model.js';

/** 对到的那一项亮多久（毫秒），再用 `FADE_MS` 淡掉（淡的时长在样式里，跟着动效倍数） */
const FOUND_MS = 1400;
const FADE_MS = 600;

/**
 * 对得上的设置项：名字、说明、键、英文名字（核心 NS-1 的 `name_en`），同设置页左上角的搜索（不分大小写，`-`、`_`、`.` 当空格）；
 * 没在搜的一项都没有。
 * @template {{key: string, name?: string, description?: string, name_en?: string}} T
 * @param {string} query @param {T[]} items @returns {T[]}
 */
export function settingHits(query, items) {
  if (!String(query ?? '').trim()) return [];
  return items.filter((it) => pkgMatch(query, it.name, it.description, it.key, it.name_en));
}

/**
 * 软件包页列哪几个包、各带哪几项：包自己的字（`wordsOf`）对得上的照旧列、不带设置项；只有设置项（`itemsOf`，只在要的时候取）
 * 对得上的也列，带上那几项。先后照 `packages` 原来的。
 * @template P
 * @param {P[]} packages @param {string} query @param {(p: P) => Array<string|null|undefined>} wordsOf @param {(p: P) => any[]} itemsOf
 * @returns {{p: P, hits: any[]}[]}
 */
export function matchPackages(packages, query, wordsOf, itemsOf) {
  const out = [];
  for (const p of packages) {
    if (pkgMatch(query, ...wordsOf(p))) out.push({ p, hits: [] });
    else {
      const hits = settingHits(query, itemsOf(p));
      if (hits.length) out.push({ p, hits });
    }
  }
  return out;
}

/**
 * 网页组件能在设置页列出来的设置项（`editableKeys`：开关、选项、数……），名字、说明照界面语言。
 * @param {{local: (v: any) => string}} ctx @param {any} manifest
 * @returns {{key: string, name: string, description: string}[]}
 */
export function webSettingItems(ctx, manifest) {
  const specs = manifest?.settings ?? {};
  return editableKeys(specs).map((key) => ({
    key,
    name: ctx.local(specs[key].name ?? key),
    description: specs[key].description ? ctx.local(specs[key].description) : '',
  }));
}

/** 名字下面那一行的字：对上的几项的名字。 @param {any[]} hits @param {string} sep */
export const hitNames = (hits, sep) => hits.map((x) => x.name ?? x.key).join(sep);

/** 名字下面那一行（没对上设置项的没有）。 @param {any[]} hits @param {string} sep */
export const hitLine = (hits, sep) => (hits.length ? h('p.set-pkg-hit', icon('sliders-horizontal'), h('span', hitNames(hits, sep))) : null);

/**
 * 对到的那一行亮一下：收在「高级（N）」里的先展开（`look.js` 的 `fold`：头一个按钮、后面藏着的那几行），铺一层主色的淡底，过一会淡掉。
 * @param {HTMLElement} el
 */
export function lightUp(el) {
  const fold = /** @type {HTMLElement|null} */ (el.closest('.set-fold'));
  if (fold?.hidden) /** @type {HTMLElement|null} */ (fold.previousElementSibling)?.click();
  el.classList.remove('is-fading');
  el.classList.add('is-found');
  setTimeout(() => el.classList.add('is-fading'), FOUND_MS);
  setTimeout(() => el.classList.remove('is-found', 'is-fading'), FOUND_MS + FADE_MS);
}
