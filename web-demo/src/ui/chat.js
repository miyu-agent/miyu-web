// @ts-check
//! 对话区（蓝图 `web.md`「对话区」，照旧版 `styles.css:1402-2442`）：你的话是靠右的气泡；她的话一轮一块，
//! 头上头像和名字，下面的回答、时间线、收尾那一行缩进在名字底下。一轮开始就有她的头，还没出字时下面是三个球。
//!
//! 每一块、每一条按编号记着画好的节点：内容没变的不重画（流式的字一段段接上来时，只有在收的那一条重画，
//! 选中的字、滚到哪都不丢）。滚到哪由 `follow.js` 管：跟着最新的、不往回退、长回答停住、点开时钉住被点的那一行。

import { h } from './dom.js';
import { reduced } from '../lib/motion.js';
import { res, t } from '../util/res.js';
import { Ticker, waitingNode } from './timeline.js';
import { segmentView, drawMarkdown } from './render.js';
import { richHooks } from './rich.js';
import { Follow } from './follow.js';
import { Deferred } from './defer.js';
import { userNode, endNode } from './said.js';
import { noteNode } from './notes.js';
import { overheardNode } from './overheard.js';
import { CompactingRow } from './compacting.js';
import { group } from '../model/group.js';
import { imageCard, stickerCard } from './media.js';
import { shownNode } from './shown.js';
import { voiceBar } from './voice.js';
import { blobUrl } from '../core/host.js';

