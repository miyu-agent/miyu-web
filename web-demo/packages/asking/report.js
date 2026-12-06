// @ts-check
//! 了结以后留下的（蓝图 `web.md`「确认和提问」第 6 条）怎么画（`node`）：由正文那一层照日志排、经挂载位 `chat.item` 交给这里画
//! （`index.js`），夹在她这一轮里。留什么由 `model.js` 的 `report`、`reportOf` 算，这里只画。

import { h, icon } from '../../src/lib/dom.js';

export class Reports {
  /** @param {(key: string, fields?: Record<string, any>) => string} text */
  constructor(text) {
    this.text = text;
  }

  /**
   * 提问当成时间线的一步（蓝图「确认和提问」第 6 条，2026-10-24 项目主人：不要卡片）：头一行前面一个图标、「你回答了 N 个问题」，下面一问一答——
   * 问题原文暗色，下一行「→ 回答」，几问之间空一行，自己写的几行照原样分行、和「→」后面的字对齐（2026-12-07 主人经 LiteMiyu 转来：「提问，选择了回答之后显示的
   * 不是问题和回答」，原来一道一行「短名：回答」，问的那一整句没了；终端同一天改成一样的样子）。取消的照别的提示行，暗色一行。
   * @param {any} r @param {boolean} fresh
   */
  node(r, fresh) {
    const t = this.text;
    const cls = fresh ? '.is-fresh' : '';
    if (r.type === 'answered') {
      const head = h('div.asked-line',
        h('span.asked-node', icon('message-circle')),
        h('div.asked-text', t('answered_head', { n: r.rows.length }), r.who ? h('span.asked-who', t('answered_who', { who: r.who })) : null));
      return h(`div.asking-report.asking-answered${cls}`, head, ...r.rows.map((/** @type {any} */ row) => h('div.asked-line.asked-pair',
        h('span.asked-node'),
        h('div.asked-text',
          h('div.asked-question', row.question),
          h('div.asked-reply',
            h('span.asked-mark', t('answer_mark')),
            row.answer?.text ? h('span.asked-answer', row.answer.text) : row.answer ? null : h('span.asked-answer.is-missing', t('unanswered'))),
          row.answer?.notes ? h('div.asked-notes', t('notes_line', { notes: row.answer.notes })) : null))));
    }
    return h(`div.asking-report.is-cancelled${cls}`, h('span.asking-dot', '●'), t(r.kind === 'ask' ? 'cancelled_question' : 'cancelled_approval'));
  }
}
