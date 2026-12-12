// @ts-check
//! 确认和提问的抽屉（蓝图 `web.md`「确认和提问」第 2–5 条）：画在输入框里（挂载位 `composer.takeover`），照 `model.js` 的抽屉画；
//! 按键、鼠标交给 `model.js` 算新的抽屉，交了、取消了交给 `index.js`。编辑（「输入其他答案」、补充、不允许的理由）用一个
//! 跟着字长高的框：`Enter` 保存、`Shift+Enter` 换行、`Esc` 退出编辑。

import { h, icon, replace } from '../../src/lib/dom.js';
import { optionMark, press, saveEdit, cancel, hasReview, onOther, answerOf, approvalHead, multiReady, submitMulti, onDeny, withReason, countdown, rowEdge } from './model.js';
import { isNewline, insertNewline } from '../../src/lib/newline.js';

/** 键 → `model.js` 的按键名 */
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Tab: 'tab', ' ': 'space', Enter: 'enter', n: 'n', N: 'n' };

export class Drawer {
  /**
   * @param {{max_vh: number, preview_min_width: number, esc_window_ms: number}} config
   * @param {(key: string, fields?: Record<string, any>) => string} text
   * @param {(result: import('./model.js').Result, d: import('./model.js').Drawer) => void} settle 交了、取消了
   * @param {() => string|null} home 家目录：确认里的路径写成 `~`
   */
  constructor(config, text, settle, home) {
    this.config = config;
    this.text = text;
    this.settle = settle;
    this.home = home;
    /** @type {import('./model.js').Drawer|null} */
    this.d = null;
    /** @type {'other'|'note'|'reason'|null} 在编辑哪一样 */
    this.editing = null;
    /**
     * 正在写、还没保存的字（「输入其他答案」、补充；键是 `other:第几道` 这样）：随写随记，抽屉重画、退出编辑再进来都还在
     * （蓝图「确认和提问」：`Esc` 退出编辑，打的字留着；2026-11-26 主人转来：手机上写完再点一下那一行，字没了、什么都没交）
     * @type {Map<string, string>}
     */
    this.drafts = new Map();
    /** 按过一下 `Esc` 的时刻（两下取消） */
    this.escAt = 0;
    this.pointer = '';
    /** 确认的倒计时那几个字（核心 CD-1）和走表 @type {HTMLElement|null} */
    this.timerEl = null;
    /** @type {any} */
    this.timer = 0;
    this.el = h('div.asking', { hidden: true, tabindex: '-1', role: 'dialog', style: `--asking-max-vh: ${config.max_vh}` });
    this.el.addEventListener('keydown', (e) => this.key(e));
    // 够宽时文字画放在选项右边
    new ResizeObserver(() => this.el.classList.toggle('is-wide', this.el.clientWidth >= config.preview_min_width)).observe(this.el);
  }

  get open() { return this.d != null; }

  /** 打开一个：焦点进抽屉。 @param {import('./model.js').Drawer} d */
  show(d) {
    this.d = d;
    this.editing = null;
    this.drafts.clear();
    this.escAt = 0;
    this.el.hidden = false;
    this.draw();
    this.el.focus({ preventScroll: true });
  }

  /** 焦点进抽屉（露出来以后才给得上）。 */
  focus() {
    this.el.focus({ preventScroll: true });
  }

  close() {
    this.drafts.clear();
    clearInterval(this.timer);
    this.timer = 0;
    this.d = null;
    this.editing = null;
    this.el.hidden = true;
    replace(this.el);
  }

  /** @param {import('./model.js').Step} step */
  step(step) {
    if (step.done) {
      this.finish(step.done);
      return;
    }
    this.d = step.d;
    this.editing = step.edit;
    this.draw();
  }

