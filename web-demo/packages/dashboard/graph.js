// @ts-check
//! 子代理图（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：卡里一棵从上往下长的小树（`mini`），放大看里树状（`tree`）、放射（`radial`）。
//! 点和名牌是 DOM，线和往回送的报告点是 SVG；位置、长线、送报告只在有东西在动时一帧一帧地算，静下来就停（流光、光环是 CSS 动画）。
//! 数和位置在 `graph-model.js`。

import { h, icon } from '../../src/lib/dom.js';
import { jobDuration, short } from '../../src/lib/format.js';
import { ROOT, layoutGraph, edgePath, fitGraph, zoomAt, miniHeight, graphChanges, flatGraph, elapsedOf } from './graph-model.js';

const NS = 'http://www.w3.org/2000/svg';
/** 线长出来多久、点在线到了以后多久冒出来、报告点送回去多久（毫秒） */
const GROW_MS = 480;
const POP_MS = 320;
const SEND_MS = 850;
const ease = (/** @type {number} */ t) => 1 - Math.pow(1 - t, 3);
const clamp = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));

/** 此刻在做的那一步写成字（没在做的空） @param {(key: string, fields?: any) => string} t @param {import('./graph-model.js').Step|null} step */
export function stepText(t, step) {
  if (!step) return '';
  return step.kind === 'tool' ? step.text : t(`graph.step.${step.kind}`);
}

/**
 * @typedef {import('./graph-model.js').GNode} GNode
 * @typedef {{el: HTMLElement, base: SVGPathElement|null, flow: SVGPathElement|null, x: number, y: number, born: number,
 *   st: string, tm: string, tk: string, sp: string, node: GNode|null}} Item
 */