export class Chat {
  /**
   * @param {string|null} home 家目录：时间线的标题里写成 `~`
   * @param {{say: (text: string, good?: boolean) => void}} notice 提示（回答里复制了代码、路径）
   * @param {import('./said.js').Actions} on 你的话、她一轮末尾的按钮做什么（`said.js`）
   * @param {import('./rich.js').Ext} ext 软件包接进来的：挂载位、现在的灯箱（回答里的代码块、图片照它）
   */
  constructor(home, notice, on, ext) {
    this.on = on;
    this.ext = ext;
    /** 上一次画的条目：挂的东西变了照它重画 */
    this.last = /** @type {any[]|null} */ (null);
    this.home = home;
    this.say = (/** @type {string} */ text, /** @type {boolean|undefined} */ good) => notice.say(text, good);
    /** 看着的这个会话在哪（`ui/rich.js`）：取本机文件的地址要；换了会话由 `setWhere` 换。 */
    this.where = /** @type {import('./rich.js').Where} */ ({ session: null, home, cwd: null, platform: ext?.platform ?? null, lightbox: () => ext?.lightbox?.(), detail: () => Promise.resolve(null), nested: () => Promise.resolve(null), nestedJob: () => Promise.resolve(null), summary: () => Promise.resolve(null) });
    /** 画回答时带着的（`markdown/render.js`）：提示；扩展点（图、卡片）照一条回答的范围取。 */
    this.markdown = { say: this.say, hooks: richHooks(this.where, this.say, ext) };
    this.list = h('div.timeline');
    /** 她那一轮头上画的（会话用的人格的名字、头像，`setLook`）；`null` 是无人格的会话：不画头像和名字，内容不缩进 */
    this.look = /** @type {Look|null} */ (res.persona);
    /** 一个人格画成什么样（`setLookFor`，软件包 `setup` 交来）：她那一块带了 `persona` 的照它画；没交的照会话现在的 @type {((id: string) => Look|null|undefined)|null} */
    this.lookFor = null;
    /** 只读存档（核心 SE-1 下，W-1094）：最新那一轮也不出编辑、重做（`setReadonly`，下一次画照它） */
    this.readonly = false;
    /** 正文末尾、最后一轮下面（挂载位 `chat.tail`：确认和提问了结以后留的）：一直是正文那一列的最后一个，画的时候不动它 */
    this.tail = h('div.chat-tail');
    /** 压缩的进度那一行（`compacting.js`）：正文末尾、`chat.tail` 前面，一直是同一个节点 */
    this.compacting = new CompactingRow();
    /** 钉在某一块后面的节点（确认和提问了结以后留的，`anchor`）：块的编号 → 节点，照钉的先后；`''` 是还没有块时钉在最前面 */
    this.anchored = /** @type {Map<string, HTMLElement[]>} */ (new Map());
    this.list.append(this.compacting.el, this.tail);
    /** 内容变短时垫在底下的空白（见开头）。 */
    this.spacer = h('div.chat-spacer');
    // 底边的淡出（sticky 的一条，不用 mask：滚动时不用重画整片正文）
    /** 正文最上面一行（按页读，核心 9-6 下）：读更早的那一页时写「正在读更早的…」，往前翻到头了写「已经是开头」 */
    this.olderEl = h('div.chat-older', { hidden: true });
    // 顶上的淡出：左上角浮着那一条（挂载位 `stage.info`）露着时才有，正文滚到它下面淡掉、不透出字（2026-10-10 项目主人）
    this.el = h('div.chat-scroll', h('div.chat-fade-top', { 'aria-hidden': 'true' }), this.olderEl, this.list, this.spacer, h('div.chat-fade', { 'aria-hidden': 'true' }));
    this.scroll = new Follow(this.el, this.list, this.spacer);
    /** 换会话头一次画出来的块先不排版视口外的，空闲时再一批批排（W-1110）；视口上方长出来的那一截交给 `follow.js` 补，人一动当场排完 */
    this.deferred = new Deferred(this.el, (top, by, at) => this.scroll.shifted(top, by, at), () => this.scroll.anchor());
    /** 看着你说的话的（软件包 rail 这类，经服务 `chat`）：每画一次交一份；新来的先拿到现在的 */
    this.promptWatchers = new Set();
    /** @type {Array<{key: string, text: string, node: HTMLElement}>} */
    this.prompts = [];
    // 人点开、收起时间线（`timeline.js`、`steps.js` 发的）：被点的那一行钉在原地
    // 换上去的时间线经 `env.pin` 发同一个事件，带上钉多久（`detail.ms`，蓝图「换画法」第 2 条）
    this.list.addEventListener('tl-toggle', (e) => this.scroll.toggled(/** @type {Element} */ (e.target), /** @type {CustomEvent} */ (e).detail?.ms));
    // 一段时间线开着的收起来了：跟着最新的时视口照收完以后的样子、同一条曲线缓过去
    this.list.addEventListener('tl-fold', (e) => { const wrap = /** @type {CustomEvent} */ (e).detail?.wrap; if (wrap) this.scroll.folding(wrap); });
    // 换会话淡入走完：拿掉那个类（不然下一次挪进旧的那一层时还带着）
    this.list.addEventListener('animationend', (e) => { if (e.target === this.list) this.list.classList.remove('is-switching-in'); });
    /** 换会话时旧的那一屏（`reset` 的 `animate`）：同一时间只有一层 @type {HTMLElement|null} */
    this.ghost = null;
    this.ticker = new Ticker(this.list);
    /** 换了会话以后画过一次了：之后新来的时间线的步淡入，第一次画的（读回来的历史）不淡入。 */
    this.settled = false;
    /** 换了会话、还没画出块来：头一次画出来的视口外的先不排版（W-1110） */
    this.switched = false;
    /** 点开了的群里旁听的那几行（`overheard.js`，W-1221）：编号照那一串的第一条，又来了一条重画时照旧开着；换会话清掉 */
    this.unfolded = /** @type {Set<string>} */ (new Set());
    /** @type {Map<string, {node: HTMLElement, content: HTMLElement|null, sig: string, items: Map<string, {node: HTMLElement, sig: string, view?: ReturnType<typeof segmentView>}>}>} */
    this.blocks = new Map();
    /**
     * 时间线的每一段照核心给的编号记在这里，不记在她那一块里：她那一块重画（她开口时这一轮的人格到了、头像换了，签名变了）时
     * 拿回同一个节点，人点开的一段、段里点开的一步都照旧开着（2026-12-11 主人：后面的时间线收起时，把我正看着的那一段也收了）。
     * 换会话、整个重画（`reset`）清掉。
     * @type {Map<string, ReturnType<typeof segmentView>>}
     */
    this.segments = new Map();
  }

