// @ts-check
//! 子代理图（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：卡里一棵从上往下长的小树（`mini`），放大看里树状（`tree`）、关系图（`force`，
//! 2026-12-07 主人：放射「broken 到没边了……类似 obsidian 那样的」）。点和名牌是 DOM，线和往回送的报告点是 SVG；位置、长线、送报告、
//! 力仿真只在有东西在动时一帧一帧地算，静下来就停（流光、光环是 CSS 动画）。树状排位置在 `graph-tree.js`，力仿真在 `graph-force.js`，
//! 数、名字、摆在 `graph-model.js`；滚轮、拖动在 `graph-input.js`。

import { h, icon } from '../../src/lib/dom.js';
import { jobDuration, short } from '../../src/lib/format.js';
import { ROOT, fitGraph, miniHeight, graphChanges, flatGraph, elapsedOf, textWidth } from './graph-model.js';
import { fitTree, edgePath } from './graph-tree.js';
import { ForceSim } from './graph-force.js';
import { placeLabels } from './graph-labels.js';
import { wireInput } from './graph-input.js';

const NS = 'http://www.w3.org/2000/svg';
/** 线长出来多久、点在线到了以后多久冒出来、报告点送回去多久（毫秒） */
const GROW_MS = 480;
const POP_MS = 320;
const SEND_MS = 850;
/** 关系图缩到这个倍数以下：名字除了悬停的都淡掉（2026-12-07 主人的方案：缩小了一片字糊在一起） */
const FAR = 0.75;
const ease = (/** @type {number} */ t) => 1 - Math.pow(1 - t, 3);
const clamp = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));

/** 此刻在做的那一步写成字（没在做的空） @param {(key: string, fields?: any) => string} t @param {import('./graph-model.js').Step|null} step */
export function stepText(t, step) {
  if (!step) return '';
  return step.kind === 'tool' ? step.text : t(`graph.step.${step.kind}`);
}

/**
 * 图上写的名字：起了名字的照截过的那一截，没起的（标题空、是会话编号）写「子代理 N」；根写「主会话」
 * @param {(key: string, fields?: any) => string} t @param {import('./graph-model.js').GNode|null} node
 */
export const nodeName = (t, node) => (node ? node.name ?? t('graph.nth', { n: node.n }) : t('graph.root'));
/** 全名（悬停提示、最底下一行） @param {(key: string, fields?: any) => string} t @param {import('./graph-model.js').GNode|null} node */
export const fullName = (t, node) => (node?.title ? node.title : nodeName(t, node));

/**
 * @typedef {import('./graph-model.js').GNode} GNode
 * @typedef {import('./graph-model.js').View} View
 * @typedef {{pos: Map<string, {x: number, y: number, parent: string|null, edge: import('./graph-tree.js').Edge|null}>, box: {x0: number, y0: number, x1: number, y1: number}}} Placed
 * @typedef {{el: HTMLElement, base: SVGPathElement|null, flow: SVGPathElement|null, x: number, y: number, born: number,
 *   st: string, tm: string, tk: string, sp: string, nm: string, node: GNode|null, lw: number, lh: number, lp: string}} Item
 *   `lw`、`lh` 是关系图上名字量出来多宽多高（名字变了重量，0 是还没量），`lp` 是名字摆在哪（变了才写）
 */

