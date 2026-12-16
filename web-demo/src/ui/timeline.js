// @ts-check
//! 时间线的一段（蓝图 `web.md`「时间线」，照旧版网页 `app.js:804-1064`、`styles.css:10650-11353`），和她出第一个字之前的
//! 三个球（「她出第一个字之前」，照旧版 `app.js:7813-7896`）。
//!
//! - 进行中的一段展开，没有收起那一行；她开口、这一轮结束就收起，收起那一行照 TUI（`model/words.js` 的 `summary`）。
//! - 一段是一个一直在的节点，里面的步照编号对上（`steps.js`）：流式的字来了只改字，新来的一步淡入一次。
//! - 同一时刻只转一处（`model/timeline.js` 的 `active`）；在走的用时由 [`Ticker`] 走表，不重画。

import { h, icon } from './dom.js';
import { res, t } from '../util/res.js';
import { active, segmentExpanded, headStep } from '../model/timeline.js';
import { seconds, jobDuration } from '../model/format.js';
import { StepView, guard } from './steps.js';
import { quiet, keepsHead } from '../model/words.js';

export class SegmentView {
  /**
   * @param {import('./rich.js').Where} where 看着的会话在哪（家目录、会话编号）
   * @param {boolean} fresh 新来的：里面的步淡入（读回来的历史不淡入）
   */
  constructor(where, fresh) {
    this.where = where;
    this.fresh = fresh;
    /** 人点过：开还是关；没点过的是 `null`，照「进行中展开、做完收起」。 */
    this.open = /** @type {boolean|null} */ (null);
    /** 段里人点开、收起过哪一步：做完也不再自动收起（[`segmentExpanded`]） */
    this.touched = false;
    /** @type {Map<string, StepView>} */
    this.views = new Map();
    this.segment = /** @type {import('../model/timeline.js').Segment|null} */ (null);
    this.summary = h('button.tl-summary', { type: 'button', onclick: guard(() => this.toggle()) });
    /** 收起那一行的字；后面的箭头悬停才露（照 Claude 网页端） */
    this.summaryText = h('span.tl-summary-text');
    this.drawnSummary = '';
    this.steps = h('div.tl-steps');
    // 一行的写法（`timeline.json` 的 `line`，照 LiteMiyu 安卓 12-05）：收着、进行中的一段只画正在做的那一步那一行，下面不带预览；
    // 换了一步原地换成新的那一行（不淡入）。点它开、关整段
    this.line = h('div.tl-line', { hidden: true });
    /** @type {StepView|null} */
    this.headView = null;
    this.headKey = '';
    /** 这一步换上来的时刻（`performance.now()`）：至少露 `line_hold_ms` 才换 */
    this.headAt = 0;
    this.holdTimer = 0;
    this.featherFrame = 0;
    /** 限制显示区域：上一次量出来旧步从上面裁掉了没有（`feather`）；裁掉了的进行中也画收起那一行，下面一道浅线 */
    this.clipped = false;
    /** 限制显示区域：人点了进行中的收起那一行，这一段放开、照每步都显示画（再点收回去）；做完照常 */
    this.free = false;
    // 在想时滚几行、命令写几行：CSS 照它定高（`timeline.json`）
    const tl = res.timeline;
    this.el = h(`div.tl-segment${fresh ? '' : '.is-static'}`,
      // 一行里几段之间的分隔（`·`，蓝图「时间线」的「工具一行」）：CSS 照它画
      { style: `--tl-rows: ${tl.thinking_rows}; --tl-cmd-rows: ${tl.command_rows}; --tl-min-rows: ${tl.limit_min_rows ?? 7}; --tl-fold: ${tl.fold_ms}ms; --tl-step: ${tl.step_ms}ms; --tl-sep: ${JSON.stringify(t('timeline.peek_sep'))}` },
      this.summary, this.line, h('div.tl-wrap', h('div.tl-clip', this.steps)));
    this.summary.append(this.summaryText, h('span.tl-chevron', icon('chevron-right')));
    // 段里的一步点开、收起（`steps.js` 发 `tl-toggle`；收起那一行自己的不算）：记下来，这一段做完也不收
    this.steps.addEventListener('tl-toggle', () => { this.touched = true; });
  }