  /** 最上面那一行：`loading` 正在读更早的，`start` 往前翻到头了，`null` 不写。 @param {'loading'|'start'|null} state */
  setOlder(state) {
    this.olderEl.hidden = !state;
    this.olderEl.textContent = state ? t(`older.${state}`) : '';
  }

  /**
   * 看着的会话在哪：会话编号、工作目录变了，回答里的本机地址跟着换（重画的时候才用上新的）。
   * @param {string|null} session
   * @param {string|null} cwd
   */
  setWhere(session, cwd, def = null) {
    if (this.where.session === session && this.where.cwd === cwd && this.where.def === def) return;
    this.where = { session, home: this.home, cwd, def, platform: this.ext?.platform ?? null, lightbox: () => this.ext?.lightbox?.(), detail: (call) => (session ? this.ext?.detail?.(session, call) ?? Promise.resolve(null) : Promise.resolve(null)), nested: (call, after) => (session ? this.ext?.nested?.(session, { call }, after) ?? Promise.resolve(null) : Promise.resolve(null)), nestedJob: (job, after) => (session ? this.ext?.nested?.(session, { job }, after) ?? Promise.resolve(null) : Promise.resolve(null)), summary: (upto) => (session ? this.ext?.summary?.(session, upto) ?? Promise.resolve(null) : Promise.resolve(null)), open: (id) => this.ext?.open?.(id) };
    this.markdown = { say: this.say, hooks: richHooks(this.where, this.say, this.ext) };
  }

  /** 压缩的进度：照这个会话在压的样子画（蓝图「压缩的进度」）。 @param {any} state @param {string|null} session */
  setCompacting(state, session) {
    this.compacting.update(state, session);
  }

  /** 离底部多远（CSS 像素）：跳到底部的按钮照它露不露。 */
  distanceToBottom() {
    return this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight - this.spacer.offsetHeight;
  }

  /** 正文末尾（`chat.tail`）来了新的：回到跟着最新的，露出它（确认和提问刚了结，蓝图「确认和提问」第 6 条）。 */
  reveal() {
    this.scroll.toLatest();
    this.scroll.anchor();
  }

  /**
   * 钉一个节点在这时正文里最后一块的后面（确认和提问了结以后留的，蓝图「确认和提问」第 6 条）：之后的块接在它下面，不再一直在最下面。
   * 交回钉在哪（换了会话回来时照它 `place`）。
   * @param {HTMLElement} node
   */
  anchor(node) {
    const blocks = [...this.list.children].filter((el) => el instanceof HTMLElement && el.dataset.block);
    const key = /** @type {HTMLElement|undefined} */ (blocks.at(-1))?.dataset.block ?? '';
    this.place(key, node);
    return key;
  }

  /** 照 `anchor` 交回的位置钉：那一块画出来了就当场挪过去，没画的等画的时候。 @param {string} key @param {HTMLElement} node */
  place(key, node) {
    const list = this.anchored.get(key) ?? [];
    if (!list.includes(node)) list.push(node);
    this.anchored.set(key, list);
    const rec = key ? this.blocks.get(key) : null;
    if (key && !rec) return;
    this.placeAnchored(key, rec ? rec.node : null);
  }

  /** 钉在这一块后面的，接在 `after` 后面（`null` 是最前面），交回最后一个。 */
  placeAnchored(key, after) {
    let prev = after;
    for (const node of this.anchored.get(key) ?? []) {
      const want = prev ? prev.nextSibling : this.list.firstChild;
      if (want !== node) this.list.insertBefore(node, want);
      prev = node;
    }
    return prev;
  }

  /** 换了会话：从头排，跟着最新的；点过的展开收起跟着节点一起扔掉（编号照回合，别的会话也有）。 */
  /**
   * 换她那一轮头上画的（软件包 `setup` 照会话的人格交来，经 `App.syncLook`）：`null` 是无人格的会话（2026-10-10 项目主人：无人格的会话
   * 不应该显示头像和 AI 名称）。头上的块下一次画时照新的重画（块的签名带着它）。
   * @param {Look|null} look
   */
  setLook(look) {
    this.look = look;
    // 无人格、人格没有头像：不缩进（压缩的进度、正文末尾那一格照它；她那一轮、提示行照各自的）
    this.list.classList.toggle('is-bare', !look?.avatar);
  }

