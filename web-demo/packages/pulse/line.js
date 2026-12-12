// @ts-check
//! 运行状态行（蓝图 `web.md`「运行状态行」，照 `tui.md`「运行状态行和排队的消息」第 1–4 条）：输入框左上角浮着的一行，
//! 从 `turn.started` 到 `turn.ended` 一直在；出来、收起照「动效」：高度从 0 长出来、收回去（`unfold`），收的时候字留着。
//! 挑哪个词、点几个是 `model.js` 算的，这里只画；画的是内核公开事件 `status.changed` 那一份（`lineState` 换过）。
//!
//! 一行：词、贴着的点和用时一起被流光扫（CSS 的渐变加 `background-clip: text`，一趟 `layout.json` 的 `shimmer.sweep_seconds`；
//! 换了词换一个节点，亮光从头扫）；点 `.`、`..`、`...` 跟着流光轮，没写满的格子占着地方不画，用时不跟着点跳；用时紧跟在点后面，
//! 换了长短不一的词跟着挪（`tui.md` 第 3 条，2026-12-01 主人：原来照最宽的词留位置，时不时空一大段）；再是重试。
//! 每 `pulse_tick_ms` 看一眼，字变了才动 DOM。

import { h } from '../../src/lib/dom.js';
import { unfold } from '../../src/lib/motion.js';
import { clock } from '../../src/lib/format.js';
import { Pulse, dotCount, retryLine } from './model.js';

/**
 * @typedef {{id: string, start: number, beat: unknown, retry: {attempt: number, limit: number, message: string, failover?: boolean, due?: number}|null, queued: {seq: number, text: string, own?: boolean}[], waiting?: string|null, compacting?: string|null, words: import('./model.js').Words|null, elapsed: (now?: number) => number}} PulseState
 *   在跑的那一轮（会话加回合、开始的时刻）、这一轮出过的事的记号（换词的时机）、在等的重试、排着的话（蓝图「排队的消息」）；`waiting` 是
 *   在等你确认、回答时写的那几个字（「等你回答」：静止的，不扫流光、不轮点、不写用时）；`compacting` 是正在压缩上下文时写的那几个字
 *   （「正在压缩上下文」：不挑思考词，照样扫流光、轮点、写用时）；`words` 是核心给的词（拿不到是 `null`：词那一格空着）；`elapsed`
 *   交扣掉等人的那几段以后跑了多久（毫秒）
 */

export class PulseLine {
  /**
   * @param {{sweep_seconds: number, dim: number, lift: number, dot_mark: string, dot_count: number, tick_ms: number}} config 这个包的设置项
   * @param {(path: string, fields?: any) => string} t 这个包的字
   * @param {((seq: number) => any)|null} [withdraw] 排着的那一行点了：撤回它（核心 `session.withdraw`）；没有的那几行不能点
   */
  constructor(config, t, withdraw = null) {
    this.withdraw = withdraw;
    this.config = config;
    this.t = t;
    this.pulse = new Pulse();
    /** @type {PulseState|null} */
    this.state = null;
    this.timer = 0;
    /** 画着的那个词是什么时候换上的：变了换一个节点，流光从头扫。 */
    this.drawn = /** @type {number|null} */ (null);
    /** 进入压缩状态那一刻（毫秒）：点跟着流光从头轮。 */
    this.compactSince = /** @type {number|null} */ (null);
    /** 画着的压缩状态记号（会话加回合加文案）：换了一轮或换了语言时流光从头扫。 */
    this.compactKey = '';
    this.dots = h('span.pulse-dots');
    this.ghost = h('span.pulse-ghost');
    this.shine = h('span.pulse-shine');
    this.clock = h('span.pulse-clock');
    this.retry = h('span.pulse-retry');
    /** 排着的话：一条一行，列在运行状态行下面 */
    this.queue = h('div.pulse-queue');
    this.drawnQueue = '';
    // `dock-lane`：紧挨着框的那一行，和别的包挂的（循环的下次）共用，自己靠左（`styles/dock.css`）
    this.el = h('div.dock-pulse.dock-lane.unfold', {
      style: `--pulse-sweep: ${config.sweep_seconds}s; --pulse-dim: ${config.dim * 100}%; --pulse-lift: ${config.lift * 100}%`,
    },
    h('div.unfold-inner', h('div.pulse-body',
      h('div.pulse-row',
        this.shine, this.retry),
      this.queue)));
    unfold(this.el, false);
  }