  /** 现在展开着没有。 */
  expanded() {
    return segmentExpanded({ open: this.open, touched: this.touched, finished: !!this.segment?.finished, fold: !!res.timeline.fold, line: !!res.timeline.line });
  }

  /**
   * 点收起那一行：展开、收起。先告诉对话区钉住这一行（内容往下长，`follow.js`）。只有一步的一段，展开时不画那一步的
   * 那一行，直接铺开它的内容（`tui.md`「时间线」第 15 条，见 `bare`）。
   */
  toggle() {
    // 钉住这一段（顶上不动、下面长出来收回去）：一行的写法里收起那一行进行中是藏着的，钉它量出来是 0，整页跳到顶（2026-12-15 主人报）
    this.el.dispatchEvent(new CustomEvent('tl-toggle', { bubbles: true }));
    // 限制显示区域里进行中的：放开、收回限高（2026-12-15 主人），不收起整段
    if (res.timeline.limit && this.segment && !this.segment.finished) {
      this.free = !this.free;
      this.update(this.segment);
      return;
    }
    this.open = !this.expanded();
    if (this.segment) this.update(this.segment);
  }

  /**
   * 只有一步、人点过收起那一行的一段：那一步不画那一行，直接铺开内容。人点过以后一直这样（收起时藏在收起的动画里，
   * 不来回换样子）；没点过的（做完自动收起的那一下）照常，免得收起的动画里样子一变。
   */
  bare() {
    const s = this.segment;
    // 点不开的那一步（忘掉、删知识库文档）没有内容可铺，照常画那一行
    return !!s && s.finished && s.steps.length === 1 && this.open != null && !quiet(s.steps[0]);
  }

  /** @param {import('../model/timeline.js').Segment} segment */
  update(segment) {
    this.segment = segment;
    const expanded = this.expanded();
    // 做完了、和上一次画的一样（步数、每一步的状态、开没开）：什么都不用动（蓝图「性能」：原来对话区每画一次，每一段连同
    // 里面的每一步都重算一遍，长会话里她每来一段字都要几百毫秒）
    // 做完的段里的步不会再变：比步数和最后一步就够
    const last = segment.steps.at(-1);
    const sig = segment.finished
      ? `${expanded}|${this.open}|${segment.steps.length}|${last?.key}:${last?.state}:${last?.status ?? ''}:${last?.output?.length ?? 0}`
      : null;
    if (sig && sig === this.drawnSig) return;
    this.drawnSig = sig;
    this.el.classList.toggle('is-live', !segment.finished);
    // 开着的收起来（她开口、一轮结束、人点了收起）：告诉对话区，跟着最新的时视口照收完以后的样子缓过去（`follow.js` 的 `folding`）；
    // 读回来的历史（`.is-static`）不放动画，不发
    const folding = !expanded && this.el.classList.contains('is-open') && !this.el.classList.contains('is-static');
    this.el.classList.toggle('is-open', expanded);
    if (folding) this.el.dispatchEvent(new CustomEvent('tl-fold', { bubbles: true, detail: { wrap: this.el.querySelector(':scope > .tl-wrap') } }));
    const lineMode = !!res.timeline.line;
    // 限制显示区域：进行中的一段限高、里面的步点不开（`timeline.css` 的 `.is-limited`）；人点开放开了的这一段照每步都显示
    const limitOn = !!res.timeline.limit && !this.free;
    const limited = limitOn && !segment.finished;
    this.el.classList.toggle('is-limited', limitOn);
    // 一行的写法：那一行换成摘要时也不淡入，字直接换（`timeline.css` 的 `.is-line`）
    this.el.classList.toggle('is-line', lineMode);
    // 一行的写法：收着、进行中的那一行（正在做的那一步）
    const holding = this.drawLine(segment, lineMode && !segment.finished && !expanded);
    // 收起那一行：做完了才有；一行的写法里进行中点开了的也有（打头那一行，点了收起），没有核心给的字时写正在做的那一步
    // 限制显示区域里进行中、旧步裁掉了的（或人放开了的）也有：点它放开、收回
    const header = !holding && (segment.finished || (lineMode && expanded) || (!!res.timeline.limit && (limited ? this.clipped : this.free)));
    this.summary.hidden = !header;
    if (header) {
      // 字变了才换：换一次淡入一次
      // 收起那一行核心算好了（核心 9-8）
      const s = segment.summary?.spans?.length || segment.finished ? (segment.summary ?? { failed: false, spans: [] })
        : { failed: false, spans: [{ text: t('timeline.live_steps', { count: String(segment.steps.length) }), tone: 'base' }] };
      const sig = JSON.stringify(s);
      if (sig !== this.drawnSummary) {
        this.drawnSummary = sig;
        this.summary.classList.toggle('is-failed', s.failed);
        this.summaryText.replaceChildren(...s.spans.map((span) => (span.tone === 'base' ? span.text : h(`span.tl-${span.tone}`, span.text))));
      }
    }
    // 收着、没打开过的：里面的步不建，点开时才建（节点少了，排版也快；收起来的留着，收的动画里还看得到）
    if (!expanded && !this.views.size) return;
    const spinning = active(segment);
    const bare = this.bare();
    const keep = new Set();
    let prev = null;
    segment.steps.forEach((step, j) => {
      let view = this.views.get(step.key);
      if (!view) {
        view = new StepView(step, this.where, this.fresh, () => this.toggle());
        this.views.set(step.key, view);
      }
      // 只有一步的一段点开：工具照常画标题行、这一步先开着（10-18），只有思考的直接铺开
      view.noPreview = lineMode;
      view.locked = limited;
      view.bare = bare && !keepsHead(step);
      view.lead = bare && keepsHead(step);
      view.update(step, spinning === j, !segment.finished);
      keep.add(step.key);
      const want = prev ? prev.nextSibling : this.steps.firstChild;
      if (want !== view.el) this.steps.insertBefore(view.el, want);
      prev = view.el;
    });
    for (const [key, view] of this.views) {
      if (keep.has(key)) continue;
      view.el.remove();
      this.views.delete(key);
    }
    this.feather(limited);
  }