  /** @param {(id: string) => Look|null|undefined} fn */
  setLookFor(fn) {
    this.lookFor = fn;
  }

  /**
   * 她这一块头上画谁（核心 70d6ff7d：回复条目带着这一轮的人格）：没带的、还不知道人格列表的照会话现在的；无人格的轮是 `null`；
   * 人格删掉了的只写编号。
   * @param {import('../model/group.js').Block} block @returns {Look|null}
   */
  lookOf(block) {
    if (block.persona === undefined || !this.lookFor) return this.look;
    if (block.persona === null) return null;
    if (block.persona === this.look?.persona) return this.look;
    const got = this.lookFor(block.persona);
    return got === undefined ? this.look : got ?? { persona: block.persona, name: block.persona };
  }

  /**
   * 换了会话：清空重画。`animate` 的（换到别的会话，蓝图「动效」换会话那一行）：旧的那一屏挪进一层原地淡出（不占地方、不能点），
   * 新画的正文等它退完再淡入、从下面 6px 升上来；正在淡入又换的，当时的样子接着淡出，只留一层。
   * @param {{animate?: boolean}} [opts]
   */
  reset({ animate = false } = {}) {
    const old = [...this.list.children].filter((n) => n !== this.compacting.el && n !== this.tail);
    this.ghost?.remove();
    this.ghost = null;
    this.deferred.clear();
    if (animate && old.length && !reduced() && this.el.isConnected) this.ghost = this.fadeOut(old);
    this.dropBlocks();
    this.anchored.clear();
    this.unfolded.clear();
    this.list.replaceChildren(this.compacting.el, this.tail);
    this.scroll.toLatest(true);
    this.settled = false;
    this.switched = true;
    this.list.classList.remove('is-switching-in');
    if (this.ghost) {
      void this.list.offsetWidth;
      this.list.classList.add('is-switching-in');
    }
  }

  /**
   * 旧的那一屏：同样的一层（`.chat-scroll` 的样子、正文那一列的类）盖在对话区原处，节点挪过去（不复制），淡完拿掉。
   * @param {Element[]} nodes
   */
  fadeOut(nodes) {
    const list = h('div', { class: this.list.className });
    list.classList.remove('is-switching-in');
    list.style.marginTop = `${this.list.offsetTop - this.el.scrollTop}px`;
    // 挪过去的要重排一遍：视口外的先不排（同 `defer.js`，W-1110），长会话整个挪过去原来一次几十毫秒
    for (const n of nodes) n.classList.add('is-deferred');
    list.append(...nodes);
    const ghost = h('div', { class: `${this.el.className} chat-ghost`, 'aria-hidden': 'true', inert: true }, list);
    Object.assign(ghost.style, { top: `${this.el.offsetTop}px`, left: `${this.el.offsetLeft}px`, width: `${this.el.clientWidth}px`, height: `${this.el.clientHeight}px` });
    this.el.after(ghost);
    const done = () => {
      ghost.remove();
      if (this.ghost === ghost) this.ghost = null;
    };
    ghost.addEventListener('animationend', (e) => { if (e.target === ghost) done(); });
    // 动画没走（时长是 0、标签页在后台）的也拿掉
    setTimeout(done, 400);
    return ghost;
  }

  /** 挂进来的画法变了（装了、停了 mermaid 这类包）：照上一次的条目整个重画，滚到哪留着，时间线不淡入。 */
  redraw() {
    if (!this.last) return;
    const top = this.el.scrollTop;
    this.blocks.clear();
    this.list.replaceChildren(this.compacting.el, this.tail);
    this.markdown = { say: this.say, hooks: richHooks(this.where, this.say, this.ext) };
    this.settled = false;
    this.render(this.last);
    this.el.scrollTop = top;
  }

  /** 时间线的样式换了（`ui/app.js` 的 `loadTimelineStyle`）：段连同点开过的样子一起重建，再整个重画。 */
  restyle() {
    this.segments.clear();
    this.redraw();
  }