export class AgentGraph {
  /**
   * @param {'mini'|'tree'|'force'} mode
   * @param {{t: (key: string, fields?: any) => string, pick: (key: string, node: GNode|null) => void}} opts
   */
  constructor(mode, opts) {
    this.mode = mode;
    this.opts = opts;
    this.svg = /** @type {SVGSVGElement} */ (document.createElementNS(NS, 'svg'));
    this.svg.setAttribute('class', 'dash-graph-edges');
    this.svg.setAttribute('aria-hidden', 'true');
    this.layer = h('div.dash-graph-nodes');
    this.world = h('div.dash-graph-world', this.svg, this.layer);
    this.host = h(`div.dash-graph.is-${mode}`, { role: 'group', 'aria-label': opts.t('agents') }, this.world);
    // 悬停一个点浮出的提示：卡里、关系图（名牌上写不下的用量、状态、此刻那一步在这里看）
    this.tip = h('div.dash-graph-tip', { role: 'tooltip' });
    // 「适应」：滚轮缩放、拖过以后不再照这一页自动摆，点了回到自动（双击空白处一样）
    this.fitButton = mode === 'mini' ? null
      : h('button.dash-graph-fit', { type: 'button', hidden: true, onclick: () => this.refit() }, icon('target'), opts.t('graph.fit'));
    this.el = h('div.dash-graph-wrap', this.host, this.tip, this.fitButton);
    /** @type {Map<string, Item>} */
    this.items = new Map();
    /** @type {{key: string, dot: SVGCircleElement, start: number}[]} */
    this.sending = [];
    /** @type {GNode[]} */
    this.forest = [];
    /** 根（这个会话）：在回答、在等人、闲着 @type {'running'|'waiting'|'idle'} */
    this.rootStatus = 'idle';
    /** 根此刻在做的那一步 @type {import('./graph-model.js').Step|null} */
    this.rootStep = null;
    /** 上一回每个子代理的样子（认新派的、刚交回的） @type {Map<string, string>} */
    this.before = new Map();
    /** 镜头（缓过去）；`null` 是下一帧直接摆好 @type {View|null} */
    this.cam = null;
    /** 人滚轮缩放、拖过以后定下来的镜头；`null` 是照这一页自动摆 @type {View|null} */
    this.view = null;
    /** 上一帧画成的镜头和这一块多大（滚轮、拖动照它算） @type {{cam: View, w: number, h: number}|null} */
    this.frameBox = null;
    this.snap = false;
    /** 下一回画的都直接放好，不长、不送（头一回、换了会话、换了画法） */
    this.warm = true;
    /** @type {string|null} */
    this.selected = null;
    /** 指针停在哪一个上（关系图露它和它父子的名字） @type {string|null} */
    this.hovered = null;
    /** 关系图的力仿真 @type {ForceSim|null} */
    this.sim = null;
    /** 关系图里正拖着一个点（不浮提示）、刚拖过（松手那一下不算点） */
    this.dragging = false;
    this.dragged = false;
    /** 看的是哪个会话（换了照新的直接摆好） @type {string|null|undefined} */
    this.owner = undefined;
    /** 树状排好的（森林的形状、这一块多大没变的不重排） @type {{sig: string, w: number, h: number, L: Placed}|null} */
    this.cache = null;
    this.raf = 0;
    this.last = 0;
    this.height = 0;
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.sized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.kick()) : null;
    this.sized?.observe(this.host);
    if (mode !== 'mini') wireInput(this);
  }

  /**
   * 新的一份数：新派的从父那一点长出来，刚交回的送一个点回去。`owner` 换了（看的是另一个会话了）照新的直接摆好。
   * @param {GNode[]} forest @param {'running'|'waiting'|'idle'} root @param {string|null} owner
   * @param {import('./graph-model.js').Step|null} [rootStep]
   */
  update(forest, root, owner, rootStep = null) {
    if (owner !== this.owner) {
      this.owner = owner;
      this.clear();
    }
    const { reported } = graphChanges(/** @type {any} */ (this.before), forest);
    this.forest = forest;
    this.rootStatus = root;
    this.rootStep = rootStep;
    this.before = new Map(flatGraph(forest).map((n) => [n.key, n.status]));
    if (!this.warm && !this.still) for (const key of reported) this.send(key);
    if (this.selected && !this.before.has(this.selected) && this.selected !== ROOT) this.selected = null;
    this.kick();
  }

  /** 换画法（放大看里树状、关系图）：照新的位置直接摆好，回到自动摆 @param {'tree'|'force'} mode */
  setMode(mode) {
    if (mode === this.mode) return;
    this.host.classList.replace(`is-${this.mode}`, `is-${mode}`);
    this.mode = mode;
    this.clear(true);
    this.kick();
  }

  /** 选中一个（它到根的那一串线亮起来）；`null` 取消 @param {string|null} key */
  select(key) {
    this.selected = key;
    this.kick();
  }

  /** 回到照这一页自动摆（「适应」、双击空白处） */
  refit() {
    this.view = null;
    this.kick();
  }

  /** 人动了镜头（滚轮、拖空白处）：从这一刻起照人摆的 @param {View} view */
  setView(view) {
    this.view = view;
    if (this.fitButton) this.fitButton.hidden = false;
    this.kick();
  }

  /** 拿掉画着的（`keepData` 的留着数，换画法用） @param {boolean} [keepData] */
  clear(keepData = false) {
    for (const it of this.items.values()) { it.el.remove(); it.base?.remove(); it.flow?.remove(); }
    this.items.clear();
    for (const s of this.sending) s.dot.remove();
    this.sending = [];
    this.cam = null;
    this.view = null;
    this.sim = null;
    this.cache = null;
    this.hovered = null;
    this.warm = true;
    this.showTip(null, null);
    if (!keepData) {
      this.before = new Map();
      this.selected = null;
    }
  }

  /** 每秒改一次用时、用量（看不见的不改） */
  tick() {
    if (!this.host.isConnected || !this.host.clientWidth) return;
    const now = Date.now();
    for (const it of this.items.values()) if (it.node) this.text(it, it.node, now);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.sized?.disconnect();
    this.clear();
  }

  /** 要画一帧（已经排着的不再排） */
  kick() {
    if (this.raf) return;
    this.raf = requestAnimationFrame((now) => this.frame(now));
  }

  /** 交回报告：一个点顺着线从它回到派它的那一个 @param {string} key */
  send(key) {
    const it = this.items.get(key);
    if (!it?.flow) return;
    const dot = /** @type {SVGCircleElement} */ (document.createElementNS(NS, 'circle'));
    dot.setAttribute('class', 'dash-graph-send');
    dot.setAttribute('r', this.mode === 'mini' ? '2.8' : '4');
    this.svg.append(dot);
    this.sending.push({ key, dot, start: performance.now() });
  }

  /**
   * 这一帧每个点该在哪：树状、卡里照这一块的宽高排（形状、大小没变的用上回的）；关系图走一步力仿真（头一回、减少动态效果的直接走到收敛）
   * @param {number} w @param {number} hh @param {boolean} warm @returns {{L: Placed, busy: boolean}}
   */
  place(w, hh, warm) {
    if (this.mode === 'force') {
      this.sim ??= new ForceSim();
      const sim = this.sim;
      sim.sync(this.forest);
      if (warm || this.still) sim.run();
      else if (!sim.settled) sim.tick();
      /** @type {Placed['pos']} */
      const pos = new Map();
      for (const n of sim.nodes.values()) pos.set(n.key, { x: n.x, y: n.y, parent: n.parent, edge: null });
      return { L: { pos, box: sim.box() }, busy: !sim.settled };
    }
    const sig = shapeOf(this.forest);
    const c = this.cache;
    if (c && c.sig === sig && c.w === w && (this.mode === 'mini' || c.h === hh)) return { L: c.L, busy: false };
    const L = fitTree(this.forest, this.mode, w, hh);
    this.cache = { sig, w, h: hh, L };
    return { L, busy: false };
  }

  /** @param {number} now */
  frame(now) {
    this.raf = 0;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016;
    this.last = now;
    const w = this.host.clientWidth;
    if (!this.host.isConnected || !w) return;
    const warm = this.warm || this.still;
    this.warm = false;
    const { L, busy } = this.place(w, this.host.clientHeight, warm);
    if (this.mode === 'mini') {
      const hgt = miniHeight(L.box, w);
      if (hgt !== this.height) {
        this.height = hgt;
        this.host.style.height = `${hgt}px`;
      }
    }
    const k = warm ? 1 : 1 - Math.pow(0.0008, dt);
    let moving = busy;
    // 镜头：人动过的照人摆的，不然照这一块居中、缩放到放得下（卡里的高在过渡：照目标高摆，不跟着缩放抖）
    const hh = this.mode === 'mini' ? this.height : this.host.clientHeight;
    const goal = this.view ?? fitGraph(L.box, w, hh, this.mode);
    if (this.fitButton && !this.view) this.fitButton.hidden = true;
    if (!this.cam) this.cam = { ...goal };
    for (const key of /** @type {const} */ (['s', 'x', 'y'])) {
      const step = this.snap ? 1 : k;
      this.cam[key] += (goal[key] - this.cam[key]) * step;
      if (Math.abs(goal[key] - this.cam[key]) > (key === 's' ? 0.001 : 0.3)) moving = true;
    }
    this.snap = false;
    this.frameBox = { cam: { ...this.cam }, w, h: hh };
    this.world.style.transform = `translate(${this.cam.x.toFixed(1)}px, ${this.cam.y.toFixed(1)}px) scale(${this.cam.s.toFixed(4)})`;
    const force = this.mode === 'force';
    if (force) {
      this.host.classList.toggle('is-far', this.cam.s < FAR);
      // 名字不跟着缩放：放大、缩远都是 12px（点照常跟着缩放），名字多的时候不挤
      this.host.style.setProperty('--ls', (1 / this.cam.s).toFixed(3));
    }
    // 选中的那一个到根的那一串
    const hot = new Set();
    const nodes = new Map(flatGraph(this.forest).map((n) => [n.key, n]));
    for (let key = this.selected; key != null; key = L.pos.get(key)?.parent ?? null) hot.add(key);
    const named = force ? this.namedSpots(L, nodes, /** @type {View} */ (this.cam), w, hh) : null;
    const wall = Date.now();
    for (const [key, p] of L.pos) {
      const node = key === ROOT ? null : nodes.get(key) ?? null;
      let it = this.items.get(key);
      if (!it) {
        const from = p.parent != null ? this.items.get(p.parent) : null;
        it = this.make(key, node, !warm && from && !force ? { x: from.x, y: from.y } : p, warm ? -Infinity : now);
      }
      it.node = node;
      // 关系图的点照力仿真的位置（它自己一步步挪）；树状缓过去
      const kk = force ? 1 : k;
      it.x += (p.x - it.x) * kk;
      it.y += (p.y - it.y) * kk;
      if (Math.abs(p.x - it.x) > 0.3 || Math.abs(p.y - it.y) > 0.3) moving = true;
      const age = now - it.born;
      if (age < GROW_MS + POP_MS) moving = true;
      it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)`;
      const pop = ease(clamp((age - GROW_MS * 0.5) / POP_MS));
      it.el.style.setProperty('--pop', pop.toFixed(3));
      it.el.style.opacity = clamp((age - GROW_MS * 0.4) / 200).toFixed(3);
      const st = node ? node.status : this.rootStatus;
      if (it.st !== st) {
        it.st = st;
        it.el.dataset.st = st;
        const box = it.el.querySelector('.dash-gn-state');
        if (box) {
          const mark = stateIcon(st);
          box.replaceChildren(...(mark ? [mark] : []));
        }
      }
      this.text(it, node, wall);
      it.el.classList.toggle('is-picked', this.selected === key);
      if (named) {
        const spot = named.get(key);
        it.el.classList.toggle('is-named', !!spot);
        it.el.classList.toggle('is-hover', this.hovered === key);
        // 摆在哪（离点的中心多远，屏幕上的 px）：不露了的留在原处淡掉
        const lp = spot ? `${spot.x.toFixed(1)}|${spot.y.toFixed(1)}` : it.lp;
        if (spot && lp !== it.lp) {
          it.lp = lp;
          const label = /** @type {HTMLElement|null} */ (it.el.querySelector('.dash-gn-label'));
          label?.style.setProperty('--lx', `${spot.x.toFixed(1)}px`);
          label?.style.setProperty('--ly', `${spot.y.toFixed(1)}px`);
        }
      }
      if (it.base && it.flow && p.parent != null) {
        const from = /** @type {Item} */ (this.items.get(p.parent));
        const d = edgePath(this.mode, from, it, p.edge);
        it.base.setAttribute('d', d);
        it.flow.setAttribute('d', d);
        const g = ease(clamp(age / GROW_MS));
        it.base.style.strokeDasharray = g >= 1 ? '' : `${g.toFixed(3)} 1`;
        const edge = g >= 1 ? st : 'growing';
        if (it.base.dataset.st !== edge) { it.base.dataset.st = edge; it.flow.dataset.st = edge; }
        it.base.classList.toggle('is-hot', hot.has(key));
        if (named) it.base.classList.toggle('is-near', this.hovered != null && (key === this.hovered || p.parent === this.hovered));
      }
    }
    // 不在了的（撤销、换了会话以后的残留）拿掉
    for (const [key, it] of this.items) {
      if (L.pos.has(key)) continue;
      it.el.remove(); it.base?.remove(); it.flow?.remove();
      this.items.delete(key);
    }
    // 往回送的报告点：到了那一头闪一下
    this.sending = this.sending.filter((s) => {
      const it = this.items.get(s.key);
      const t = (now - s.start) / SEND_MS;
      if (!it?.flow || t >= 1) {
        s.dot.remove();
        const parent = it ? L.pos.get(s.key)?.parent : null;
        const to = parent != null ? this.items.get(parent) : null;
        if (to) {
          to.el.classList.remove('is-got');
          void to.el.offsetWidth;
          to.el.classList.add('is-got');
        }
        return false;
      }
      const len = it.flow.getTotalLength();
      const pt = it.flow.getPointAtLength(len * (1 - ease(t)));
      s.dot.setAttribute('cx', pt.x.toFixed(1));
      s.dot.setAttribute('cy', pt.y.toFixed(1));
      moving = true;
      return true;
    });
    if (moving) this.kick();
  }

  /**
   * 关系图上露哪几个名字、各摆在哪（`graph-labels.js`）：指针停着的那一个和它的父、它派的，选中的，根，等人的，在跑的，再是结束了的
   * （2026-12-07 网页验收：结束了的原来只在指针停在它、它父子身上时露，同一个绿点的名字时有时无——现在同样的状态同样露，放得下就露）；
   * 照这个先后一个个放，靠边的往里挪，压到别的名字、别的圆点上的换到上面、右边、左边，都放不下的不露。指针停着的那一个总是露。
   * @param {Placed} L @param {Map<string, GNode>} nodes @param {View} cam @param {number} w @param {number} hh 这一块多宽多高
   */
  namedSpots(L, nodes, cam, w, hh) {
    /** @type {string[]} */
    const order = [];
    const hv = this.hovered;
    if (hv != null) {
      order.push(hv);
      const up = L.pos.get(hv)?.parent;
      if (up != null) order.push(up);
      for (const [key, p] of L.pos) if (p.parent === hv) order.push(key);
    }
    if (this.selected != null) order.push(this.selected);
    order.push(ROOT);
    for (const n of nodes.values()) if (n.status === 'waiting') order.push(n.key);
    for (const n of nodes.values()) if (n.status === 'running') order.push(n.key);
    for (const n of nodes.values()) if (n.status !== 'waiting' && n.status !== 'running') order.push(n.key);
    const t = this.opts.t;
    // 圆点在这一块里的位置和半径（同 `style.css`：点 12px、根 20px，跟着缩放）
    const at = (/** @type {string} */ key, /** @type {{x: number, y: number}} */ p) => ({ x: cam.x + p.x * cam.s, y: cam.y + p.y * cam.s, r: (key === ROOT ? 10 : 6) * cam.s });
    const dots = [...L.pos].map(([key, p]) => at(key, p));
    const seen = new Set();
    const wants = [];
    for (const key of order) {
      const p = L.pos.get(key);
      if (seen.has(key) || !p) continue;
      seen.add(key);
      const size = this.labelSize(key, nodeName(t, key === ROOT ? null : nodes.get(key) ?? null));
      wants.push({ key, ...at(key, p), ...size, must: key === hv });
    }
    return placeLabels(wants, dots, { w, h: hh });
  }

  /**
   * 名字多宽多高（屏幕上的 px：名字不跟着缩放）：量一次记着，名字变了重量；还没画出来的照字数估（中日文一个字约 12px、英文约 6.2px，
   * 左右各垫 4px，一行 17px）
   * @param {string} key @param {string} name
   */
  labelSize(key, name) {
    const it = this.items.get(key);
    if (it && !it.lw) {
      const label = /** @type {HTMLElement|null} */ (it.el.querySelector('.dash-gn-label'));
      it.lw = label?.offsetWidth ?? 0;
      it.lh = label?.offsetHeight ?? 0;
    }
    return it?.lw ? { w: it.lw, h: it.lh || 17 } : { w: textWidth(name) * 6.2 + 8, h: 17 };
  }

  /**
   * 一个点（卡里、关系图）、一块名牌（树状）都在这一个节点里，照画法露哪样
   * @param {string} key @param {GNode|null} node @param {{x: number, y: number}} at @param {number} born
   */
  make(key, node, at, born) {
    const t = this.opts.t;
    const kind = node ? (node.fork ? 'git-fork' : 'bot') : 'messages-square';
    const el = h(`div.dash-gn${node ? '' : '.is-root'}`, {
      role: 'button', tabindex: this.mode === 'mini' ? '-1' : '0', dataset: { key },
      onclick: () => { if (!this.dragged) this.opts.pick(key, node); },
      onkeydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.opts.pick(key, node); } },
      onmouseenter: () => this.hover(key, el),
      onmouseleave: () => this.hover(null, el),
    },
    h('span.dash-gn-dot'),
    h('span.dash-gn-chip', icon(kind), h('span.dash-gn-txt', h('span.dash-gn-name'), h('span.dash-gn-step'),
      h('span.dash-gn-meta', h('span.dash-gn-state'), h('span.dash-gn-time'), h('span.dash-gn-tok', { hidden: true })))),
    h('span.dash-gn-label'));
    this.layer.append(el);
    /** @type {Item} */
    const it = { el, base: null, flow: null, x: at.x, y: at.y, born, st: '', tm: '', tk: '', sp: '', nm: '', node, lw: 0, lh: 0, lp: '' };
    if (key !== ROOT) {
      it.base = /** @type {SVGPathElement} */ (document.createElementNS(NS, 'path'));
      it.base.setAttribute('class', 'dash-graph-line');
      it.base.setAttribute('pathLength', '1');
      it.flow = /** @type {SVGPathElement} */ (document.createElementNS(NS, 'path'));
      it.flow.setAttribute('class', 'dash-graph-flow');
      this.svg.prepend(it.flow);
      this.svg.prepend(it.base);
    }
    this.items.set(key, it);
    return it;
  }

  /** 名字（变了才写；子代理自己改了标题的跟着改）、读屏念的 @param {Item} it @param {GNode|null} node */
  name(it, node) {
    const t = this.opts.t;
    const nm = nodeName(t, node);
    const full = fullName(t, node);
    const sig = `${nm}\n${full}\n${it.st}`;
    if (sig === it.nm) return;
    it.nm = sig;
    const a = it.el.querySelector('.dash-gn-name');
    if (a) {
      a.textContent = nm;
      /** @type {HTMLElement} */ (a).title = full;
    }
    const b = it.el.querySelector('.dash-gn-label');
    if (b && b.textContent !== nm) {
      b.textContent = nm;
      it.lw = 0;
    }
    it.el.setAttribute('aria-label', `${full} · ${t(`graph.status.${it.st}`)}`);
  }

  /** 用时、用量、此刻那一步（变了才写） @param {Item} it @param {GNode|null} node @param {number} now */
  text(it, node, now) {
    this.name(it, node);
    let tm = '';
    let tk = '';
    if (node) {
      const ms = elapsedOf(node, now);
      tm = ms != null ? jobDuration(ms / 1000) : '';
      tk = node.tokens != null ? short(node.tokens) : '';
    } else tm = this.opts.t('graph.count', { count: flatGraph(this.forest).length });
    if (tm !== it.tm) {
      it.tm = tm;
      const a = it.el.querySelector('.dash-gn-time');
      if (a) a.textContent = tm;
    }
    if (tk !== it.tk) {
      it.tk = tk;
      const c = it.el.querySelector('.dash-gn-tok');
      if (c) {
        c.textContent = tk;
        c.toggleAttribute('hidden', !tk);
      }
    }
    // 此刻在做的那一步（在跑、等人的）；结束了的写结果（已交回报告、失败、已停止），根闲着写「没在回答」
    const t = this.opts.t;
    const sp = node
      ? stepText(t, node.step) || (node.status === 'running' || node.status === 'waiting' ? (waitsForKids(node) ? t('graph.step.kids') : '') : t(`graph.status.${node.status}`))
      : stepText(t, this.rootStep) || (this.rootStatus === 'idle' ? t('graph.status.idle') : '');
    if (sp !== it.sp) {
      it.sp = sp;
      const el = it.el.querySelector('.dash-gn-step');
      if (el) {
        el.textContent = sp;
        /** @type {HTMLElement} */ (el).title = sp;
      }
    }
  }

  /** 指针移到一个上、移开（关系图露它和父子的名字；卡里、关系图浮出提示） @param {string|null} key @param {HTMLElement} el */
  hover(key, el) {
    if (this.mode === 'force' && this.hovered !== key) {
      this.hovered = key;
      this.kick();
    }
    this.showTip(key, el);
  }

  /**
   * 悬停提示（卡里、关系图）：全名，暗字「编号 · 用时 · 用量」，下面一行此刻在做的那一步（没在做的写状态）
   * @param {string|null} key @param {HTMLElement|null} el
   */
  showTip(key, el) {
    const tip = this.tip;
    if (key == null || !el || this.mode === 'tree' || this.dragging) { tip.classList.remove('is-on'); return; }
    const it = this.items.get(key);
    const node = it?.node ?? null;
    const meta = [node?.job, it?.tm, it?.tk].filter(Boolean).join(' · ');
    const t = this.opts.t;
    const line = it?.sp || (it?.st ? t(`graph.status.${it.st}`) : '');
    tip.replaceChildren(...[fullName(t, node), h('span.dash-graph-tip-meta', meta ? ` ${meta}` : ''),
      line ? h('span.dash-graph-tip-step', line) : null].filter((x) => x != null));
    const r = el.getBoundingClientRect();
    const box = this.el.getBoundingClientRect();
    // 屏幕上量的和 `left`、`offsetWidth` 不是一个尺度（界面整体放大时，右栏有 `zoom`）：换回这一块自己的 px
    const wide = this.el.offsetWidth || box.width;
    const k = box.width / wide || 1;
    // 贴着边的点：浮出来的不伸出这一块（左右各留 4px）
    const half = tip.offsetWidth / 2;
    const x = (r.left + r.width / 2 - box.left) / k;
    tip.style.left = `${Math.max(half + 4, Math.min(wide - half - 4, x))}px`;
    tip.style.top = `${(r.top - box.top) / k - 6}px`;
    tip.classList.add('is-on');
  }
}

/** 森林的形状（谁挂在谁下面、先后）：没变的不重排 @param {GNode[]} forest */
const shapeOf = (forest) => {
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {GNode[]} */ xs, /** @type {string} */ p) => { for (const x of xs) { out.push(`${x.key}<${p}`); walk(x.kids, x.key); } };
  walk(forest, ROOT);
  return out.join('|');
};

/** 自己没在做事、派的子代理还在跑：在等它们交回 @param {GNode} node */
export const waitsForKids = (node) => !node.step && node.kids.some((k) => k.status === 'running' || k.status === 'waiting');

/** 名牌第二行的状态图标（同后台任务卡的那几个） @param {string} st */
function stateIcon(st) {
  if (st === 'running') return icon('loader-circle');
  if (st === 'waiting') return icon('circle-help');
  if (st === 'done') return icon('check');
  if (st === 'failed') return icon('circle-x');
  // 根闲着：不画（画勾像「做完了」）
  if (st === 'idle') return null;
  return h('i.dash-ended-mark');
}