  /**
   * 限制显示区域里旧的步从上面裁掉了的，上沿羽化（2026-12-15 主人）：没裁到的不羽化，不然第一行白白淡掉。量高要排版，一帧最多量一次。
   * @param {boolean} limited
   */
  feather(limited) {
    if (!limited) {
      this.steps.classList.remove('is-clipped');
      return;
    }
    if (this.featherFrame) return;
    this.featherFrame = requestAnimationFrame(() => {
      this.featherFrame = 0;
      // 贴着底排的，从上面溢出去的不算进 scrollHeight：看第一步的上沿是不是在框上沿之上
      const first = this.steps.firstElementChild;
      const over = !!first && first.getBoundingClientRect().top < this.steps.getBoundingClientRect().top - 1;
      this.steps.classList.toggle('is-clipped', over);
      // 裁到没裁到换了：收起那一行跟着露、藏
      if (over !== this.clipped) {
        this.clipped = over;
        if (this.segment && !this.segment.finished) this.update(this.segment);
      }
    });
  }
}

/**
 * 一行的写法里收着、进行中的那一行：画正在做的那一步（`headStep`）的那一行，换了一步换一个节点（不淡入，原地换）；不用画的藏起来。
 * @this {SegmentView} @param {import('../model/timeline.js').Segment} segment @param {boolean} show
 */