  /** 看着你说的话：先交现在的一份，以后每画一次交一份；交回怎么不看。 */
  onPrompts(fn) {
    this.promptWatchers.add(fn);
    fn(this.prompts);
    return () => this.promptWatchers.delete(fn);
  }

  /** 有能重做、编辑的那一句（开最新那一轮的、你说的）。 */
  hasLatest() {
    return !!this.list.querySelector('.user-message.is-latest');
  }

  /** `/edit`：滚到开最新那一轮的那一句（停在视口正中，不再跟着最新的），打开编辑（和点它下面的「编辑」一样）。 */
  editLatest() {
    const node = /** @type {HTMLElement|undefined} */ ([...this.list.querySelectorAll('.user-message.is-latest')].at(-1));
    if (!node) return;
    this.scroll.leave();
    node.scrollIntoView({ block: 'center' });
    /** @type {HTMLElement|null} */ (node.querySelector('.is-edit'))?.click();
  }

  /** 重做开始：记住能重做的那一句（开最新那一轮的）在屏幕上的位置（`follow.js` 的 `keep`）。 */
  keepLatest() {
    const node = [...this.list.querySelectorAll('.user-message.is-latest')].at(-1);
    if (node) this.scroll.keep(node);
  }

  /** 在回答：编辑、重做的按钮藏起来（`said.js`）；一轮结束了，底下还垫着的空白收掉（`follow.js` 的 `release`）。 */
  setRunning(yes) {
    const was = this.el.classList.contains('is-running');
    this.el.classList.toggle('is-running', yes);
    this.scroll.idle = !yes;
    if (was && !yes) this.scroll.release();
  }

  /** 正在看的会话是不是只读存档：是的不标 `is-latest`，编辑、重做的按钮不出，`/edit` 也找不到能编辑的那一句。 @param {boolean} yes */
  setReadonly(yes) {
    this.readonly = yes;
  }