  /** 这一刻的状态；没在回答是 `null`：收起、停表。在回答时每隔一会儿自己重画（点、用时、到点换词）。 */
  set(state) {
    this.state = state;
    if (state && !this.timer) this.timer = setInterval(() => this.draw(), this.config.tick_ms);
    if (!state && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
    this.draw();
  }

  draw() {
    const s = this.state;
    unfold(this.el, !!s);
    if (!s) return;
    const now = Date.now();
    // 扣掉等你的那几段以后跑了多久：用时、换词都照它（2026-11-12 项目主人：抽屉出来时计时要停）
    const ran = s.elapsed(now);
    // 在等你确认、回答：一行静止的字（蓝图「运行状态行」），了结了照常走、流光从头扫
    if (s.waiting != null) {
      if (this.drawn !== -1) {
        this.drawn = -1;
        const wait = h('span.pulse-shine.is-waiting', s.waiting);
        this.shine.replaceWith(wait);
        this.shine = wait;
      }
      setText(this.clock, '');
      setText(this.retry, '');
      this.drawQueue(s.queued);
      return;
    }
    if (this.drawn === -1) this.drawn = null;
    const { dot_mark: mark, dot_count: count, sweep_seconds: sweep } = this.config;
    // 正在压缩：固定写「正在压缩上下文」（不挑思考词，也不把整行和排队消息一起藏掉）
    let shownAt;
    if (s.compacting) {
      const key = `${s.id}:${s.compacting}`;
      if (this.drawn !== -2 || this.compactKey !== key) {
        this.drawn = -2;
        this.compactKey = key;
        this.compactSince = now;
        const shine = h('span.pulse-shine', s.compacting, this.dots, this.ghost, this.clock);
        this.shine.replaceWith(shine);
        this.shine = shine;
      }
      shownAt = this.compactSince ?? now;
    } else {
      this.compactKey = '';
      const word = this.pulse.word({ id: s.id, start: now - ran }, s.beat, now, s.words);
      if (this.pulse.shown !== this.drawn) {
        this.drawn = this.pulse.shown;
        // 新的节点：CSS 的流光动画从头来
        const shine = h('span.pulse-shine', word, this.dots, this.ghost, this.clock);
        this.shine.replaceWith(shine);
        this.shine = shine;
      }
      shownAt = this.pulse.shown ?? now;
    }
    const n = dotCount((now - shownAt) / 1000, sweep, count);
    setText(this.dots, mark.repeat(n));
    setText(this.ghost, mark.repeat(count - n));
    setText(this.clock, clock(ran / 1000));
    // 重试：还在等的倒数（一秒走一格），换了端点当场再来的（`failover`，核心施工 8-9）写「换端点重试」；只有一行，放不下的截掉
    const retry = retryLine(s.retry, now);
    setText(this.retry, retry ? this.t(retry.key, retry.fields) : '');
    this.drawQueue(s.queued);
  }

  /** 排着的话：`↳ ` 加这句话，换行压成空格，放不下截掉加 `…`。 @param {PulseState['queued']} list */
  drawQueue(list) {
    const queued = JSON.stringify(list);
    if (queued !== this.drawnQueue) {
      this.drawnQueue = queued;
      // 能撤回的：一行一个按钮，悬停铺一层淡底、行末露「撤回」（蓝图「排队的消息」第 4a 条，同终端）；别处来的只画字（WD-2）
      this.queue.replaceChildren(...list.map((q) => {
        const parts = [h('span.pulse-arrow', '↳ '), h('span.pulse-queued-text', q.text.replace(/\s+/g, ' ').trim())];
        if (!this.withdraw || q.own === false) return h('div.pulse-queued', ...parts);
        return h('button.pulse-queued.is-withdrawable', { type: 'button', title: this.t('withdraw_tip'), onclick: () => this.withdraw?.(q.seq) },
          ...parts, h('span.pulse-withdraw', this.t('withdraw')));
      }));
    }
  }
}

/** 字变了才写，免得每一下都动 DOM。 */
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