SegmentView.prototype.drawLine = function drawLine(segment, show) {
  // 每一步至少露 `line_hold_ms`（2026-12-15 主人：工具调用快的时候一秒换好几次，很闪）：没到时候来了新的步先不换，到点换成那时最新的；
  // 一段在这期间做完了也先留着这一行，到点再换成摘要。读回来的历史不等
  const hold = res.timeline.line_hold_ms ?? 800;
  const shown = !this.line.hidden && !!this.headView;
  const left = shown && this.fresh ? hold - (performance.now() - this.headAt) : 0;
  if (!show && shown && segment.finished) {
    if (left > 0) {
      this.keepHead(segment);
      this.later(left);
      return true;
    }
    if (this.fresh && this.headView) {
      // 一段做完：那一行原地换成摘要，摘要从暗一点亮起来（不叠两层、不空一帧，`timeline.css` 的 `.tl-enter`）
      this.summary.classList.remove('tl-enter');
      void this.summary.offsetWidth;
      this.summary.classList.add('tl-enter');
    }
  }
  if (this.line.hidden === show) this.line.hidden = !show;
  if (!show) return false;
  const at = headStep(segment);
  if (at == null) return false;
  const step = segment.steps[at];
  if (this.headView && this.headKey !== step.key && left > 0) {
    this.keepHead(segment);
    this.later(left);
    return false;
  }
  if (!this.headView || this.headKey !== step.key) {
    this.headKey = step.key;
    this.headAt = performance.now();
    // 换了一步：原地换成新的那一行，新的从暗一点亮起来（2026-12-15 主人：从透明淡入时旧的先没了、像闪；两层叠着淡出淡入，字对不齐、
    // 糊；直接换又太生硬）。读回来的历史、第一次画的直接换
    const swapping = !!this.headView && this.fresh;
    this.headView = new StepView(step, this.where, false, () => this.toggle());
    this.headView.headline = true;
    this.headView.noPreview = true;
    if (swapping) this.headView.el.classList.add('tl-enter');
    this.line.replaceChildren(this.headView.el);
  }
  this.headView.update(step, active(segment) === at, true);
  return false;
};

/** 还在露着的那一步照它最新的样子改字（用时、结果），先不换成别的。 @this {SegmentView} @param {import('../model/timeline.js').Segment} segment */
SegmentView.prototype.keepHead = function keepHead(segment) {
  const at = segment.steps.findIndex((s) => s.key === this.headKey);
  if (at >= 0 && this.headView) this.headView.update(segment.steps[at], !segment.finished && active(segment) === at, !segment.finished);
};

/** 到点再画一次（露够了换成最新的那一步、换成摘要）。 @this {SegmentView} @param {number} ms */
SegmentView.prototype.later = function later(ms) {
  if (this.holdTimer) return;
  this.holdTimer = setTimeout(() => {
    this.holdTimer = 0;
    // 做完的一段照签名不重画（`update` 开头）：这一下要真的画
    this.drawnSig = null;
    if (this.segment) this.update(this.segment);
  }, Math.max(0, ms) + 16);
};

/** 三个球：金、缎带、蓝摆成三角，转、聚、展开，6 秒一圈（旧版 `styles.css:4831-4875` 原样）。 */
export function waitingNode() {
  return h('span.miyu-run.typing-run', { 'aria-hidden': 'true' }, h('span.mr-spin', h('i.mr1'), h('i.mr2'), h('i.mr3')));
}

/** 走表的写法：`secs` 整秒 `12s`（在想），`tenths` 一位小数 `1.2 s`（准备），`job` 读秒 `3m 05s`（在跑的命令）。 */
const FORMATS = {
  secs: (ms) => `${Math.floor(ms / 1000)}s`,
  tenths: (ms) => seconds(ms).replace(/s$/, ' s'),
  job: (ms) => jobDuration(ms / 1000),
};

/** 在走的用时：页面上有在走的才走，多久一格照 `timeline.json` 的 `tick_ms`。 */
export class Ticker {
  /** @param {HTMLElement} root 在它里面找 */
  constructor(root) {
    this.root = root;
    this.timer = 0;
  }

  /** 画完一次调一次：有在走的就走表，没有就停。 */
  update() {
    const busy = this.root.querySelector('.tl-timer');
    if (busy && !this.timer) this.timer = window.setInterval(() => this.tick(), res.timeline.tick_ms);
    if (!busy && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
    this.tick();
  }

  tick() {
    const now = Date.now();
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (this.root.querySelectorAll('.tl-timer'))) {
      const write = FORMATS[el.dataset.format ?? 'secs'];
      // 前面的「·」由样式加（`timeline.css` 的 `.tl-head > * + *::before`），这里不再拼一个（2026-12-01 主人截图：准备中写成「· • 1.5 s」）
      el.textContent = write(Math.max(0, now - Number(el.dataset.since)));
    }
  }
}