  /** @param {any[]} items 正文的条目（`model/transcript.js`） */
  render(items) {
    this.last = items;
    const keep = new Set();
    // 还没有块时钉的（`anchor` 的 `''`）排在最前面
    let prev = this.placeAnchored('', null);
    const last = items.at(-1);
    // 最新的一轮：编辑、重做只有它有；不是你开的（子代理的会话里派它的会话发来的、别人说的）没有（核心只重做人开的那一轮）；存档里都没有（核心回 `archived`）
    const opener = items.findLast((it) => it.type === 'user');
    const latest = !this.readonly && opener && this.mine(opener) ? opener.turn ?? null : null;
    /** @type {Array<{key: string, seq: number, text: string, node: HTMLElement, mine: boolean}>} 你说的话，照先后：交给看着它的（跳转条；`mine` 是你本人说的） */
    const prompts = [];
    /** @type {HTMLElement[]} 你新说的：画进页面以后再照它放视口 */
    const arrivals = [];
    /** @type {HTMLElement|null} 看着的时候来的「上下文已清空」 */
    let cleared = null;
    // 最后那段正文：画的时候记下来（`reconcile`），长过视口时照它停住、停住以后照它钉着
    this.scroll.reply = null;
    const blocks = group(items);
    // 新冒出来的块只有排在原来最后一块后面的才算刚来的：往上翻读进来的更早的一页（核心 9-6 下）接在前面，不算你新说的、不拽视口
    const tail = blocks.findLastIndex((b) => this.blocks.has(b.key));
    // 提示行（后台命令完成、压缩……）缩不缩进跟着它前面那一块她的回复（中途换了人格，旧的回复照回复时的人格画，2026-10-20 项目主人：
    // 从无人格换到有人格，旧回复没有头、提示行却缩了进去）；前面还没有她的回复的照现在的人格
    let bare = !this.look?.avatar;
    /** @type {HTMLElement[]} 这一次新画的块：换会话以后头一次画的先不排版视口外的（W-1110） */
    const made = [];
    for (const [i, block] of blocks.entries()) {
      if (block.kind === 'her') bare = !this.lookOf(block)?.avatar;
      const own = block.kind === 'user' && this.mine(block.item);
      const appended = !this.blocks.has(block.key) && i > tail;
      const freshNote = this.settled && block.kind === 'note' && block.item.compaction === 'clear' && appended;
      // 你新说的一句（不是刚打开会话时读回来的、不是往上翻读进来的）：回到最底下，照最新的露；别人说的不拽视口
      const fresh = this.settled && own && appended;
      const isNew = !this.blocks.has(block.key);
      const node = this.block(block, bare);
      if (isNew) made.push(node);
      // 你新说的一句：回到最底下；重做的落回原来的位置（`follow.js`）。等它画进页面再放
      if (fresh) arrivals.push(node);
      // 你的话里只有开这一轮的那一句能编辑（排进来的、别人说的没有，蓝图「排队的消息」第 5 条、「不是你说的话」）
      const mine = own && block.item.opens;
      node.classList.toggle('is-latest', latest != null && (block.kind === 'user' ? mine && block.item.turn : block.turn) === latest);
      if (block.kind === 'user') prompts.push({ key: block.key, seq: block.item.seq, text: block.item.text, node, mine: own });
      if (freshNote) cleared = node;
      keep.add(block.key);
      const want = prev ? prev.nextSibling : this.list.firstChild;
      if (want !== node) this.list.insertBefore(node, want);
      prev = node;
      prev = this.placeAnchored(block.key, prev);
    }
    for (const [key, rec] of this.blocks) {
      if (keep.has(key)) continue;
      rec.node.remove();
      this.blocks.delete(key);
    }
    // 换会话以后头一次画出来的块：视口外的先不排版。最底下的 `defer_keep` 块照常排：视口附近的浏览器本来就会提前排，那一圈要是
    // 估的高度，排出真高度时没人补，看着的内容会跳。往上翻读进来的更早的一页不这样：人正往那里滚，滚进估的高度里会跳；整个重画
    // （`redraw`）的也不：照原来的 `scrollTop` 放回去，得是真高度
    if (this.switched && made.length) {
      this.switched = false;
      this.deferred.add(made.slice(0, Math.max(0, made.length - res.layout.defer_keep)));
    }
    for (const node of arrivals) this.scroll.arrived(node);
    // 看着的时候清空了：那一行顶到最上面（照终端的 Ctrl+L）
    if (cleared) this.scroll.toTop(cleared);
    // 停住以后她开始了下一步（最后一条是时间线的一段）：回到最底下接着跟
    if (last?.type === 'steps' && !last.finished) this.scroll.stepped();
    this.scroll.anchor();
    this.prompts = prompts;
    for (const fn of [...this.promptWatchers]) fn(prompts);
    this.ticker.update();
    this.settled = true;
  }

  dropBlocks() {
    this.blocks.clear();
    this.segments.clear();
  }

  /** 这一句是不是你说的：只有主人一个人（核心 SU-6上），人说的都是你。 */
  mine(item) {
    const s = item.speaker;
    return !s || s.kind === 'person';
  }

  /** 一块：你的（别人的）一句话、她的一轮，或者不挂在她头下的一行（`bare`：前面那一块她的回复没有头，这一行不缩进）。没变的直接用记着的节点。 */
  block(block, bare = false) {
    const look = block.kind === 'her' ? this.lookOf(block) : null;
    const line = block.kind === 'note' || block.kind === 'overheard';
    const sig = block.kind === 'her' ? `her${block.cont ? '+' : ''}|${look ? `${look.name}|${look.avatar ?? ''}` : '-'}` : `${line && bare ? 'bare|' : ''}${JSON.stringify(block.item)}`;
    let rec = this.blocks.get(block.key);
    if (!rec || rec.sig !== sig) {
      const media = () => ({ session: this.where.session, lightbox: this.ext.lightbox, mine: this.mine(block.item), titleOf: this.ext.titleOf, skills: this.ext.skills?.() });
      const node = block.kind === 'user'
        ? userNode(block.item, this.on, media())
        : block.kind === 'note' ? (block.item.slot ? slotNode(block.item, this) : noteNode(block.item, this.where, this.markdown))
          : block.kind === 'overheard' ? this.overheard(block.item) : herNode(!!block.cont, look);
      if (line) node.classList.toggle('is-bare', bare);
      rec?.node.replaceWith(node);
      // 记下这是哪一块：钉在它后面的照它找（`anchor`）
      node.dataset.block = block.key;
      rec = { node, content: node.querySelector('.assistant-content'), sig, items: new Map() };
      this.blocks.set(block.key, rec);
    }
    if (rec.content) reconcile(rec.content, rec.items, block.items, this);
    return rec.node;
  }

