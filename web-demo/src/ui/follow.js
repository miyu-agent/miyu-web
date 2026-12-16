// @ts-check
//! 对话区滚到哪（蓝图 `web.md`「对话区」的「滚动」，规矩照 `tui.md`「正文」第 1 条、「时间线」第 16 条）。算数的纯函数在
//! `model/anchor.js`，这里接滚动、量高度、改 `scrollTop`。
//!
//! - 跟着最新的时视口只往下走、不往回退：内容变短时停在到过的最深处，底下垫一块空白等她接下来的字填上。一段时间线收起
//!   （她开口、一轮结束）也一样：从下往上收，上面的不动（2026-09-30 项目主人定：原来收起那一刻放开一次，看着是从上往下收）。
//!   收得多、最新的内容要整个退到视口上面去的，视口跟着往上走，最新的底边留在视口从上往下 `follow_keep`（四成）的地方
//!   （2026-10-01 项目主人指出：长的时间线收起到上面去了，视口没跟过去，只剩空白）。
//!   一轮结束了（不会再有字来填）还垫着的，收起的动画走完以后慢慢收掉（`release`），不越过清空那一行（同一天项目主人指出：
//!   一轮结束以后底下留着一大块空档，发一句话才没）。
//!   视口往上走的这一下照收完以后的样子一开始就算好终点，和收起的动画同时开始、同样长、同一条曲线缓过去（`folding`），不一帧一帧
//!   追着内容的底边走（2026-10-24 项目主人：收起后先往上、再把你的那句话拿回来，很好，但不稳、有点抖——追着底边走时前一半不动、
//!   过了四成那一刻突然以收起最快的速度动起来，收的时候新来一行字又顿一下）；收的时候新来的字接在下面，不管它，收完照常跟。
//! - 清空了上下文：「上下文已清空」那一行顶到视口最上面，下面空着接新的（`toTop`，照终端的 `Ctrl+L`）；之后发话、她回答都从它
//!   下面接着排，不跳到底（`base`：新的一屏从这里起），排满一屏以后照常跟着最新的。换了会话才忘掉。
//! - 她的一段正文长过视口：第一行顶到视口最上面就停住，停住以后上面的内容变短（前面那一段收起）它也钉在那里；
//!   她开始下一步回到最底下接着跟；一段只停一次，人滚过的不动。
//! - 点开、收起时间线：被点的那一行留在屏幕原来的地方（已经滚到视口上面的落到视口上沿），内容往下长、往上收，收完照人在不在
//!   底下重新定跟不跟；这一轮没在答的，收完把垫的空白收掉。
//! - 人滚上去就钉住，滚回底再跟着（要真往下滚到底，`followAfter`；在底下时滚轮往下也算，`back`，W-1076）；你发出一句话，清掉垫的空白，回到最底下。往上滚的那一下（滚轮往上、`PageUp`、`↑`、`Home`）
//!   就算离开：滚轮是一小段一小段平滑地滚，头一小段还在「算在底下」的范围里，不这样的话下一段字来了又被拉回底下，一抖一抖的。
//!   只有人动过（按下指针、滚轮、触摸、翻页键）以后一小会儿（`scroll_intent_ms`）里的滚动算人滚的：内容变矮时浏览器自己把视口
//!   往回收，不算，跟着最新的照旧放回去（2026-09-30 项目主人指出：她的思考滚着滚着，清空留的空档没了——那几行变矮时浏览器收了
//!   一下，被当成人往上滚，不再跟）。
//! - 重做（编辑、重来）：记住那一句在屏幕上的位置，撤掉的内容空出来的地方垫着、视口不退，重发的那一句落回同一个位置。

import { res } from '../util/res.js';
import { cubicBezier, parseBezier, reduced } from '../lib/motion.js';
import { offsetIn } from './dom.js';
import { anchorAt, atBottom, followAfter, clampedScroll, heldFloor, pinAt, padFor } from '../model/anchor.js';