  /** @param {KeyboardEvent} e */
  key(e) {
    if (!this.d || e.isComposing || e.keyCode === 229) return;
    const inBox = /** @type {HTMLElement} */ (e.target).tagName === 'TEXTAREA';
    // 「不允许」后面的理由框：Enter 交，↑↓ 移走（写的字留着），Esc 照旧是两下取消的一下（照终端，2026-10-07）。写了几行的，
    // 只在第一行按 ↑、最后一行按 ↓ 才移走，中间的行照框自己在行之间走（2026-11-27 主人定；软换行折出来的行也算）
    if (inBox && /** @type {HTMLElement} */ (e.target).classList.contains('asking-reason')) {
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) {
        e.preventDefault();
        this.step(press(this.d, 'enter'));
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const edge = caretEdge(/** @type {HTMLTextAreaElement} */ (e.target));
        if (!(e.key === 'ArrowUp' ? edge.top : edge.bottom)) return;
        e.preventDefault();
        this.step(press(this.d, e.key === 'ArrowUp' ? 'up' : 'down'));
        this.el.focus({ preventScroll: true });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (Date.now() - this.escAt < this.config.esc_window_ms) return this.cancel();
        this.escAt = Date.now();
        this.drawKeys();
      }
      return;
    }
    if (inBox) {
      // Ctrl+J 换行（照 TUI，和输入框一样；Shift+Enter 由框自己换）
      if (e.ctrlKey && isNewline(e)) {
        e.preventDefault();
        insertNewline(/** @type {HTMLTextAreaElement} */ (e.target));
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.save(/** @type {HTMLTextAreaElement} */ (e.target).value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.editing = null;
        this.draw();
        this.el.focus({ preventScroll: true });
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (Date.now() - this.escAt < this.config.esc_window_ms) return this.cancel();
      this.escAt = Date.now();
      this.drawKeys();
      return;
    }
    // 光标在「不允许」上（悬停过去的，焦点还在抽屉上）直接打字：焦点进理由框，这个字照常打进去
    if (onDeny(this.d) && e.key.length === 1 && !/^[1-9]$/.test(e.key)) {
      this.focusReason();
      return;
    }
    const name = e.shiftKey && e.key === 'Tab' ? 'left' : /^[1-9]$/.test(e.key) ? e.key : KEYS[/** @type {keyof KEYS} */ (e.key)];
    if (!name || (e.shiftKey && e.key !== 'Tab')) return;
    e.preventDefault();
    this.escAt = 0;
    this.step(press(this.d, name));
    // 光标落到「不允许」上：焦点进它下面的理由框，接着打的字就是理由
    if (this.d && onDeny(this.d)) this.focusReason();
  }

  /** 理由框在的话焦点给它，光标放到末尾。 */
  focusReason() {
    const box = /** @type {HTMLTextAreaElement|null} */ (this.el.querySelector('.asking-reason'));
    if (!box) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
    grow(box);
  }

  /** 编辑的框里按了 `Enter`。 @param {string} value */
  save(value) {
    if (!this.d || !this.editing) return;
    const what = this.editing;
    this.editing = null;
    this.drafts.delete(`${what}:${this.d.tab}`);
    this.step(saveEdit(this.d, value, what));
    if (this.open) this.el.focus({ preventScroll: true });
  }

  /** 两下 `Esc`、点「取消」。 */
  cancel() {
    if (this.d) this.finish(cancel(this.d));
  }

  /**
   * 了结：先交出去（`index.js` 先把框还回来：这时抽屉还画着，框照抽屉的高度缓回去，不先塌成一条），再清掉抽屉；
   * 交出去的时候排着的下一个已经打开了的，不清。
   * @param {import('./model.js').Result} result
   */
  finish(result) {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    this.d = null;
    this.editing = null;
    this.settle(result, d);
    if (!this.d) this.close();
  }

  draw() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    const t = this.text;
    const review = d.tab === d.questions.length;
    this.timerEl = null;
    const scroll = h('div.asking-body', review ? this.reviewPage() : this.questionPage());
    replace(this.el,
      d.who ? h('div.asking-who', t('asking', { who: d.who })) : null,
      hasReview(d) ? this.tabs() : null,
      scroll,
      this.foot = h('div.asking-foot', this.keysEl = h('span.asking-keys'),
        h('span.asking-foot-right', h('button.asking-cancel', { type: 'button', onclick: () => this.cancel() }, t('cancel')), review ? null : this.editing === 'other' || this.editing === 'note' ? this.saveButton() : this.nextButton())));
    this.drawKeys();
    // 确认的倒计时（核心 CD-1）：一秒走一格；没带 `expires_at` 的不走
    this.tick();
    clearInterval(this.timer);
    this.timer = this.timerEl ? setInterval(() => this.tick(), 1000) : 0;
    // 画上去了才量得到：写了几行的框照字长高（单行的照本来的高，同 `grow`）
    for (const box of scroll.querySelectorAll('textarea.asking-edit')) grow(/** @type {HTMLTextAreaElement} */ (box));
    scroll.querySelector('.asking-option.is-selected')?.scrollIntoView({ block: 'nearest' });
    // 正在写的框（自己写的答案、补充）给焦点、量高度；「不允许」下面常驻的理由框不算（这时抽屉可能还没露出来，量到的是 0）
    const box = /** @type {HTMLTextAreaElement|null} */ (this.el.querySelector('textarea:not(.asking-reason)'));
    if (box) {
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
      grow(box);
    }
  }