  /** 群里旁听的一串收起的那一行（W-1221）：点开的一条条照别人说的话画。 @param {import('../model/overheard.js').Overheard} it */
  overheard(it) {
    const media = { session: this.where.session, lightbox: this.ext.lightbox, mine: false, titleOf: this.ext.titleOf, skills: this.ext.skills?.() };
    return overheardNode(it, {
      open: this.unfolded.has(it.key),
      toggled: (open) => (open ? this.unfolded.add(it.key) : this.unfolded.delete(it.key)),
      said: (item) => userNode(item, this.on, media),
    });
  }
}

/** 换上去的时间线点开、收起之前调：被点的那一行钉在原地 `ms` 毫秒（不写的照出厂那一段收起的时长）。 @param {Element} node @param {number} [ms] */
function pin(node, ms) {
  node.dispatchEvent(new CustomEvent('tl-toggle', { bubbles: true, detail: { ms } }));
}

/**
 * 她的一块里的条目：照编号对上，变了的换掉，没了的去掉。时间线的一段不换：一直是同一个节点，照新的样子改
 * （`timeline.js`），点开的、淡入过的都留着。
 */
function reconcile(parent, known, items, chat) {
  const keep = new Set();
  let prev = null;
  // 回答的范围：回合加这一轮里第几段回答（在收的落了盘编号变了，范围不变，图和卡片接着用，`rich.js`）
  let replies = 0;
  for (const it of items) {
    if (it.type === 'reply') it.scope = `${it.turn}:${replies++}`;
    let rec = known.get(it.key);
    if (it.type === 'steps') {
      if (!rec) {
        // 她那一块重画过的：拿回原来那一段（点开的照旧开着），没有的才新建
        let view = chat.segments.get(it.key);
        if (!view) {
          view = segmentView({ where: chat.where, fresh: chat.settled, pin });
          chat.segments.set(it.key, view);
        }
        rec = { node: view.el, sig: '', view };
        known.set(it.key, rec);
      }
      rec.view.update(it);
      // 画的时候出错、换成兜底的那一下节点换了
      rec.node = rec.view.el;
    } else {
      const sig = sigOf(it);
      if (!rec || rec.sig !== sig) {
        const node = itemNode(it, chat);
        rec?.node.replaceWith(node);
        rec = { node, sig };
        known.set(it.key, rec);
      }
      if (it.type === 'reply') chat.scroll.reply = { key: it.scope, node: rec.node, streaming: it.streaming };
    }
    keep.add(it.key);
    const want = prev ? prev.nextSibling : parent.firstChild;
    if (want !== rec.node) parent.insertBefore(rec.node, want);
    prev = rec.node;
  }
  for (const [key, rec] of known) {
    if (keep.has(key)) continue;
    rec.node.remove();
    known.delete(key);
  }
}

/**
 * 一条的签名：变了才重画。长的字不整串比，只比长度和末尾一截（在收的回答只往后接；蓝图「性能」：原来每画一次把每条回答
 * 整串序列化，长会话里她每来一段字都要上百毫秒）。
 */
function sigOf(it) {
  return JSON.stringify(it, (_, v) => (typeof v === 'string' && v.length > 256 ? `${v.length}:${v.slice(0, 32)}…${v.slice(-64)}` : v));
}

/**
 * 正文里交给软件包画的一条（`slot` 是挂载位 `chat.item` 的键，蓝图 `web/architecture.md`「挂载位」）：挂的包交回节点；看着的时候来的
 * 告诉它是新的（淡入），读回来的不是。没人接（包停了）的空着；画的时候抛错的写「这一块出错了」。
 */