export class Follow {
  /**
   * @param {HTMLElement} el 滚的那一层
   * @param {HTMLElement} list 内容
   * @param {HTMLElement} spacer 内容底下垫的空白
   */
  constructor(el, list, spacer) {
    this.el = el;
    this.list = list;
    this.spacer = spacer;
    this.follow = true;
    /**
     * 跟着最新的时一段时间线在收（`folding`）：视口从 `from` 照 `ease` 缓到收完以后该停的地方（第一次量的时候算，照那一刻的视口高
     * 再算一遍）；`gone` 是那几段收掉的高度加起来以前的正文高，`null` 是还没量。
     * @type {{start: number, ms: number, from: number, wraps: HTMLElement[], ease: (k: number) => number, rest: number|null}|null}
     */
    this.fold = null;
    /** 跟着最新的时视口到过的最深处（`scrollTop`）：内容变短也不往回退。 */
    this.floor = 0;
    /** 自己最后一次把视口放到哪：滚动事件落在这里的是自己放的，不是人滚的。 */
    this.placed = /** @type {number|null} */ (null);
    /** 上一次滚动时视口在哪：比它往上的是人在往上滚 */
    this.lastTop = 0;
    /** 点开、收起时钉着的那一行和它离视口顶上多远；动画走完放开。 */
    this.hold = /** @type {{node: Element, top: number}|null} */ (null);
    this.holdTimer = 0;
    /**
     * 最后那段正文：`key` 是它的范围（回合加第几段，落了盘也不变），`streaming` 是还在写。长过视口时照它停住，
     * 停住以后照它钉着。每次画的时候由对话区交进来。
     */
    this.reply = /** @type {{key: string, node: HTMLElement, streaming: boolean}|null} */ (null);
    /** 停住了的那段正文；`auto` 是还没被人滚过（她开始下一步时回到最底下）。 */
    this.pin = /** @type {{key: string, auto: boolean}|null} */ (null);
    /** 停过的正文：一段只停一次。 */
    this.pinned = new Set();
    /** 重做时记下的：那一句离视口顶多远；重发的那一句来了照它放 */
    this.kept = /** @type {{top: number}|null} */ (null);
    /** 新的一屏从哪起（`scrollTop`）：清空以后那一行顶上去的地方；你发话时回到它，不回到 0 */
    this.base = 0;
    /** 上一次对的时候视口多高：输入框那一块变矮（运行状态行收起）视口变高时，内容跟着往下贴住输入框 */
    this.lastView = 0;
    el.addEventListener('scroll', () => this.scrolled(), { passive: true });
    /** 人最后一次动（按下指针、滚轮、触摸、翻页键）是什么时候：这之后一小会儿里的滚动才算人滚的 */
    this.intentAt = 0;
    /** 一轮结束以后收掉垫的空白：排着的那一次 */
    this.releaseTimer = 0;
    const intend = () => { this.intentAt = performance.now(); };
    // 按下指针只认对话区里的（正文、跳转条、输入框那一块）：点左栏、右侧边栏的按钮、拖右栏的宽带出来的版面变化不是人要滚
    // （2026-11-30 检查：点「放大看」、拖窄右栏以后 1 秒里正文那一列换宽，被当成人往上滚，不再跟着最新的）
    document.addEventListener('pointerdown', (e) => {
      if (/** @type {Element|null} */ (e.target)?.closest?.('.stage')) intend();
    }, { capture: true, passive: true });
    el.addEventListener('wheel', intend, { passive: true });
    el.addEventListener('touchmove', intend, { passive: true });
    document.addEventListener('keydown', (e) => { if (['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(e.key)) intend(); }, { capture: true });
    // 往下滚：滚开时垫的收掉了，人停在滚动范围的底上，再往下滚不出滚动事件，照这一下算回到底（W-1076）
    el.addEventListener('wheel', (e) => { if (e.deltaY < 0) this.leave(); else if (e.deltaY > 0) this.back(); }, { passive: true });
    el.addEventListener('keydown', (e) => { if (['PageUp', 'ArrowUp', 'Home'].includes(e.key)) this.leave(); });
    // 从别的标签页切回来：藏着的时候一帧都没走，攒下来的一下放到位，不当着人的面滑过去（2026-10-23 项目主人：切回来看到内容
    // 刚滑下来）；切回来后一小会儿里的都一下到位
    this.shownAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      this.shownAt = performance.now();
      if (this.glideTo != null && this.follow) this.place(this.glideTo, this.el.clientHeight, this.list.offsetHeight);
      this.anchor();
    });
    // 高度一变就对一次：收起、展开是动画，一帧一帧地变
    /** 这一轮答完了（`chat.js` 的 `setRunning`）：视口尺寸变了时把垫的空白收掉 */
    this.idle = true;
    const watch = new ResizeObserver((entries) => {
      this.anchor();
      // 窗口、视口变了尺寸（拉宽以后正文变矮）、这一轮早就答完：垫的空白收掉（2026-11-30 检查：拉宽窗口以后底下留一大块空白）
      if (this.idle && entries.some((e) => e.target === el)) this.release();
    });
    watch.observe(list);
    watch.observe(el);
  }

  /** 滚了：自己放的不算；人滚的照新的地方定跟不跟（往上滚的一律不跟，往下滚回底边才跟），停住的那段交给人。 */
  scrolled() {
    const top = this.el.scrollTop;
    const delta = top - this.lastTop;
    this.lastTop = top;
    if (this.placed != null && Math.abs(top - this.placed) <= 1) return;
    // 没人动过、或者是内容变矮时浏览器自己夹回底上的：不算人滚；跟着最新的照旧放回去
    if (clampedScroll(delta, this.el) || performance.now() - this.intentAt > res.layout.scroll_intent_ms) {
      if (this.follow || this.pin?.auto) this.anchor();
      return;
    }
    this.placed = null;
    this.hold = null;
    this.fold = null;
    this.follow = followAfter(this.follow, delta, atBottom(this.el, res.layout.follow_within));
    if (!this.follow) {
      this.floor = Math.min(this.floor, this.el.scrollTop);
      this.trim();
    }
    if (this.pin) {
      this.pin.auto = false;
      if (this.follow) this.pin = null;
    }
  }

  /**
   * 一轮结束了（不会再有字来填）：收起的动画（`fold_ms`）走完以后，垫的空白在 `release_ms` 里慢慢收掉，上面的内容落下来补满；
   * 清空过的不越过那一行（`base`）。人不在跟着的、钉着一行的不收；收的时候人一动就停。
   */
  release() {
    clearTimeout(this.releaseTimer);
    this.releaseTimer = window.setTimeout(() => {
      if (!this.follow || this.hold || this.pin?.auto) return;
      const target = Math.max(this.base, this.list.offsetHeight - this.el.clientHeight, 0);
      const from = this.floor;
      if (from <= target + 1) return;
      const start = performance.now();
      const ms = res.layout.release_ms;
      const step = (/** @type {number} */ now) => {
        if (this.intentAt > start || !this.follow) return;
        const k = Math.min(1, (now - start) / ms);
        this.floor = from + (target - from) * (1 - (1 - k) ** 3);
        this.anchor();
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, res.timeline.fold_ms);
  }

  /** 人往下滚到了底：接着跟着最新的（没在跟着、还没到底的不管，到底以前的滚动事件照 `scrolled` 算）。 */
  back() {
    if (this.follow || !atBottom(this.el, res.layout.follow_within)) return;
    this.follow = true;
    this.floor = this.el.scrollTop;
    if (this.pin) this.pin = null;
    this.anchor();
  }

  /**
   * 视口上方的一块长了 `by`（`defer.js`：先不排版的块摘掉以后排成了真高度，W-1110；变矮是负的）：看着的地方不动，滚动位置放到
   * `top`，到过的最深处、还在缓着要去的地方跟着挪（不挪的，缓的那一帧照旧的目标往回拉，2026-11-06 量出来一下拉回十几像素）；
   * 清空那一行在它下面的也挪。记成自己放的：这一下的滚动事件不当成人滚的。
   * @param {number} top @param {number} by @param {number} at 那一块原来在内容里多深
   */
  shifted(top, by, at) {
    this.el.scrollTop = top;
    this.floor += by;
    if (this.glideTo != null) this.glideTo += by;
    if (this.base && at < this.base) this.base += by;
    this.fold = null;
    this.placed = this.el.scrollTop;
    this.lastTop = this.placed;
  }

  /** 人往上滚了：不再跟着最新的，钉在这里（停住的正文交给人）。 */
  leave() {
    this.placed = null;
    this.hold = null;
    this.fold = null;
    this.follow = false;
    this.floor = Math.min(this.floor, this.el.scrollTop);
    if (this.pin) this.pin.auto = false;
    this.trim();
  }

  /**
   * 人滚开了：垫的空白只留到视口底下够用的那么多，往下滚到内容的底就到头，滚不进一片空白（2026-10-23 项目主人：能往下滚出
   * 一块空白，字一来又没了）。往上滚的视口不动；人在空白里的照旧垫着到视口底下。
   */
  trim() {
    const pad = padFor(this.el.scrollTop, this.el.clientHeight, this.list.offsetHeight);
    if (pad < this.spacer.offsetHeight) this.spacer.style.height = `${pad}px`;
  }

  /** 照现在的样子放视口：钉着一行的保它不动；停住的正文钉在顶上；跟着最新的往下走，碰到长过视口的正文停住。 */
  anchor() {
    const view = this.el.clientHeight;
    // 对话区没有高度（空会话时输入框居中、对话区收成 0）：不算停在哪，不然到过的最深处被记成整段内容的高度
    if (!view) return;
    const natural = this.list.offsetHeight;
    if (this.hold) {
      const top = this.el.scrollTop + offsetIn(this.hold.node, this.el) - this.hold.top;
      this.place(Math.max(0, top), view, natural);
      return;
    }
    const reply = this.reply;
    const margin = res.layout.pin_margin;
    if (this.pin?.auto) {
      if (reply?.key === this.pin.key) this.place(Math.max(0, offsetIn(reply.node, this.list) - margin), view, natural);
      return;
    }
    if (!this.follow) {
      this.fold = null;
      this.lastView = view;
      return;
    }
    if (this.fold && this.folded(view, natural)) return;
    // 视口变高（输入框那一块变矮：一轮结束运行状态行收起）：最新的内容跟着往下，贴住输入框一起走，不留一截空档等收（2026-10-23
    // 逐帧量出来：原来视口不动、接着往上缓，收完再把空档慢慢收掉，看着先往上再往下，项目主人说像弹簧）
    if (this.lastView && view > this.lastView) this.floor = Math.max(this.base, this.floor - (view - this.lastView));
    this.lastView = view;
    // 不往回退照的是视口真到了哪，不是还在缓的那个目标：缓着的时候内容变矮（上一步的命令收起），停在真到的地方，不接着滑进
    // 垫的空白（同一天量出来：原来照目标算，视口接着往下滑，输入框上面空一截，下一行字来才填上）；浏览器取整夹浅了不到 2px 的
    // 不算（`heldFloor`，W-1300：不然每对一次退一点，垫的空白一点点被吃掉）
    const at = Math.max(this.el.scrollTop, this.placed ?? 0);
    // 收得多、最新的要整个退到视口上面去的：跟着往上走，底边留在视口 `follow_keep` 那么深的地方（不越过清空那一行）
    let { top } = anchorAt(heldFloor(this.floor, at), view, natural, view * res.layout.follow_keep, this.base);
    if (reply?.streaming && !this.pinned.has(reply.key)) {
      const pin = pinAt(top, offsetIn(reply.node, this.list), margin);
      if (pin.pinned) {
        top = pin.top;
        this.pinned.add(reply.key);
        this.pin = { key: reply.key, auto: true };
        this.follow = false;
      }
    }
    this.glide(top, view, natural);
    this.floor = top;
  }

  /**
   * 跟着最新的往下走：缓过去，不一下跳到位（蓝图「滚动」：追着要到的位置走，照时间算，`glide_ms` 走完剩下的六成多）。字一行一行
   * 来得比缓完快，连成一段匀着走，不走一下停一下（2026-10-23 项目主人：一抖一抖的；原来一帧走剩下的一成八，一行一百多毫秒就走完、
   * 停下等下一行）。往回、一下要走过一屏的、减少动画的、刚切回这个标签页的照旧一下到位；人一滚（`intentAt`）就停下来交给人。
   * 走的时候每一帧记下放到了哪（`placed`），浏览器报的滚动不当成人滚的。
   * 内容变矮时浏览器先把视口收回去（内容加垫的不够高，滚不到原来的地方），这一下不算视口在那：垫上以后当场放回自己放的地方，
   * 不从被收到的地方缓回去（2026-10-23 逐帧量出来：一轮结束收起时间线，视口被收到 0 又缓上去，看着先往上再往下）。
   */
  glide(top, view, natural) {
    this.spacer.style.height = `${padFor(top, view, natural)}px`;
    if (this.placed != null && this.el.scrollTop < this.placed - 1 && performance.now() - this.intentAt > res.layout.scroll_intent_ms) {
      this.el.scrollTop = Math.min(this.placed, top);
      this.placed = this.el.scrollTop;
      this.lastTop = this.placed;
    }
    const from = this.el.scrollTop;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hidden = typeof document !== 'undefined' && (document.visibilityState === 'hidden' || performance.now() - this.shownAt < 300);
    if (reduced || hidden || top <= from || top - from > view) {
      this.glideTo = null;
      this.place(top, view, natural);
      return;
    }
    this.glideTo = top;
    if (this.gliding) return;
    this.gliding = true;
    const start = performance.now();
    let last = start;
    // 这一帧走到哪：照上一帧过了多久算（一帧走 `1 - e^(-dt/τ)`），帧率不同走得一样快；滚动层的 `scrollTop` 会被取整，
    // 走的进度记在 `at` 里，不照读回来的数接着算（不然慢的时候一帧走不满一个像素，一直停着）
    let at = from;
    const step = (/** @type {number} */ now) => {
      const to = this.glideTo;
      if (to == null || this.intentAt > start || !this.follow) {
        this.gliding = false;
        return;
      }
      if (Math.abs(this.el.scrollTop - at) > 2) at = this.el.scrollTop;
      const left = to - at;
      if (Math.abs(left) < 0.5) {
        this.gliding = false;
        return;
      }
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      // 快到的时候不一像素一像素地蹭（尾巴拖半秒多，看着在漂）：最慢一毫秒走 0.06 像素
      const move = Math.max(Math.abs(left) * (1 - Math.exp(-dt / res.layout.glide_ms)), 0.06 * dt);
      at += Math.sign(left) * Math.min(Math.abs(left), move);
      this.el.scrollTop = at;
      this.placed = this.el.scrollTop;
      this.lastTop = this.placed;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** 视口放到 `top`，底下不够的垫上。 */
  place(top, view, natural) {
    // 一下定位的（钉住被点的那一行、清空顶到最上面、往回）：还在缓的停掉
    this.glideTo = null;
    this.spacer.style.height = `${padFor(top, view, natural)}px`;
    // 差不到一像素的不写：写一下 `scrollTop`（哪怕原地）会掐掉在走的平滑滚动（跳转条点了刚开始滚，内容一变高就被这里掐了，
    // 2026-11-06 实测，W-1110）
    if (Math.abs(this.el.scrollTop - top) >= 1) this.el.scrollTop = top;
    this.placed = this.el.scrollTop;
    this.lastTop = this.placed;
  }

  /**
   * 一段时间线开着的收起来了（`timeline.js` 发的 `tl-fold`）：跟着最新的、没钉着一行的，视口照收完以后的样子缓过去，和收起的动画
   * 同时开始、同样长（`timeline.json` 的 `fold_ms`）、同一条曲线（那一段的 `--tl-ease`）。收到一半又收一段的，从当时的地方接着算。
   * 减少动画的不缓（收起也是一下子），照常放。
   * @param {HTMLElement} wrap 收起来的那一层（`.tl-wrap`：高度从现在收到 0）
   */
  folding(wrap) {
    if (!this.follow || this.hold || this.pin?.auto || reduced()) return;
    // 同 CSS 的 `--tl-fold`（`timeline.js` 照 `fold_ms` 写，不乘 `--motion-scale`）
    const ms = res.timeline.fold_ms;
    if (!(ms > 0)) return;
    const now = performance.now();
    const from = this.fold ? this.foldTop(this.fold, now, this.el.clientHeight) ?? this.el.scrollTop : this.el.scrollTop;
    const wraps = [...(this.fold?.wraps ?? []).filter((w) => w.isConnected && w !== wrap), wrap];
    const curve = cubicBezier(...parseBezier(getComputedStyle(wrap).getPropertyValue('--tl-ease')));
    this.fold = { start: now, ms, from, wraps, ease: curve, rest: null };
    const step = () => {
      if (!this.fold) return;
      this.anchor();
      if (this.fold) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * 收着的时候放视口（`anchor` 里，跟着最新的时）：照算好的曲线放；收完了（或者不用往上走）交回 `false`，照常算。
   * @param {number} view @param {number} natural
   */
  folded(view, natural) {
    const f = /** @type {NonNullable<typeof this.fold>} */ (this.fold);
    // 第一次量（这一轮画完、收起的动画刚开始）：那几段收完以后正文剩多高
    if (f.rest == null) f.rest = natural - f.wraps.reduce((sum, w) => sum + (w.isConnected ? w.offsetHeight : 0), 0);
    const now = performance.now();
    const top = this.foldTop(f, now, view);
    if (top == null) {
      this.fold = null;
      return false;
    }
    this.place(top, view, natural);
    this.floor = top;
    this.lastView = view;
    if (now - f.start < f.ms) return true;
    // 收完了：放到终点以后照现在的样子再照常对一次（交回 `false`，`anchor` 接着算）。终点照收起刚开始量的正文高算，收的时候
    // 长出来的（右栏打开、正文那一列变窄重排，一轮末尾那一行）比垫出来的多，终点就在最新的内容上面；这以后内容不再变就没人
    // 再对，收垫的空白（`release`）又只往上收，视口一直停在半截、露着「回到底部」（W-1300，2026-12-01 量出来停在离底 240px）
    this.fold = null;
    return false;
  }

  /**
   * 收着的这一刻视口该在哪：从 `from` 照曲线缓到收完以后的停处（照现在的视口高算：一轮结束时输入框那一块也在变矮）；
   * 停处不比 `from` 高（不用往上走）的交回 `null`。
   * @param {NonNullable<typeof this.fold>} f @param {number} now @param {number} view
   */
  foldTop(f, now, view) {
    if (f.rest == null) return null;
    const { top: to } = anchorAt(Math.min(this.floor, f.from), view, f.rest, view * res.layout.follow_keep, this.base);
    if (to >= f.from - 1) return null;
    const k = Math.min(1, Math.max(0, (now - f.start) / f.ms));
    return f.from + (to - f.from) * f.ease(k);
  }

  /**
   * 清空了上下文：那一行顶到视口最上面（留 `pin_margin`），下面空着接新的，往上滚还看得到以前的；接着照常跟着最新的。
   * @param {Element} node 「上下文已清空」那一行
   */
  toTop(node) {
    const top = Math.max(0, offsetIn(node, this.list) - res.layout.pin_margin);
    this.hold = null;
    this.fold = null;
    this.pin = null;
    this.kept = null;
    this.follow = true;
    this.floor = top;
    this.base = top;
    this.place(top, this.el.clientHeight, this.list.offsetHeight);
  }

  /** 她开始下一步了（思考、调工具）：停住着、人没滚过的，回到最底下接着跟。 */
  stepped() {
    if (!this.pin?.auto) return;
    this.pin = null;
    this.follow = true;
    this.anchor();
  }

  /**
   * 人点开、收起了时间线的一段、一步：被点的那一行钉在原地，动画走完照人在不在底下重新定（一段照 `timeline.json` 的
   * `fold_ms`、一步（回报那一行照一步做）照 `step_ms`）。
   * 那一行已经滚到视口上面的（展开了很长的一段，滚到末尾点内容收起），钉在视口上沿：钉在原地的话收完它和后面的都在视口上面，
   * 底下垫着空白，最后一段好几屏长的整屏都是空的（2026-12-16 lite2 报，安卓上同样改）。钉完以后这一轮没在答的，垫的空白收掉：
   * 跟着最新的慢慢收到底（`release`），没跟着的只留到视口底下够用的（`trim`）。
   * @param {Element} node 被点的那一行 @param {number|null} [hold] 换上去的时间线说了钉多久（毫秒，`env.pin`）
   */
  toggled(node, hold = null) {
    const ms = typeof hold === 'number' && hold >= 0 ? hold : node.closest('.tl-step, .note') ? res.timeline.step_ms : res.timeline.fold_ms;
    this.hold = { node, top: Math.max(0, offsetIn(node, this.el)) };
    this.fold = null;
    clearTimeout(this.holdTimer);
    this.holdTimer = window.setTimeout(() => {
      this.hold = null;
      this.follow = atBottom(this.el, res.layout.follow_within);
      if (this.follow) this.floor = this.el.scrollTop;
      if (!this.idle) return;
      if (this.follow) this.release();
      else this.trim();
    }, ms);
  }

  /**
   * 重做开始：记住这一句在屏幕上的位置；撤掉的内容空出来的地方垫着，视口不退（照跟着最新的、到过的最深处不往回退）。
   * @param {Element} node 被重做的那一句
   */
  keep(node) {
    this.kept = { top: offsetIn(node, this.el) };
    this.floor = this.el.scrollTop;
    this.follow = true;
    this.hold = null;
    this.fold = null;
    this.pin = null;
  }

  /** 重做没发成：忘掉记下的位置。 */
  forget() {
    this.kept = null;
  }

  /**
   * 你新说的一句来了：重做记下的，放回原来的位置；别的回到最底下（`toLatest`）。
   * @param {Element} node 新来的那一句
   */
  arrived(node) {
    if (!this.kept) {
      this.toLatest();
      return;
    }
    const want = this.kept.top;
    this.kept = null;
    const top = Math.max(0, this.el.scrollTop + offsetIn(node, this.el) - want);
    this.place(top, this.el.clientHeight, this.list.offsetHeight);
    this.floor = top;
    this.follow = true;
  }

  /**
   * 从最新的露起：清掉垫的空白（你发出一句话、换了会话）。清空过的，新的一屏从那一行起：垫的留着，照它放（`base`）；
   * 换了会话（`fresh`）的连它一起忘掉。
   */
  toLatest(fresh = false) {
    if (fresh) this.base = 0;
    this.kept = null;
    this.follow = true;
    this.floor = this.base;
    this.hold = null;
    this.fold = null;
    this.pin = null;
    if (!this.base) this.spacer.style.height = '0px';
  }
}