export class AgentGraph {
  /**
   * @param {'mini'|'tree'|'radial'} mode
   * @param {{t: (key: string, fields?: any) => string, pick: (key: string, node: GNode|null) => void, hover?: boolean}} opts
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
    this.tip = opts.hover ? h('div.dash-graph-tip', { role: 'tooltip' }) : null;
    this.el = h('div.dash-graph-wrap', this.host, this.tip);
    /** @type {Map<string, Item>} */
    this.items = new Map();
    /** @type {{key: string, dot: SVGCircleElement, start: number}[]} */
    this.sending = [];
    /** @type {SVGCircleElement[]} */
    this.rings = [];
    /** @type {GNode[]} */
    this.forest = [];
    /** 根（这个会话）：在回答、在等人、闲着 @type {'running'|'waiting'|'idle'} */
    this.rootStatus = 'idle';
    /** 根此刻在做的那一步 @type {import('./graph-model.js').Step|null} */
    this.rootStep = null;
    /** 上一回每个子代理的样子（认新派的、刚交回的） @type {Map<string, string>} */
    this.before = new Map();
    /** 镜头（照这一块的大小摆，缓过去）；`null` 是下一帧直接摆好 @type {{s: number, x: number, y: number}|null} */
    this.cam = null;
    this.pan = { x: 0, y: 0 };
    /** 放大看里滚轮缩放过的倍数（乘在照大小摆的上面） */
    this.zoom = 1;
    /** 上一帧摆的时候照的那一块（滚轮照它算指针底下那一点） @type {{box: any, w: number, h: number}|null} */
    this.frameBox = null;
    this.snap = false;
    /** 下一回画的都直接放好，不长、不送（头一回、换了会话、换了画法） */
    this.warm = true;
    /** @type {string|null} */
    this.selected = null;
    this.raf = 0;
    this.last = 0;
    this.height = 0;
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.sized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.kick()) : null;
    this.sized?.observe(this.host);
    if (mode !== 'mini') {
      this.dragToPan();
      this.wheelToZoom();
    }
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

  /** 换画法（放大看里树状、放射）：照新的位置直接摆好 @param {'tree'|'radial'} mode */
  setMode(mode) {
    if (mode === this.mode) return;
    this.host.classList.replace(`is-${this.mode}`, `is-${mode}`);
    this.mode = mode;
    this.pan = { x: 0, y: 0 };
    this.zoom = 1;
    this.clear(true);
    this.kick();
  }

  /** 选中一个（它到根的那一串线亮起来）；`null` 取消 @param {string|null} key */
  select(key) {
    this.selected = key;
    this.kick();
  }

  /** 拿掉画着的（`keepData` 的留着数，换画法用） @param {boolean} [keepData] */
  clear(keepData = false) {
    for (const it of this.items.values()) { it.el.remove(); it.base?.remove(); it.flow?.remove(); }
    this.items.clear();
    for (const s of this.sending) s.dot.remove();
    this.sending = [];
    for (const r of this.rings) r.remove();
    this.rings = [];
    this.cam = null;
    this.warm = true;
    if (!keepData) {
      this.before = new Map();
      this.selected = null;
      this.pan = { x: 0, y: 0 };
      this.zoom = 1;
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

  /** @param {number} now */
  frame(now) {
    this.raf = 0;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016;
    this.last = now;
    const w = this.host.clientWidth;
    if (!this.host.isConnected || !w) return;
    const L = layoutGraph(this.forest, this.mode);
    if (this.mode === 'mini') {
      const hgt = miniHeight(L.box, w);
      if (hgt !== this.height) {
        this.height = hgt;
        this.host.style.height = `${hgt}px`;
      }
    }
    const warm = this.warm || this.still;
    this.warm = false;
    const k = warm ? 1 : 1 - Math.pow(0.0008, dt);
    let moving = false;
    // 镜头：居中、缩到放得下（放大看最多缩到九成，拖过的接着拖过的）
    // 卡里的高在过渡（照目标高摆，不跟着缩放抖）
    const hh = this.mode === 'mini' ? this.height : this.host.clientHeight;
    this.frameBox = { box: L.box, w, h: hh };
    const goal = fitGraph(L.box, w, hh, this.mode, this.pan, this.zoom);
    if (!this.cam) this.cam = { ...goal };
    for (const key of /** @type {const} */ (['s', 'x', 'y'])) {
      const step = this.snap && key !== 's' ? 1 : k;
      this.cam[key] += (goal[key] - this.cam[key]) * step;
      if (Math.abs(goal[key] - this.cam[key]) > (key === 's' ? 0.001 : 0.3)) moving = true;
    }
    this.snap = false;
    this.world.style.transform = `translate(${this.cam.x.toFixed(1)}px, ${this.cam.y.toFixed(1)}px) scale(${this.cam.s.toFixed(4)})`;
    this.drawRings(L.depth);
    // 选中的那一个到根的那一串
    const hot = new Set();
    const nodes = new Map(flatGraph(this.forest).map((n) => [n.key, n]));
    for (let key = this.selected; key != null; key = L.pos.get(key)?.parent ?? null) hot.add(key);
    const wall = Date.now();
    for (const [key, p] of L.pos) {
      const node = key === ROOT ? null : nodes.get(key) ?? null;
      let it = this.items.get(key);
      if (!it) {
        const from = p.parent != null ? this.items.get(p.parent) : null;
        it = this.make(key, node, !warm && from ? { x: from.x, y: from.y } : p, warm ? -Infinity : now);
      }
      it.node = node;
      it.x += (p.x - it.x) * k;
      it.y += (p.y - it.y) * k;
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
        this.label(it, node);
      }
      this.text(it, node, wall);
      it.el.classList.toggle('is-picked', this.selected === key);
      if (it.base && it.flow && p.parent != null) {
        const from = /** @type {Item} */ (this.items.get(p.parent));
        const d = edgePath(this.mode, from, it, p.parent);
        it.base.setAttribute('d', d);
        it.flow.setAttribute('d', d);
        const g = ease(clamp(age / GROW_MS));
        it.base.style.strokeDasharray = g >= 1 ? '' : `${g.toFixed(3)} 1`;
        const edge = g >= 1 ? st : 'growing';
        if (it.base.dataset.st !== edge) { it.base.dataset.st = edge; it.flow.dataset.st = edge; }
        it.base.classList.toggle('is-hot', hot.has(key));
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
   * 一个点（卡里）、一块名牌（树状）、一个点加名字（放射）都在这一个节点里，照画法露哪样
   * @param {string} key @param {GNode|null} node @param {{x: number, y: number}} at @param {number} born
   */
  make(key, node, at, born) {
    const t = this.opts.t;
    const kind = node ? (node.fork ? 'git-fork' : 'bot') : 'messages-square';
    const name = node ? node.title : t('graph.root');
    const el = h(`div.dash-gn${node ? '' : '.is-root'}`, {
      role: 'button', tabindex: this.mode === 'mini' ? '-1' : '0',
      onclick: () => this.opts.pick(key, node),
      onkeydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.opts.pick(key, node); } },
      onmouseenter: () => this.showTip(key, el),
      onmouseleave: () => this.showTip(null, el),
    },
    h('span.dash-gn-dot'),
    h('span.dash-gn-chip', icon(kind), h('span.dash-gn-txt', h('span.dash-gn-name', name), h('span.dash-gn-step'),
      h('span.dash-gn-meta', h('span.dash-gn-state'), h('span.dash-gn-time'), h('span.dash-gn-tok', { hidden: true })))),
    h('span.dash-gn-label', h('span.dash-gn-label-name', node ? node.title : t('graph.root')), h('span.dash-gn-label-step'), h('span.dash-gn-label-time')));
    this.layer.append(el);
    /** @type {Item} */
    const it = { el, base: null, flow: null, x: at.x, y: at.y, born, st: '', tm: '', tk: '', sp: '', node };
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

  /** 读屏念的：名字、状态 @param {Item} it @param {GNode|null} node */
  label(it, node) {
    const t = this.opts.t;
    const name = node ? node.title : t('graph.root');
    it.el.setAttribute('aria-label', `${name} · ${t(`graph.status.${it.st}`)}`);
  }

  /** 用时、用量（变了才写） @param {Item} it @param {GNode|null} node @param {number} now */
  text(it, node, now) {
    let tm = '';
    let tk = '';
    if (node) {
      const ms = elapsedOf(node, now);
      tm = ms != null ? jobDuration(ms / 1000) : '';
      tk = node.tokens != null ? short(node.tokens) : '';
    } else tm = this.opts.t('graph.count', { count: flatGraph(this.forest).length });
    // 放射的点下面：用时、用量一行（2026-12-05 主人：「卡片上是不是可以显示 token 信息」）
    if (tm !== it.tm || tk !== it.tk) {
      const b = it.el.querySelector('.dash-gn-label-time');
      if (b) b.textContent = node && tk ? `${tm} · ${tk}` : tm;
    }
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
      for (const el of it.el.querySelectorAll('.dash-gn-step, .dash-gn-label-step')) {
        el.textContent = sp;
        /** @type {HTMLElement} */ (el).title = sp;
      }
    }
  }

  /** 放射：一层一圈虚线 @param {number} depth */
  drawRings(depth) {
    const want = this.mode === 'radial' ? depth : 0;
    while (this.rings.length > want) /** @type {SVGCircleElement} */ (this.rings.pop()).remove();
    while (this.rings.length < want) {
      const c = /** @type {SVGCircleElement} */ (document.createElementNS(NS, 'circle'));
      c.setAttribute('class', 'dash-graph-ring');
      c.setAttribute('r', String((this.rings.length + 1) * 128));
      this.svg.prepend(c);
      this.rings.push(c);
    }
  }

  /** 卡里悬停一个点：浮出「名字 编号 · 用时」 @param {string|null} key @param {HTMLElement} el */
  showTip(key, el) {
    const tip = this.tip;
    if (!tip) return;
    if (key == null) { tip.classList.remove('is-on'); return; }
    const it = this.items.get(key);
    const node = it?.node ?? null;
    const meta = [node?.job, it?.tm, it?.tk].filter(Boolean).join(' · ');
    tip.replaceChildren(...[node ? node.title : this.opts.t('graph.root'), h('span.dash-graph-tip-meta', meta ? ` ${meta}` : ''),
      it?.sp ? h('span.dash-graph-tip-step', it.sp) : null].filter((x) => x != null));
    const r = el.getBoundingClientRect();
    const box = this.el.getBoundingClientRect();
    // 贴着卡片左右边的点：浮出来的不伸出卡片（左右各留 4px）
    const half = tip.offsetWidth / 2;
    const x = r.left - box.left;
    tip.style.left = `${Math.max(half + 4, Math.min(box.width - half - 4, x))}px`;
    tip.style.top = `${r.top - box.top - 10}px`;
    tip.classList.add('is-on');
  }

  /** 放大看里滚轮缩放（触控板捏合也是带 Ctrl 的滚轮）：照指针底下那一点缩放；双击空白处回到刚打开时的大小和位置 */
  wheelToZoom() {
    this.host.addEventListener('wheel', (e) => {
      const at = this.frameBox;
      if (!at || this.mode === 'mini') return;
      e.preventDefault();
      const r = this.host.getBoundingClientRect();
      // 一格滚轮（按行算的）约 1.08 倍；触控板一点点地来
      const step = e.deltaMode === 1 ? e.deltaY * 0.05 : e.deltaY * 0.0015;
      const next = zoomAt(at.box, at.w, at.h, /** @type {'tree'|'radial'} */ (this.mode), { zoom: this.zoom, pan: this.pan }, { x: e.clientX - r.left, y: e.clientY - r.top }, Math.exp(-step));
      this.zoom = next.zoom;
      this.pan = next.pan;
      this.kick();
    }, { passive: false });
    this.host.addEventListener('dblclick', (e) => {
      if (/** @type {HTMLElement} */ (e.target).closest('.dash-gn')) return;
      this.zoom = 1;
      this.pan = { x: 0, y: 0 };
      this.kick();
    });
  }

  /** 放大看里按住空白处拖着看（树比这一页大的时候） */
  dragToPan() {
    /** @type {{x: number, y: number, px: number, py: number}|null} */
    let drag = null;
    this.host.addEventListener('pointerdown', (e) => {
      if (/** @type {HTMLElement} */ (e.target).closest('.dash-gn')) return;
      drag = { x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y };
      this.host.setPointerCapture(e.pointerId);
      this.host.classList.add('is-dragging');
    });
    this.host.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.pan = { x: drag.px + e.clientX - drag.x, y: drag.py + e.clientY - drag.y };
      this.snap = true;
      this.kick();
    });
    const end = () => { drag = null; this.host.classList.remove('is-dragging'); };
    this.host.addEventListener('pointerup', end);
    this.host.addEventListener('pointercancel', end);
  }
}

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