  /** 倒计时那几个字：「4:32 后自动拒绝」（2026-11-12 主人定：所有允许、拒绝的确认都倒计时，到时按拒绝）。 */
  tick() {
    if (!this.timerEl || !this.d) return;
    const left = countdown(this.d.body?.expires_at, Date.now());
    this.timerEl.textContent = left == null ? '' : this.text('auto_deny', { time: left });
  }

  /**
   * 两道题及以上：顶上一行，左边暗色小字写这一道的短名（答过的加 ✓），右边换题的 `‹ 1/2 ›`（「确认」页写 `‹ 确认 ›`），到头的箭头暗下去
   * （蓝图「确认和提问」第 3 条：原来是一排标签药丸，占一整行，2026-10-07 项目主人要的）。
   */
  tabs() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    const n = d.questions.length;
    const review = d.tab === n;
    const q = d.questions[d.tab];
    const label = review ? '' : `${q.header ?? ''}${answerOf(d, d.tab) ? ' ✓' : ''}`;
    const go = (tab) => this.step({ d: { ...d, tab }, done: null, edit: null });
    const arrow = (dir, name) => {
      const to = d.tab + dir;
      const off = to < 0 || to > n;
      // 按下去不抢焦点：点了重画，按钮没了焦点会掉到页面上，接着按的键就丢了；焦点一直留在抽屉上
      return h(`button.asking-pager-arrow${off ? '.is-off' : ''}`, {
        type: 'button', disabled: off ? true : null, 'aria-label': name,
        onmousedown: (/** @type {MouseEvent} */ e) => e.preventDefault(),
        onclick: () => { go(to); this.focus(); },
      }, icon(dir < 0 ? 'chevron-left' : 'chevron-right'));
    };
    return h('div.asking-top', h('span.asking-label', label),
      h('span.asking-pager', arrow(-1, '←'), h('span.asking-page', review ? this.text('review_tab') : `${d.tab + 1}/${n}`), arrow(1, '→')));
  }

  /**
   * 多选题「取消」右边的主按钮：等于按 `Enter` 交这一道（后面还有题写「下一题」，只有这一道写「提交」），一项都没勾灰着；单选的没有。
   * 按下去不抢焦点，键盘照旧在抽屉上。
   */
  nextButton() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    if (!d.questions[d.tab]?.multiple) return null;
    const ready = multiReady(d);
    return h('button.asking-next', {
      type: 'button', disabled: ready ? null : true,
      onmousedown: (/** @type {MouseEvent} */ e) => e.preventDefault(),
      onclick: () => { if (multiReady(d)) this.step(submitMulti(d)); },
    }, this.text(hasReview(d) ? 'next_question' : 'submit'));
  }

  /**
   * 编辑「输入其他答案」、补充时「取消」右边的主按钮：等于在框里按 `Enter`（2026-11-26 主人转来：手机上收起键盘就没有回车可按，
   * 界面上也没处点，只能取消，AI 收不到回答；接了键盘的平板、电脑上用鼠标的也一样，所以都有）。鼠标按下去不抢焦点；手指按的不拦
   * （拦了 iOS 就不出点击）。
   */
  saveButton() {
    const keep = (/** @type {Event} */ e) => e.preventDefault();
    return h('button.asking-next.asking-save', {
      type: 'button', onmousedown: keep,
      onclick: () => {
        const box = /** @type {HTMLTextAreaElement|null} */ (this.el.querySelector('textarea.asking-edit:not(.asking-reason)'));
        if (box) this.save(box.value);
      },
    }, this.text('save'));
  }

  questionPage() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    const t = this.text;
    const q = d.questions[d.tab];
    const head = d.kind === 'approve' ? approvalHead(d.body, this.home(), t) : null;
    const options = q.options.map((o, i) => this.option(i, d.kind === 'approve' ? t(`decision.${o.decision}`) : o.label, o.description));
    if (d.kind === 'ask') options.push(this.otherRow());
    const previews = q.options.some((o) => o.preview)
      ? h('div.asking-previews', q.options.map((o, i) => h(`pre.asking-preview${i === d.cursor[d.tab] ? '.is-shown' : ''}`, o.preview ?? '')))
      : null;
    return [
      // 不再标「高危命令」（核心 SEC-8，2026-12-01 主人：不再弹高危命令确认；核心 HZ-3，2026-12-08 主人：高危命令也不再直接拒，照会话权限走）
      h('div.asking-question', head ? head.title : q.question,
        this.timerEl = d.kind === 'approve' && countdown(d.body?.expires_at, Date.now()) != null ? h('span.asking-timer') : null),
      head?.guard ? h('div.asking-guard', head.guard) : null,
      head?.command != null ? h('div.asking-paths', h('div.asking-path', h('span.asking-command', head.command.split('\n').map((l) => `$ ${l}`).join('\n')))) : null,
      head?.plan ? this.planRows(head.plan) : null,
      h(`div.asking-main${previews ? '.has-preview' : ''}`, h('div.asking-options', options), previews),
      d.kind === 'ask' ? this.notesRow() : null,
    ];
  }

  /**
   * 装、卸软件包的那几行（`package-plan.js`）：包文件夹一行，下面左边名目、右边内容；「无法加载」「注意」一项一行，别的照顿号连成一行。
   * @param {import('./package-plan.js').Plan} plan
   */
  planRows(plan) {
    const t = this.text;
    const skipped = t('plan.labels.skipped');
    const notice = t('plan.labels.notice');
    return h('div.asking-plan',
      plan.path ? h('div.asking-path', h('span', plan.path)) : null,
      plan.rows.map((r) => h('div.asking-plan-row', h('span.asking-plan-label', r.label),
        h('span.asking-plan-items', r.each || r.label === skipped || r.label === notice ? r.items.map((x) => h('div', x)) : r.items.join(t('plan.separator'))))));
  }

  /** 一个选项：编号（能多选的勾上了写 ✓，[`optionMark`]）、标题、说明；确认的「不允许」在编辑时下面接理由的框。 */
  option(i, label, description) {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    const q = d.questions[d.tab];
    const selected = d.cursor[d.tab] === i;
    const picked = q.multiple ? d.checked[d.tab].has(i) : d.choice[d.tab] === i;
    const m = optionMark(!!q.multiple, picked, i);
    const mark = h(`span.asking-num${m.on ? '.is-on' : ''}`, m.text);
    // 「不允许」下面一直有理由框（2026-10-07 项目主人：点框是写字，点选项才交）；写的字移走再回来还在
    const reason = d.kind === 'approve' && q.options[i]?.decision === 'deny' ? this.reasonBox() : null;
    return h(`div.asking-option${selected ? '.is-selected' : ''}${picked ? '.is-picked' : ''}`, this.pointerProps(i),
      mark, h('div.asking-text', h('strong', label), description ? h('span.asking-desc', description) : null, reason));
  }

  /** 最后一项「输入其他答案」：编辑时是一个框，保存了的写成「自定义：打的字」。 */
  otherRow() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    const i = d.questions[d.tab].options.length;
    const selected = onOther(d);
    const saved = d.custom[d.tab];
    const editing = this.editing === 'other' && selected;
    const body = editing
      ? this.draftBox(`other:${d.tab}`, saved)
      : h('strong', saved ? this.text('custom', { text: saved }) : this.text('other'));
    return h(`div.asking-option.is-other${selected ? '.is-selected' : ''}${editing ? '.is-editing' : ''}`, this.pointerProps(i), h('span.asking-num', String(i + 1)), h('div.asking-text', body));
  }

  /** 补充：写了的一行 `补充  打的字`，编辑时是一个框；没写的一个小按钮。 */
  notesRow() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    const t = this.text;
    if (this.editing === 'note') return h('div.asking-notes', h('span.asking-notes-label', t('notes_label')), this.draftBox(`note:${d.tab}`, d.notes[d.tab]));
    if (d.notes[d.tab]) return h('div.asking-notes', h('span.asking-notes-label', t('notes_label')), h('span', d.notes[d.tab]));
    return h('button.asking-notes-add', { type: 'button', onclick: () => this.step({ d, done: null, edit: 'note' }) }, t('notes_add'));
  }

  /** 「确认」页：一道一行 `短名：回答`，没答的红色「未回答」；下面「提交」。 */
  reviewPage() {
    const d = /** @type {import('./model.js').Drawer} */ (this.d);
    return [
      h('div.asking-review', d.questions.map((q, i) => {
        const got = answerOf(d, i);
        return h('div.asking-review-row', h('strong', `${q.header || q.question}：`), got ? h('span', got) : h('span.is-missing', this.text('unanswered')));
      })),
      h('button.asking-submit', { type: 'button', onclick: () => this.step(press(d, 'enter')) }, this.text('submit')),
    ];
  }

  /** 悬停选中、点一下等于 `Enter`（指针真的动了才换，滚动带过来的不算）。 */
  pointerProps(i) {
    return {
      onmousemove: (/** @type {MouseEvent} */ e) => {
        const at = `${e.clientX},${e.clientY}`;
        // 在理由框里写着字时悬停不换行（不然框跟着光标没了）
        if (at === this.pointer || !this.d || this.editing || document.activeElement?.classList.contains('asking-reason')) return;
        this.pointer = at;
        if (this.d.cursor[this.d.tab] !== i) this.step({ d: { ...this.d, cursor: this.d.cursor.map((c, j) => (j === this.d?.tab ? i : c)) }, done: null, edit: null });
      },
      onclick: (/** @type {MouseEvent} */ e) => {
        if (!this.d || /** @type {HTMLElement} */ (e.target).tagName === 'TEXTAREA') return;
        const moved = { ...this.d, cursor: this.d.cursor.map((c, j) => (j === this.d?.tab ? i : c)) };
        const q = moved.questions[moved.tab];
        this.step(press(moved, q.multiple && i < q.options.length ? 'space' : 'enter'));
      },
    };
  }

  /** 「不允许」后面的理由框：打的字记进抽屉（不交）。 */
  reasonBox() {
    const box = this.editBox(this.text('reason_hint'), this.d?.reason ?? '');
    box.classList.add('asking-reason');
    box.addEventListener('input', () => { if (this.d) this.d = withReason(this.d, box.value); });
    // 点进框里（光标不在「不允许」上时）：光标移到「不允许」，接着写，Enter 交的就是它
    box.addEventListener('focus', () => {
      if (!this.d || onDeny(this.d)) return;
      const at = this.d.questions[0].options.findIndex((o) => o.decision === 'deny');
      this.step({ d: { ...this.d, cursor: [at] }, done: null, edit: null });
      this.focusReason();
    });
    return box;
  }

  /** 编辑的框：跟着字长高。 @param {string} hint @param {string} value */
  /** 写「输入其他答案」、补充的框：先放没保存的那份（`drafts`），没有的放保存了的；写的字随写随记。 @param {string} key @param {string} saved */
  draftBox(key, saved) {
    const box = this.editBox(this.text('edit_hint'), this.drafts.get(key) ?? saved);
    box.addEventListener('input', () => this.drafts.set(key, box.value));
    return box;
  }

  editBox(hint, value) {
    const box = /** @type {HTMLTextAreaElement} */ (h('textarea.asking-edit', { rows: 1, placeholder: hint, spellcheck: 'false' }));
    box.value = value;
    box.addEventListener('input', () => grow(box));
    return box;
  }

  /** 最下面一行：照这一页能做什么写；按过一下 `Esc` 换成「再按一次 Esc 取消」。 */
  drawKeys() {
    const d = this.d;
    if (!d || !this.keysEl) return;
    const t = this.text;
    const armed = this.escAt && Date.now() - this.escAt < this.config.esc_window_ms;
    this.keysEl.classList.toggle('is-armed', !!armed);
    if (armed) {
      this.keysEl.textContent = t('cancel_hint');
      clearTimeout(this.escTimer);
      this.escTimer = setTimeout(() => { this.escAt = 0; this.drawKeys(); }, this.config.esc_window_ms);
      return;
    }
    const q = d.questions[d.tab];
    const base = this.editing ? 'keys_edit'
      : d.tab === d.questions.length ? 'keys_review'
        : d.kind === 'approve' ? 'keys_approve'
          : q.multiple ? 'keys_multi' : 'keys';
    this.keysEl.textContent = t(base) + (hasReview(d) && !this.editing ? t('keys_tabs') : '');
  }
}

