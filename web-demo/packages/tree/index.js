// @ts-check
//! 目录树卡片（软件包 `tree`，蓝图 `web.md`「目录树卡片」）：挂进 Markdown 的按键分派挂载位 `markdown.code`，键是空的（没写语言）和
//! `tree`、`text`、`txt`、`plaintext`；认不出是目录树的交回 `null`，照代码块写。停用了没人接这几个键，照代码块写。

import { parseTree } from './parse.js';
import { treeCard } from './card.js';

/** 接哪几种语言：没写的、写了 `tree` 的、纯文字的 */
const KEYS = ['', 'tree', 'text', 'txt', 'plaintext'];

/** @param {any} ctx */
export function apply(ctx) {
  const deps = { codeBlock: ctx.markdown.codeBlock, copy: ctx.markdown.copy, t: (path, fields) => ctx.text(path, fields) };
  for (const key of KEYS) {
    ctx.slots.mount('markdown.code', {
      id: `tree:${key || 'plain'}`,
      key,
      render: ({ text, say }) => {
        const nodes = parseTree(text, key === 'tree' ? 1 : 2);
        return nodes ? treeCard(nodes, text, say, deps) : null;
      },
    });
  }
}
