// @ts-check
//! 放在侧边栏的界面块挂成右侧边栏的卡（蓝图 `web.md`「界面块」第 1 条、「仪表盘」第 4 条「扩展的卡」；2026-11-30 主人定「面板」那一页拿掉）：
//! 一块一张，挂进软件包「仪表盘」声明的挂载位 `side.cards`（停用了右侧边栏就没有这个挂载位，挂的等着），编号 `<包>/<块>`，和自带的四张
//! 一起在设置里排先后、关掉、改行数。头一行：包的图标、标题、暗字「· 软件名」、没在跑的「未运行」；内容照界面块的画法，不截行（卡自己有
//! 最大高度、在卡里滚）；还没内容的整张不出。内容变了叫 `ping`（右栏关着时开关上点提醒），头一回出来不叫（那一下算自动打开）。

import { h, hasIcon } from '../../src/lib/dom.js';
import { keyOf, rowsOf } from './model.js';
import { segment } from './render.js';

/** 扩展的卡排在自带的四张（20～50）后面 */
const ORDER_FROM = 100;

/**
 * @param {any} slots 这个包的挂载位（`ctx.slots`）
 * @param {{text: (path: string, fields?: any) => string, act: (action: any, block: import('./model.js').Block) => void}} opts
 */
export function sideCards(slots, opts) {
  /** 挂着的：键 → 收回挂载的、交来的卡、这一块现在的样子、上回画的内容 @type {Map<string, {undo: () => void, card: any, block: import('./model.js').Block, drawn: string|null}>} */
  const mounted = new Map();

  /** 照这一块画进它的卡 @param {{card: any, block: import('./model.js').Block, drawn: string|null}} m */
  const paint = (m) => {
    const { card, block } = m;
    if (!card) return;
    const title = block.title || block.source;
    card.icon(block.icon && hasIcon(block.icon) ? block.icon : 'package');
    card.title(title);
    card.head(
      title !== block.source ? h('span.dash-source', `· ${block.source}`) : null,
      block.running ? null : h('span.dash-source', opts.text('not_running')));
    card.fold();
    const content = Array.isArray(block.content) ? block.content : null;
    card.show(!!content);
    if (!content) return;
    const sig = JSON.stringify(content);
    if (sig === m.drawn) return;
    const before = m.drawn;
    m.drawn = sig;
    card.body(h('div.wg-card', content.map((seg) => segment(seg, block, { rows: Infinity, text: opts.text, act: opts.act }))));
    card.size(content.reduce((n, seg) => n + rowsOf(seg), 0));
    if (before !== null) card.ping();
  };

  return {
    /** 侧边栏的块换成这一份（先后照核心给的） @param {import('./model.js').Block[]} list */
    draw(list) {
      const keep = new Set(list.map(keyOf));
      for (const [k, m] of [...mounted]) {
        if (keep.has(k)) continue;
        m.undo();
        mounted.delete(k);
      }
      list.forEach((block, i) => {
        const k = keyOf(block);
        const had = mounted.get(k);
        if (had) {
          had.block = block;
          paint(had);
          return;
        }
        const m = { undo: () => {}, card: null, block, drawn: /** @type {string|null} */ (null) };
        mounted.set(k, m);
        m.undo = slots.mount('side.cards', {
          id: k, order: ORDER_FROM + i, keep: 2, shrink: 5,
          name: block.title || block.source, source: block.source, icon: block.icon && hasIcon(block.icon) ? block.icon : 'package',
          render: (/** @type {any} */ card) => {
            m.card = card;
            m.drawn = null;
            paint(m);
            return () => { m.card = null; };
          },
        });
      });
    },
    /** 全拿下来 */
    drop() {
      for (const m of mounted.values()) m.undo();
      mounted.clear();
    },
  };
}