/**
 * 框跟着字长高：放得下的照本来的高（一行，`rows: 1`），放不下的才照字的高写死。本来的高带小数（13.5 × 1.5 + 上下 6），
 * `scrollHeight` 是取整的：一律写死的话，有没有焦点（焦点进来时量一次、重画时没量）差零点几像素，Firefox 不取整，整张卡片跟着上下挪
 * （2026-10-12 项目主人：切换选项时卡片抖）。
 * @param {HTMLTextAreaElement} box
 */
function grow(box) {
  box.style.height = '';
  if (box.scrollHeight > box.clientHeight) box.style.height = `${box.scrollHeight}px`;
}

/**
 * 光标在框里折好的第一行、最后一行吗（理由框的 ↑↓ 照它，2026-11-27）：拿一个同宽、同样子、看不见的框量光标前面的字排出来多高，
 * 和空着的、整段的比（软换行折出来的行也算，只数换行符的话长的一段折成几行时 ↑ 就直接移走了）。
 * @param {HTMLTextAreaElement} box
 */
function caretEdge(box) {
  const probe = /** @type {HTMLTextAreaElement} */ (box.cloneNode());
  probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;height:0;min-height:0;overflow:hidden;width:${getComputedStyle(box).width}`;
  box.after(probe);
  const tall = (/** @type {string} */ text) => { probe.value = text; return probe.scrollHeight; };
  const at = box.selectionDirection === 'backward' ? box.selectionStart : box.selectionEnd;
  const edge = rowEdge(tall(box.value.slice(0, at)), tall(''), tall(box.value));
  probe.remove();
  return edge;
}

