// @ts-check
//! 了结以后留下的（蓝图 `web.md`「确认和提问」第 6 条）怎么画（`node`）：由正文那一层照日志排、经挂载位 `chat.item` 交给这里画
//! （`index.js`），夹在她这一轮里。留什么由 `model.js` 的 `report`、`reportOf` 算，这里只画。

import { h, icon } from '../../src/lib/dom.js';
import { unfold } from '../../src/lib/motion.js';

export class Reports {
  /** @param {(key: string, fields?: Record<string, any>) => string} text */
  constructor(text) {
    this.text = text;
    /** 收起了的（照条目的键记，重画以后照旧收着；换了页面、刷新回到展开） @type {Set<string>} */
    this.folded = new Set();
  }

  /**
   * 提问当成时间线的一步（蓝图「确认和提问」第 6 条，2026-10-24 项目主人：不要卡片）：头一行前面一个图标、「你回答了 N 个问题」，下面一问一答——
   * 问题原文暗色，下一行「→ 回答」，几问之间空一行，自己写的几行照原样分行、和「→」后面的字对齐（2026-12-07 主人经 LiteMiyu 转来：「提问，选择了回答之后显示的
   * 不是问题和回答」，原来一道一行「短名：回答」，问的那一整句没了；终端同一天改成一样的样子）。取消的照别的提示行，暗色一行。
   * 头一行点一下（或停着按 Enter、空格）收起、展开下面的一问一答，同时间线的一步：悬停露一个向右的箭头，展开时转下来；默认展开
   * （2026-12-11 主人：「点击可以收起展开就更好了」）。
   * @param {any} r @param {boolean} fresh @param {string} [key] 条目的键：记收没收
   */
  node(r, fresh, key) {
    const t = this.text;
    const cls = fresh ? '.is-fresh' : '';
    if (r.type === 'answered') {
      const id = key ?? '';
      const folded = this.folded.has(id);
      /** @type {HTMLElement} */
      let el;
      // 收起、展开照页面通用的那一套缓（`.unfold`：外层的行高从 0fr 缓到 1fr，里面淡入、升上来；同时间线点开一步、右栏的卡片）
      const toggle = () => {
        const now = !el.classList.contains('is-folded');
        el.classList.toggle('is-folded', now);
        unfold(body, !now);
        head.setAttribute('aria-expanded', String(!now));
        if (now) this.folded.add(id); else this.folded.delete(id);
      };
      const head = h('div.asked-line.asked-head', {
        role: 'button', tabindex: '0', 'aria-expanded': String(!folded), onclick: toggle,
        onkeydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } },
      },
        h('span.asked-node', icon('message-circle')),
        h('div.asked-text', t('answered_head', { n: r.rows.length }), r.who ? h('span.asked-who', t('answered_who', { who: r.who })) : null),
        h('span.tl-chevron', icon('chevron-right')));
      // 一问一答放在会缓的那一层里；竖线也画在里面，跟着一起收
      const body = h(`div.unfold.asked-body${folded ? '' : '.is-on'}`, h('div.unfold-inner', h('div.asked-pairs', r.rows.map((/** @type {any} */ row) => h('div.asked-line.asked-pair',
        h('span.asked-node'),
        h('div.asked-text',
          h('div.asked-question', row.question),
          h('div.asked-reply',
            row.answer?.text ? h('span.asked-answer', row.answer.text) : row.answer ? null : h('span.asked-answer.is-missing', t('unanswered'))),
          row.answer?.notes ? h('div.asked-notes', t('notes_line', { notes: row.answer.notes })) : null))))));
      if (folded) body.inert = true;
      el = h(`div.asking-report.asking-answered${cls}${folded ? '.is-folded' : ''}`, head, body);
      return el;
    }
    return h(`div.asking-report.is-cancelled${cls}`, h('span.asking-dot', '●'), t(r.kind === 'ask' ? 'cancelled_question' : 'cancelled_approval'));
  }
}
