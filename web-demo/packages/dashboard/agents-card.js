// @ts-check
//! 子代理那张卡（蓝图 `web.md`「仪表盘」第 4 条「子代理」，2026-12-05 主人看演示定）：卡里一棵会长的小树，放大看里树状、关系图两种能切换
//! （选了哪种记在这台设备上；关系图 2026-12-07 换掉了放射）。数照后台任务那棵树（只留子代理），图在 `graph.js`。

import { h, icon } from '../../src/lib/dom.js';
import { jobDuration, short } from '../../src/lib/format.js';
import { AgentGraph, stepText, waitsForKids, fullName } from './graph.js';
import { ROOT, agentForest, graphTotals, flatGraph, descendants, elapsedOf } from './graph-model.js';

/**
 * @typedef {import('./cards.js').Card} Card
 * @typedef {import('./graph-model.js').GNode} GNode
 * @typedef {'tree'|'force'} Layout
 * @typedef {{enter: (session: string) => void, layout: {get: () => Layout, set: (mode: Layout) => void},
 *   step: (session: string) => import('./graph-model.js').Step|null,
 *   stop?: () => {key: string, node: Node|null}}} On 进会话、画法记在哪、此刻在做哪一步、头一行右边的「全部停止」（`key` 变了才重画）
 */

export class AgentsCard {
  /** @param {(key: string, fields?: any) => string} t @param {On} on */
  constructor(t, on) {
    this.t = t;
    this.on = on;
    /** @type {Card|null} */
    this.card = null;
    /** @type {GNode[]} */
    this.forest = [];
    /** @type {'running'|'waiting'|'idle'} */
    this.root = 'idle';
    /** @type {string|null} */
    this.owner = null;
    /** 根（这个会话）此刻在做哪一步 @type {import('./graph-model.js').Step|null} */
    this.rootStep = null;
    this.sig = '';
    // 卡里点一个：同后台任务卡点子代理，主区进那个会话
    this.mini = new AgentGraph('mini', { t, pick: (_key, node) => { if (node?.session) on.enter(node.session); } });
    this.footCount = h('span');
    this.footUse = h('span');
    this.foot = h('div.dash-graph-foot', this.footCount, this.footUse);
    /** 放大看那一页（开着的时候） @type {null|{graph: AgentGraph, sum: HTMLElement, detail: HTMLElement, sig: string}} */
    this.big = null;
  }

  /** 挂载位交来这张卡 @param {Card} card */
  attach(card) {
    this.card = card;
    card.el.classList.add('dash-agents');
    card.title(this.t('agents'));
    card.body(this.mini.el, this.foot);
    this.sig = '';
    this.draw();
    return () => {
      if (this.card === card) this.card = null;
    };
  }

  /**
   * 新的一份数：后台任务那棵树、根（这个会话）在不在回答、这是哪个会话
   * @param {any[]} tree @param {'running'|'waiting'|'idle'} root @param {string|null} owner
   */
  update(tree, root, owner) {
    this.forest = agentForest(tree, this.on.step);
    this.rootStep = owner && root !== 'idle' ? this.on.step(owner) : null;
    this.root = root;
    this.owner = owner;
    this.draw();
  }

  draw() {
    const t = this.t;
    this.mini.update(this.forest, this.root, this.owner, this.rootStep);
    if (this.big) {
      this.big.graph.update(this.forest, this.root, this.owner, this.rootStep);
      this.drawSum();
      this.drawDetail();
    }
    const card = this.card;
    if (!card) return;
    card.show(this.forest.length > 0);
    const n = graphTotals(this.forest);
    const stop = this.on.stop?.() ?? null;
    const sig = JSON.stringify([n.all, n.running, n.waiting, n.depth, n.tokens == null ? null : short(n.tokens), stop?.key]);
    if (sig === this.sig) return;
    this.sig = sig;
    card.head(
      n.running ? h('span.dash-count', t('graph.running', { count: n.running })) : null,
      n.waiting ? h('span.dash-count.is-waiting', t('waiting', { count: n.waiting })) : null,
      // 都结束了：全是交回报告的写「都交回了」，有停掉、失败的写「都结束了」（2026-12-06 真用：全部停止以后原来也写「都交回了」）
      !n.running && !n.waiting && n.all
        ? h('span.dash-count', t(flatGraph(this.forest).every((x) => x.status === 'done') ? 'graph.all_back' : 'graph.all_ended', { count: n.all }))
        : null,
      stop?.node ? card.gap() : null,
      stop?.node ?? null);
    this.footCount.textContent = n.all ? t('graph.foot', { count: n.all, depth: n.depth }) : '';
    this.footUse.textContent = n.tokens != null ? short(n.tokens) : '';
  }

