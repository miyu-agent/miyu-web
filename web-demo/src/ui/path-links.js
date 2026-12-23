// @ts-check
//! 回答里写的路径能点（蓝图 `web.md`「她的回答：Markdown」第 4 条）：正文、行内代码里像路径（`model/path-words.js`）、文件或者目录真在的
//! 那几截，点了照默认程序打开（`lib/open-file.js`）。平时的样子不变，悬停才有下划线。
//!
//! - 在不在问宿主（`files.kinds`）：她在写的时候不问；写完了、快滚进视口了才问，收着的折叠块点开再问。一条回答去重，问过的按路径记着，
//!   换会话回来、重画都不再问；页面不在这台电脑上的一次都不问。
//! - 重画：新造的那一份放进页面以前就照记着的包好（`dress`），和页面里留着的一模一样，没变的块照旧留着原来的节点，能点的不丢、不闪。

import { h } from './dom.js';
import { opener } from '../core/host.js';
import { pathAttrs } from '../lib/open-file.js';
import { INLINE_TAGS } from '../markdown/html.js';
import { pathWords } from '../model/path-words.js';

/** 记几条回答（一条回答几十个路径，几百条才几百 kB） */
const KEEP = 300;
/** 离视口多远就问 */
const NEAR = '600px 0px';

/** 往里找的标签：正文的段落、列表、表格、折叠块、行内的强调和代码；代码块、公式、链接、图、卡片不进去 */
const TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'DETAILS', 'SUMMARY',
  'SECTION', 'CODE', ...INLINE_TAGS.filter((t) => t !== 'span').map((t) => t.toUpperCase())]);
/** 包着正文的几种 div；带类名的 span 是公式、已经包好的，不进去 */
const BOXES = ['md-html', 'md-details-body', 'markdown-table-scroll'];

/** @param {any} el */
const enters = (el) => TAGS.has(el.tagName) || (el.tagName === 'DIV' && BOXES.some((c) => el.classList.contains(c))) || (el.tagName === 'SPAN' && !el.className);

/**
 * 把里面的每一段字交给 `visit`。`folded` 给了的，收着的折叠块只看标题那一行，交给它。
 * @param {any} root @param {(text: Text) => void} visit @param {(details: HTMLDetailsElement) => void} [folded]
 */
function walk(root, visit, folded) {
  for (const node of [...root.childNodes]) {
    if (node.nodeType === 3) visit(node);
    else if (node.nodeType !== 1 || !enters(node)) continue;
    else if (folded && node.tagName === 'DETAILS' && !node.open) {
      folded(node);
      for (const k of node.children) if (k.tagName === 'SUMMARY') walk(k, visit, folded);
    } else walk(node, visit, folded);
  }
}

/**
 * 一条回答记着的：路径 → 文件、目录、不在（`null`）、还没问到（`undefined`）；正在问几批、问到了包哪几份（问的时候重画过的不止一份，只在问的
 * 时候拿着）。
 * @typedef {{known: Map<string, 'file'|'dir'|null|undefined>, asking: number, nodes: Set<any>}} Known
 * @typedef {import('./rich.js').Where} Where
 */

export class PathLinks {
  /** @param {any} files 宿主的 `files`（`local`、`kinds`） */
  constructor(files) {
    this.files = files;
    /** `会话|回答的范围` → 记着的 @type {Map<string, Known>} */
    this.answers = new Map();
    /** 画好了、还没快滚进视口的 @type {WeakMap<Element, () => void>} */
    this.waiting = new WeakMap();
    /** @type {IntersectionObserver|null} */
    this.near = null;
  }

  /**
   * 一条回答的两个扩展点（`markdown/render.js` 的 `Hooks`）。
   * @param {string} scope @param {Where} where
   */
  hooks(scope, where) {
    const key = `${where.session}|${scope}`;
    return {
      /** 新造的那一份：照记着的包好；又在写了的（重做的那一轮）以前问到的不算 @param {any} fresh @param {{streaming: boolean}} state */
      dress: (fresh, state) => {
        if (state.streaming) return void this.answers.delete(key);
        const rec = this.answers.get(key);
        if (rec) dress(fresh, rec, where);
      },
      /** 画好了：写完了的等快滚进视口再问 @param {any} container @param {{streaming: boolean}} state */
      after: (container, state) => {
        if (state.streaming || !this.files?.local?.()) return;
        const rec = this.record(key);
        if (rec.asking) rec.nodes.add(container);
        this.soon(container, () => this.ask(container, rec, where));
      },
    };
  }

  /** @param {string} key @returns {Known} */
  record(key) {
    const rec = this.answers.get(key) ?? { known: new Map(), asking: 0, nodes: new Set() };
    this.answers.delete(key);
    this.answers.set(key, rec);
    if (this.answers.size > KEEP) this.answers.delete(/** @type {string} */ (this.answers.keys().next().value));
    return rec;
  }

  /** 快滚进视口的时候做 @param {Element} container @param {() => void} run */
  soon(container, run) {
    if (typeof IntersectionObserver !== 'function') return run();
    this.near ??= new IntersectionObserver((list, near) => {
      for (const { target, isIntersecting } of list) {
        if (!isIntersecting) continue;
        near.unobserve(target);
        this.waiting.get(target)?.();
        this.waiting.delete(target);
      }
    }, /** @type {any} */ ({ rootMargin: NEAR, scrollMargin: NEAR }));
    this.waiting.set(container, run);
    this.near.observe(container);
  }

  /** 里面还没问过的一起问，问到了包上 @param {any} root 这一份回答，或者里面点开了的一个折叠块 @param {Known} rec @param {Where} where @param {any} [container] */
  ask(root, rec, where, container = root) {
    /** @type {string[]} */
    const want = [];
    walk(root, (text) => {
      for (const { paths } of pathWords(text.data, where)) {
        for (const path of paths) {
          if (rec.known.has(path)) continue;
          rec.known.set(path, undefined);
          want.push(path);
        }
      }
    }, (details) => details.addEventListener('toggle', () => this.ask(details, rec, where, container), { once: true }));
    if (rec.asking || want.length) rec.nodes.add(container);
    // 都问过了：画好以后才问到的（同一轮的另一段也写着它）补包上
    if (!want.length) return dress(container, rec, where);
    rec.asking += 1;
    Promise.resolve(this.files.kinds(want)).catch(() => []).then((kinds) => {
      want.forEach((path, i) => rec.known.set(path, kinds[i] ?? null));
      for (const node of rec.nodes) dress(node, rec, where);
      rec.asking -= 1;
      if (!rec.asking) rec.nodes.clear();
    });
  }
}

/** 真在的那几截包成能点的：只换字节点，别的节点不动 @param {any} root @param {Known} rec @param {Where} where */
function dress(root, rec, where) {
  if (![...rec.known.values()].some(Boolean)) return;
  walk(root, (text) => {
    /** @type {any[]} */
    const parts = [];
    let at = 0;
    for (const { start, end, paths } of pathWords(text.data, where)) {
      const path = paths.find((p) => rec.known.get(p) !== null);
      if (path == null || !rec.known.get(path)) continue;
      if (start > at) parts.push(text.data.slice(at, start));
      parts.push(h('span.path-ref', pathAttrs(path, () => void opener()?.open(path)), text.data.slice(start, end)));
      at = end;
    }
    if (!parts.length) return;
    if (at < text.data.length) parts.push(text.data.slice(at));
    text.replaceWith(...parts);
  });
}
