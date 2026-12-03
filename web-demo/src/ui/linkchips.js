// @ts-check
//! 段尾链接的小标签（蓝图 `web.md`「链接卡片」第 6 条，2026-12-03 项目主人定，照 ChatGPT）：一段话、一个列表项、表格一格末尾的链接换成
//! 「网站图标 + 短名字」的小标签，悬停弹一张小卡片（标题、摘要、网站），点了照旧在新标签页打开。哪几个算段尾、写什么在
//! `model/linkchip.js`；资料和链接卡片同一份（`link.preview`，`linkcards.js` 记着），取不到的照主机名写、图标画成链接符号（Lucide `link` 的线条图，不用字符：Windows 会把 🔗 这类画成彩色 emoji）。
//!
//! 她还在写的那一条，最后一块先照普通链接画：字还会接上来，现在的段尾一会儿就成了句子中间（蓝图同一条）。

import { h, icon, setUrl } from './dom.js';
import { res } from '../util/res.js';
import { blobUrl } from '../core/host.js';
import { knownPreview, previewFor } from './linkcards.js';
import { chipLabel, hostOf, trailingLinks } from '../model/linkchip.js';

/**
 * 一个子节点照 `trailingLinks` 要的样子描述。
 * @param {ChildNode} node
 * @returns {import('../model/linkchip.js').Bit}
 */
function bit(node) {
  if (node.nodeType === Node.TEXT_NODE) return { kind: 'text', text: node.textContent ?? '' };
  if (!(node instanceof HTMLElement)) return { kind: 'other' };
  if (node.tagName === 'BR') return { kind: 'br' };
  if (node.tagName === 'A' && !node.classList.contains('link-card')) return { kind: 'a', href: node.getAttribute('href') ?? '' };
  return { kind: 'other' };
}

/**
 * 图标：核心存成 blob 的照 blob 取；认不出网站的（没有图标、图标坏了）画一个链接符号（2026-12-03 主人：原来画首字母，
 * 认得出图标的照旧）。
 * @param {any} preview
 */
function mark(preview) {
  const generic = () => h('span.link-chip-icon.is-generic', icon('link'));
  if (!preview?.icon) return generic();
  const img = h('img.link-chip-icon', { alt: '', decoding: 'async', onerror: () => img.replaceWith(generic()) });
  setUrl(img, 'src', blobUrl(preview.icon.blob, preview.icon.media_type));
  return img;
}

/** 小标签的里面：图标、名字。 @param {string} href @param {any} preview */
function inside(href, preview) {
  return [mark(preview), h('span.link-chip-label', chipLabel(href, preview))];
}

/** 一个小标签（`<a>`，整个能点）。 @param {string} href */
function chip(href) {
  const preview = knownPreview(href);
  const node = h('a.link-chip', {
    href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': chipLabel(href, preview),
    onmouseenter: () => showPop(node, href), onmouseleave: hidePop, onfocus: () => showPop(node, href), onblur: hidePop,
  }, inside(href, preview));
  return node;
}

/** 悬停时弹的那一张（整页一张）。 @type {HTMLElement|null} */
let pop = null;

/** 弹卡片：标题、摘要、网站；资料还没取回的不弹。 @param {HTMLElement} at @param {string} href */
function showPop(at, href) {
  hidePop();
  const preview = knownPreview(href);
  if (!preview?.title && !preview?.description) return;
  pop = h('div.link-chip-pop', { role: 'tooltip' },
    preview.title ? h('strong.link-chip-pop-title', preview.title) : null,
    preview.description ? h('p.link-chip-pop-desc', preview.description) : null,
    h('span.link-chip-pop-site', [preview.site, hostOf(href)].filter(Boolean).join(' · ')));
  document.body.append(pop);
  const box = at.getBoundingClientRect();
  const width = pop.offsetWidth;
  const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
  const below = box.bottom + 6 + pop.offsetHeight <= window.innerHeight;
  pop.style.left = `${left}px`;
  pop.style.top = `${below ? box.bottom + 6 : box.top - 6 - pop.offsetHeight}px`;
}

function hidePop() {
  pop?.remove();
  pop = null;
}

/**
 * 画完一块正文以后调（`rich.js` 的 `after`）：段尾的链接换成小标签；资料还没有的去取（每一条最多取 `link_chips.tries` 个），回来了
 * 换上标题和图标。`streaming` 是她还在写：最后一块不换。
 * @param {HTMLElement} container
 * @param {boolean} streaming
 */
export function scanChips(container, streaming) {
  let asked = 0;
  for (const block of container.querySelectorAll('p, li, td, th')) {
    if (block.tagName === 'LI' && block.querySelector(':scope > p')) continue;
    if (streaming && isLast(block, container)) continue;
    const kids = [...block.childNodes];
    const alone = block.tagName === 'TD' || block.tagName === 'TH';
    for (const i of trailingLinks(kids.map(bit), { alone })) {
      const link = /** @type {HTMLElement} */ (kids[i]);
      const href = link.getAttribute('href') ?? '';
      const node = chip(href);
      link.replaceWith(node);
      if (knownPreview(href) !== undefined || asked >= res.markdown.link_chips.tries) continue;
      asked += 1;
      previewFor(href).then((preview) => {
        if (!preview || !node.isConnected) return;
        node.replaceChildren(...inside(href, preview));
        node.setAttribute('aria-label', chipLabel(href, preview));
      });
    }
  }
}

/** 这一块是不是这一条最后那一块（或者在最后那一块里面）。 @param {Element} block @param {HTMLElement} container */
function isLast(block, container) {
  const last = container.lastElementChild;
  return !!last && (last === block || last.contains(block));
}

// 滚动时卡片不跟着走：收掉（鼠标没动、正文滚过去了，`mouseleave` 不一定来）。
if (typeof window !== 'undefined') window.addEventListener('scroll', hidePop, true);