  /** 每秒：用时、用量 */
  tick() {
    this.mini.tick();
    if (!this.big) return;
    this.big.graph.tick();
    this.drawDetail();
  }

  /**
   * 放大看：头一行「子代理」、树状 | 关系图、暗字总数；下面是图，最底下一行是选中的那一个
   * @returns {{lead: Node[], body: HTMLElement}}
   */
  openBig() {
    const t = this.t;
    this.closeBig();
    const mode = this.on.layout.get();
    const graph = new AgentGraph(mode, {
      t,
      pick: (key) => {
        graph.select(graph.selected === key ? null : key);
        if (this.big) this.big.sig = '';
        this.drawDetail();
      },
    });
    /** @type {HTMLButtonElement[]} */
    const buttons = [];
    const choose = (/** @type {Layout} */ m) => {
      this.on.layout.set(m);
      graph.setMode(m);
      for (const b of buttons) {
        b.setAttribute('aria-pressed', String(b.dataset.mode === m));
        b.classList.toggle('is-on', b.dataset.mode === m);
      }
    };
    for (const m of /** @type {Layout[]} */ (['tree', 'force'])) {
      buttons.push(/** @type {HTMLButtonElement} */ (h(`button.dash-seg-item${m === mode ? '.is-on' : ''}`, { type: 'button', dataset: { mode: m }, 'aria-pressed': String(m === mode), onclick: () => choose(m) }, t(`graph.${m}`))));
    }
    const seg = h('span.dash-seg', { role: 'group', 'aria-label': t('graph.layout') }, buttons);
    const sum = h('span.dash-count.dash-graph-sum');
    const detail = h('div.dash-graph-detail');
    const body = h('div.dash-big.dash-graph-big', graph.el, detail);
    this.big = { graph, sum, detail, sig: '' };
    graph.update(this.forest, this.root, this.owner, this.rootStep);
    this.drawSum();
    this.drawDetail();
    return { lead: [h('strong.dash-big-title', t('agents')), seg, sum], body };
  }

  /** 回到卡片了：放大看那一页拿掉 */
  closeBig() {
    this.big?.graph.destroy();
    this.big = null;
  }

  drawSum() {
    const big = this.big;
    if (!big) return;
    const n = graphTotals(this.forest);
    big.sum.textContent = n.tokens != null
      ? this.t('graph.sum', { count: n.all, depth: n.depth, tokens: short(n.tokens) })
      : this.t('graph.sum_bare', { count: n.all, depth: n.depth });
  }

  /** 最底下一行：选中的那一个的名字、编号、状态、用时、用量、派了几个、「进入会话」；没选的写怎么用 */
  drawDetail() {
    const big = this.big;
    if (!big) return;
    const t = this.t;
    const key = big.graph.selected;
    const node = key == null || key === ROOT ? null : flatGraph(this.forest).find((x) => x.key === key) ?? null;
    if (key == null || (key !== ROOT && !node)) {
      if (big.sig !== 'hint') {
        big.sig = 'hint';
        big.detail.replaceChildren(h('span', t('graph.hint')));
      }
      return;
    }
    const now = Date.now();
    const ms = node ? elapsedOf(node, now) : null;
    const sent = node ? descendants(node) : flatGraph(this.forest).length;
    const state = node ? t(`states.${node.attention ?? node.state}`) : t(`graph.status.${this.root}`);
    const doing = stepText(t, node ? node.step : this.rootStep) || (node && node.status === 'running' && waitsForKids(node) ? t('graph.step.kids') : '');
    const sig = JSON.stringify([key, state, doing, ms == null ? null : jobDuration(ms / 1000), node?.tokens, sent]);
    if (sig === big.sig) return;
    big.sig = sig;
    const pair = (/** @type {string} */ k, /** @type {any} */ v, mono = false) => h('span.dash-graph-pair', h('span.dash-graph-key', t(`graph.detail.${k}`)), h(mono ? 'span.dash-graph-num' : 'span', v));
    const session = node?.session ?? null;
    big.detail.replaceChildren(...[
      h('strong.dash-graph-name', fullName(t, node)),
      node ? h('span.dash-id', node.job) : null,
      pair('state', state),
      doing ? pair('doing', doing) : null,
      ms != null ? pair('time', jobDuration(ms / 1000), true) : null,
      node?.tokens != null ? pair('usage', short(node.tokens), true) : null,
      pair('sent', t('graph.detail.sent_n', { count: sent })),
      h('span.dash-gap'),
      session ? h('button.dash-graph-enter', { type: 'button', onclick: () => this.on.enter(session) }, icon('arrow-right'), t('graph.detail.enter')) : null,
    ].filter((x) => x != null));
  }

  destroy() {
    this.mini.destroy();
    this.closeBig();
  }
}