function slotNode(it, chat) {
  const slots = chat.ext?.slots;
  const entry = slots?.pick('chat.item', it.slot);
  const out = entry ? slots.draw(entry, it, { fresh: chat.settled }) : null;
  if (out instanceof Node) return out;
  if (out?.failed) return h('div.slot-failed', t('slot_failed', { owner: out.owner, reason: out.reason }));
  return h('div.note.is-empty');
}

/**
 * 她的一轮：头像和名字，下面是内容；`cont` 的是接着她同一轮的（中间插进来一句话），只有内容；无人格的会话（`look` 是 `null`）也只有内容。
 * 人格没有头像的画名字的第一个字（核心还没有人格的头像）。
 * @param {boolean} cont @param {Look|null} look
 */
function herNode(cont, look) {
  // 无人格的一轮夹在有人格的会话里（中途换过）：这一块不画头、不缩进；没有头像的人格只写名字、不缩进（2026-10-20 项目主人：明明没设头像却有头像——
  // 原来画名字的第一个字）
  const flat = !look?.avatar;
  if (cont || !look) return h(`article.assistant-message${cont ? '.is-cont' : ''}${flat ? '.is-bare' : ''}`, h('div.assistant-content'));
  const face = flat ? null : h('img', { src: look.avatar, alt: '' });
  return h(`article.assistant-message${flat ? '.is-bare' : ''}`, h('header.assistant-label', face, h('strong', look.name)), h('div.assistant-content'));
}

/**
 * @typedef {{kind: 'background'|'background_dark', url: string|null, focus: [number, number]|null, type?: string|null, motion?: 'video'|'animated'|null}} Backdrop
 * @typedef {{persona?: string, name: string, avatar?: string|null, seed?: string|null, backdrops?: {light: Backdrop|null, dark: Backdrop|null}, opacity?: number|null, blur?: number|null}} Look
 *   哪个人格、名字、头像的地址；自选的主题色、浅色和深色各铺哪张背景图（核心 P-6、P-18），背景图的透明度、模糊（P-7）：跟着人格的外观用
 */

/**
 * 她发出去的一张图（蓝图「图片」第 4 条）：表情包照 `stickerCard`，别的照回答里的图（点开是灯箱）。宽高核心一定给，没给的照不知道宽高的图。
 * @param {any} it @param {Chat} chat
 */
function mediaNode(it, chat) {
  const { blob, media_type: type, width, height, name } = it.image;
  const url = blobUrl(blob, type);
  if (it.sticker && width && height) return stickerCard({ url, width, height, alt: it.alt ?? undefined });
  return imageCard({ url, name: name ?? '', alt: it.alt ?? undefined, width: width ?? undefined, height: height ?? undefined, lightbox: chat.ext?.lightbox });
}

/**
 * 她的一条：回答、三个球、收尾那一行、夹在中间的回报。时间线的一段见 `reconcile`。
 * 回答照 Markdown 画（`markdown/render.js`）；在收的先补齐半截的写法，字一变整条换掉重画。
 */
function itemNode(it, chat) {
  if (it.type === 'done') return endNode(it, chat.on);
  // 她正在回答时来的回报：夹在她这一块里（上下两段时间线中间）；软件包画的（确认和提问了结以后留的）照挂载位 `chat.item`
  if (it.type === 'note') return it.slot ? slotNode(it, chat) : noteNode(it, chat.where, chat.markdown);
  if (it.type === 'waiting') return waitingNode();
  if (it.type === 'media') return mediaNode(it, chat);
  if (it.type === 'voice') return voiceBar(it, chat.where.session);
  // 她 show 过的（核心 D-5）：图片缩略图，别的一张卡片，点了在右栏打开
  if (it.type === 'shown') {
    const session = chat.where.session;
    return shownNode(it.shown, { session, lightbox: chat.ext?.lightbox, reveal: chat.on.reveal, state: (s) => chat.ext?.shownState?.(session, s) ?? Promise.resolve(null) });
  }
  const node = h('div.reply.markdown-body');
  drawMarkdown(node, it.text, { say: chat.markdown.say, hooks: chat.markdown.hooks(it.scope, true), streaming: it.streaming });
  return node;
}
