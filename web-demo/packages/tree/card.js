// @ts-check
//! 目录树卡片（蓝图 `web.md`「目录树卡片」第 3～5 条）：样子照代码块的卡片，头一行「目录树」、切「源码」、复制原文；
//! 一行一项，文件夹点了收起、展开，悬停露出「复制路径」。用到的都由入口交进来（`Deps`），没有模块级的状态。

import { h, icon } from '../../src/lib/dom.js';
import { visible } from './parse.js';

/**
 * @typedef {{codeBlock: (block: any, ctx: any) => HTMLElement, copy: (text: string, say?: (text: string, good?: boolean) => void) => void,
 *   t: (path: string, fields?: any) => string}} Deps Markdown 的代码块和复制、这个包的字
 */

/**
 * @param {import('./parse.js').Node[]} nodes
 * @param {string} source 原文（切源码、复制原文用）
 * @param {(text: string, good?: boolean) => void} say 提示（复制了几个字）
 * @param {Deps} deps
 */
export function treeCard(nodes, source, say, deps) {
  const { codeBlock, copy, t } = deps;
  /** @type {Set<number>} */
  const folded = new Set();
  const rows = nodes.map((node, k) => row(node, k));
  const body = h('div.tree-body', { role: 'tree' }, rows);
  const code = codeBlock({ lang: '', text: source, closed: true }, { hooks: {}, say });
  // 只要原来那个代码块的代码那一截：头一行这一块自己有
  const pre = /** @type {HTMLElement} */ (code.querySelector('pre'));
  pre.hidden = true;
  pre.classList.add('tree-source');
  const toggle = h('button.tree-source-toggle', { type: 'button', 'aria-expanded': 'false' }, t('source'));
  // 切过去、切回来这一块高度不变：源码照树的高度，长了在里面滚、短了下面空着
  toggle.addEventListener('click', () => {
    const showing = pre.hidden;
    if (showing) pre.style.height = `${body.offsetHeight}px`;
    pre.hidden = !showing;
    body.hidden = showing;
    toggle.textContent = t(showing ? 'tree' : 'source');
    toggle.classList.toggle('is-active', showing);
    toggle.setAttribute('aria-expanded', String(showing));
  });
  const copyButton = h('button.code-copy-button', { type: 'button', title: t('copy'), 'aria-label': t('copy'), onclick: () => copy(source, say) }, icon('copy'));
  return h('div.code-block.tree-block',
    h('div.code-toolbar.tree-toolbar', h('span', t('label')), h('div.tree-actions', toggle, copyButton)),
    body, pre);

  /** 一行：缩进的细竖线、箭头（文件夹）、图标、名字、注释、复制路径。 @param {import('./parse.js').Node} node @param {number} k */
  function row(node, k) {
    const pathLabel = t('copy_path');
    const copyPath = h('button.tree-copy-path', {
      type: 'button', title: `${pathLabel}：${node.path}`, 'aria-label': pathLabel,
      onclick: (/** @type {MouseEvent} */ e) => {
        e.stopPropagation();
        copy(node.path, say);
      },
    }, icon('copy'));
    // 下面有东西的文件夹才能收起：带箭头、开着的图标；空的文件夹是合上的图标、不能点
    const el = h(`div.tree-row${node.kids ? '.is-dir' : ''}`,
      { role: 'treeitem' },
      h('span.tree-indent'),
      h('span.tree-chevron', node.kids ? icon('chevron-right') : null),
      h('span.tree-icon', icon(node.kids ? 'folder-open' : node.dir ? 'folder' : 'file')),
      h('span.tree-name', node.name),
      node.comment ? h('span.tree-comment', node.comment) : null,
      copyPath);
    el.style.setProperty('--tree-depth', String(node.depth));
    if (node.kids) {
      el.tabIndex = 0;
      el.setAttribute('aria-expanded', 'true');
      const flip = () => {
        if (folded.has(k)) folded.delete(k);
        else folded.add(k);
        const open = !folded.has(k);
        el.classList.toggle('is-folded', !open);
        el.setAttribute('aria-expanded', String(open));
        replaceIcon(el, open ? 'folder-open' : 'folder');
        visible(nodes, folded).forEach((shown, i) => { rows[i].hidden = !shown; });
      };
      el.addEventListener('click', flip);
      el.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          flip();
        }
      });
    }
    return el;
  }
}

/** 换文件夹的图标（开着、收着）。 @param {HTMLElement} el @param {string} name */
function replaceIcon(el, name) {
  el.querySelector('.tree-icon')?.replaceChildren(icon(name));
}
