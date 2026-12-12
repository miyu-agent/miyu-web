// @ts-check
//! 人格的背景图那一格的两张小图（蓝图 `web.md`「跟着人格的外观」第 4 条、「第一次引导」第 8 条，核心 P-18）：浅色、深色并排，各自下面写
//! 「浅色」「深色」。有图的、空的那一张怎么画由用的一方交（设置页的编辑卡片带「焦点」、当场存；引导里不带、点「下一步」时一起存）；没设的那一张
//! 画另一张的淡图、写「同浅色」「同深色」，点它添加（挑法同整页铺的时候，`backdrops.js`）。两处同一份样子（`style.css` 的 `.setup-bg-pair`）。

import { h, icon } from '../../src/lib/dom.js';
import { thumbOf, stillImage } from '../../src/lib/media-kind.js';
import { reduced } from '../../src/lib/motion.js';
import { backdropsOf } from './backdrops.js';

/** @typedef {'background'|'background_dark'} Kind */
/** @typedef {{url: string, type: string}} Media 一张的地址、媒体类型 */

/**
 * 小图里放的：图（动图照常动）是 `<img>`；视频（核心 P-19）是一个静音、不放的 `<video>`，只露第一帧（`#t=0.1` 叫浏览器把那一帧取出来；
 * 小图里不放，省电）。系统设了减少动态效果的，图换成第一帧的静态图（[`thumbOf`]）。
 * @param {Media} media
 */
export function mediaEl(media) {
  const how = thumbOf(media.type, reduced());
  if (how === 'as-is') return h('img', { src: media.url, alt: '' });
  if (how === 'still') {
    // 系统设了减少动态效果：画好第一帧以前先空着，不闪一下动的
    const img = /** @type {HTMLImageElement} */ (h('img', { alt: '' }));
    stillImage(media.url).then((url) => { img.src = url ?? media.url; });
    return img;
  }
  const video = /** @type {HTMLVideoElement} */ (h('video', { muted: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true' }));
  video.muted = true;
  video.src = `${media.url}#t=0.1`;
  return video;
}

/**
 * 两张并排。
 * @param {(key: string) => string} t 字
 * @param {Record<Kind, boolean>} own 这一张有没有（存着的、选了没存的；地址还没取到的也算有）
 * @param {Record<Kind, Media|null>} urls 这一张的地址、媒体类型；没有、还没取到的 `null`
 * @param {{image: (kind: Kind, media: Media) => Node, empty: (kind: Kind) => Node, pick: (kind: Kind) => void, touched?: (kind: Kind) => void, busy?: (kind: Kind) => Node|null}} draw
 *   有图的那一张（照 [`mediaEl`] 画图、视频）、空的那一张怎么画；点淡图选一张；点过哪一张（设置页照它在重画以后放回焦点）；在传的那一张上
 *   盖的一层（[`busyLayer`]，核心 P-20）
 */
export function bgPair(t, own, urls, draw) {
  const shown = backdropsOf({ background: own.background ? 'own' : null, background_dark: own.background_dark ? 'own' : null });
  /** @param {Kind} kind @param {'light'|'dark'} mode */
  const slot = (kind, mode) => {
    const url = urls[kind];
    const other = shown[mode];
    const borrowed = !own[kind] && other ? urls[other.kind] : null;
    const pic = url ? draw.image(kind, url)
      : borrowed ? borrowedPic(t, kind, borrowed, t(mode === 'dark' ? 'edit.bg_same_light' : 'edit.bg_same_dark'), () => draw.pick(kind))
        : draw.empty(kind);
    const busy = draw.busy?.(kind);
    if (busy) /** @type {HTMLElement} */ (pic).append(busy);
    return h('div.setup-bg-slot', { 'data-kind': kind, onclick: () => draw.touched?.(kind) },
      pic, h('span.setup-bg-label', t(mode === 'dark' ? 'edit.bg_dark' : 'edit.bg_light')));
  };
  return h('div.setup-bg-pair', slot('background', 'light'), slot('background_dark', 'dark'));
}

/**
 * 在传的那一张小图上盖的一层（核心 P-20：背景可以到 100 MiB，传一阵子）：半透明的底（同附件在传的 `.attach-busy`）、正中百分数、下沿一条
 * 进度（同装软件包的 `.mk-bar`，主色从左长过去），右上角 × 取消（同移除的那个小 ×）。交回这一层和报进度的函数（0–1）。
 * @param {(key: string) => string} t @param {() => void} cancel
 */
export function busyLayer(t, cancel) {
  const pct = h('span.setup-pic-pct', '0%');
  const bar = h('span.setup-pic-bar');
  const title = t('edit.upload_cancel');
  const el = h('span.setup-pic-busy', pct, bar,
    h('button.setup-pic-remove', { type: 'button', title, 'aria-label': title, onclick: (/** @type {Event} */ e) => { e.stopPropagation(); cancel(); } }, icon('x')));
  return {
    el,
    /** @param {number} share 传了多少（0–1） */
    set: (share) => {
      const n = Math.max(0, Math.min(100, Math.floor(share * 100)));
      pct.textContent = `${n}%`;
      bar.style.setProperty('--pct', `${n}%`);
    },
  };
}

/**
 * 没设的那一张：另一张的淡图，写「同浅色」「同深色」和一个加图的记号；点它选一张，悬停照有图的盖一层写「添加」。没有 ×、没有「焦点」。
 * @param {(key: string) => string} t @param {Kind} kind @param {Media} url 另一张 @param {string} same @param {() => void} pick
 */
function borrowedPic(t, kind, url, same, pick) {
  const title = t(`edit.${kind}_change`);
  return h(`div.setup-pic.is-${kind}`,
    h('button.setup-pic-main.is-borrowed', { type: 'button', title, 'aria-label': title, onclick: pick },
      mediaEl(url),
      h('span.setup-pic-borrowed', icon('image-plus'), same),
      h('span.setup-pic-hover', { 'aria-hidden': 'true' }, t('edit.add_short'))));
}
