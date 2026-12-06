// @ts-check
//! 子代理图的关系图（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：2026-12-07 主人看 20 个子代理的放射图「broken 到没边了，也许放射可以
//! 改成另一种形式，类似 obsidian 那样的」——换成一个简单的力仿真：点之间互相排斥、父子之间一根弹簧、整体往中间拉、各自一圈碰撞半径。
//! 自己写，不引外部库；纯逻辑（不碰 DOM），画在 `graph.js`。照 d3-force 的那一套：每一步的力乘「热度」`alpha`，热度一步步降到
//! `FORCE.alphaMin` 以下算收敛（`graph.js` 停下一帧帧地画），拖一个点、来了新的子代理时重新加热。

import { ROOT } from './graph-model.js';

/**
 * `link` 父子之间弹簧多长（根和第一层长一点）、`charge` 排斥多强（负的是推开）、`center` 往中间拉多强、`collide` 一个点的碰撞半径
 * （点 5px，留出名字的地方）、`decay` 每步速度留几成、`alphaMin` 热度低于它算收敛、`ticks` 从 1 冷到收敛大约走多少步、`reheat` 加热到多少
 */
export const FORCE = {
  link: 64, rootLink: 96, charge: -320, center: 0.035, collide: 15, rootCollide: 24, decay: 0.6, alphaMin: 0.002, ticks: 260, reheat: 0.35,
};

/** 黄金角：头一回摆、一圈圈往外放（向日葵那种），不叠在一起也不排成一条 */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * 一个点：位置、速度，被拖着的钉在 `fx`、`fy`
 * @typedef {{key: string, parent: string|null, x: number, y: number, vx: number, vy: number, r: number, fx: number|null, fy: number|null, links: number}} FNode
 */

export class ForceSim {
  constructor() {
    /** @type {Map<string, FNode>} */
    this.nodes = new Map();
    /** 父子（`[父, 子]`） @type {[FNode, FNode][]} */
    this.links = [];
    this.alpha = 1;
    /** 拖着的时候热度保持在这里，不往下冷 */
    this.target = 0;
    this.sig = '';
  }

  /**
   * 照森林对上：新的放在父旁边（一圈圈往外），不在了的拿掉；有变化的加热。父的排在子的前面（画线时父的已经在了）。
   * @param {import('./graph-model.js').GNode[]} forest
   */
  sync(forest) {
    /** @type {[string, string|null][]} */
    const list = [[ROOT, null]];
    const walk = (/** @type {import('./graph-model.js').GNode[]} */ xs, /** @type {string} */ parent) => {
      for (const x of xs) {
        list.push([x.key, parent]);
        walk(x.kids, x.key);
      }
    };
    walk(forest, ROOT);
    const sig = list.map(([k, p]) => `${k}<${p}`).join('|');
    if (sig === this.sig) return false;
    const fresh = this.nodes.size === 0;
    this.sig = sig;
    /** @type {Map<string, FNode>} */
    const next = new Map();
    /** 每个父已经放了几个新的（一圈圈往外摆） @type {Map<string, number>} */
    const placed = new Map();
    for (const [key, parent] of list) {
      const had = this.nodes.get(key);
      if (had) {
        had.parent = parent;
        next.set(key, had);
        continue;
      }
      const from = parent != null ? next.get(parent) : null;
      const i = placed.get(parent ?? '') ?? 0;
      placed.set(parent ?? '', i + 1);
      // 头一回的整棵：照黄金角一圈圈摆在父周围；后来的新子代理：从父那里长出来（离一小段，不叠在同一点上）
      const rad = (fresh ? 0.55 * FORCE.link : 6) * Math.sqrt(0.5 + i);
      const a = i * GOLDEN + hash(key) * 0.3;
      next.set(key, {
        key, parent, x: (from?.x ?? 0) + (from ? rad * Math.cos(a) : 0), y: (from?.y ?? 0) + (from ? rad * Math.sin(a) : 0),
        vx: 0, vy: 0, r: key === ROOT ? FORCE.rootCollide : FORCE.collide, fx: null, fy: null, links: 0,
      });
    }
    this.nodes = next;
    this.links = [];
    for (const n of next.values()) n.links = 0;
    for (const n of next.values()) {
      const p = n.parent != null ? next.get(n.parent) : null;
      if (!p) continue;
      this.links.push([p, n]);
      p.links++;
      n.links++;
    }
    this.alpha = fresh ? 1 : Math.max(this.alpha, FORCE.reheat);
    return true;
  }

  /** 收敛了（不用再一帧帧地画） */
  get settled() {
    return this.alpha < FORCE.alphaMin && this.target === 0;
  }

  /** 走一步 */
  tick() {
    const decay = 1 - Math.pow(FORCE.alphaMin, 1 / FORCE.ticks);
    this.alpha += (this.target - this.alpha) * decay;
    const alpha = this.alpha;
    const all = [...this.nodes.values()];
    // 排斥：两两推开，越近推得越狠（同 d3 的 manyBody，不做远近分组：几十上百个点两两算也不到一毫秒）
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let l2 = dx * dx + dy * dy;
        if (l2 < 1e-6) {
          dx = jitter(i, j);
          dy = jitter(j, i);
          l2 = dx * dx + dy * dy;
        }
        l2 = Math.max(l2, 16);
        const w = (FORCE.charge * alpha) / l2;
        a.vx += dx * w;
        a.vy += dy * w;
        b.vx -= dx * w;
        b.vy -= dy * w;
      }
    }
    // 弹簧：父子之间拉到 `link` 那么长；连着多的那头挪得少（同 d3 的 link）
    for (const [s, t] of this.links) {
      const dist = s.key === ROOT ? FORCE.rootLink : FORCE.link;
      let dx = t.x + t.vx - s.x - s.vx;
      let dy = t.y + t.vy - s.y - s.vy;
      const l = Math.hypot(dx, dy) || 1e-3;
      const k = ((l - dist) / l) * alpha * (1 / Math.min(s.links, t.links));
      dx *= k;
      dy *= k;
      const bias = s.links / (s.links + t.links);
      t.vx -= dx * bias;
      t.vy -= dy * bias;
      s.vx += dx * (1 - bias);
      s.vy += dy * (1 - bias);
    }
    // 往中间拉
    for (const n of all) {
      n.vx -= n.x * FORCE.center * alpha;
      n.vy -= n.y * FORCE.center * alpha;
    }
    for (const n of all) {
      if (n.fx != null && n.fy != null) {
        n.x = n.fx;
        n.y = n.fy;
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx *= FORCE.decay;
      n.vy *= FORCE.decay;
      n.x += n.vx;
      n.y += n.vy;
    }
    this.collide(2);
  }

  /**
   * 碰撞：挨得比两个半径之和近的直接挪开（照位置挪，不乘热度，冷下来以后也守得住）；被拖着的不动、另一个挪全部
   * @param {number} rounds
   */
  collide(rounds) {
    const all = [...this.nodes.values()];
    for (let round = 0; round < rounds; round++) {
      let moved = false;
      for (let i = 0; i < all.length; i++) {
        const a = all[i];
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j];
          const min = a.r + b.r;
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let l = Math.hypot(dx, dy);
          if (l >= min) continue;
          if (l < 1e-6) {
            dx = jitter(i, j);
            dy = jitter(j, i);
            l = Math.hypot(dx, dy);
          }
          const push = (min - l) / l;
          const aFixed = a.fx != null;
          const bFixed = b.fx != null;
          if (aFixed && bFixed) continue;
          const share = aFixed ? 0 : bFixed ? 1 : 0.5;
          a.x -= dx * push * share;
          a.y -= dy * push * share;
          b.x += dx * push * (1 - share);
          b.y += dy * push * (1 - share);
          moved = true;
        }
      }
      if (!moved) return;
    }
  }

  /** 一口气走到收敛（最多 `max` 步），最后把还挨着的挪开（测试、减少动态效果的直接摆好） @param {number} [max] */
  run(max = 2000) {
    for (let i = 0; i < max && !this.settled; i++) this.tick();
    this.collide(50);
  }

  /** 拖一个点：钉在 (x, y)，热度保持住 @param {string} key @param {number} x @param {number} y */
  drag(key, x, y) {
    const n = this.nodes.get(key);
    if (!n) return;
    n.fx = x;
    n.fy = y;
    this.target = FORCE.reheat;
    this.alpha = Math.max(this.alpha, FORCE.reheat);
  }

  /** 放开拖着的：松开钉子、慢慢冷下来 @param {string} key */
  release(key) {
    const n = this.nodes.get(key);
    if (n) {
      n.fx = null;
      n.fy = null;
    }
    this.target = 0;
  }

  /** 整张占的地方（连碰撞半径） */
  box() {
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const n of this.nodes.values()) {
      box.x0 = Math.min(box.x0, n.x - n.r);
      box.y0 = Math.min(box.y0, n.y - n.r);
      box.x1 = Math.max(box.x1, n.x + n.r);
      // 底下留出名字的一行
      box.y1 = Math.max(box.y1, n.y + n.r + 14);
    }
    return box;
  }
}

/** 一个子代理的编号换成 0～1 之间一个固定的数（同一个每次一样，测试跑出来也一样） @param {string} s */
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

/** 两个点叠在同一处时推开的方向（固定的一点点，不用随机数） @param {number} i @param {number} j */
const jitter = (i, j) => (((i * 7919 + j * 104729) % 13) - 6 || 1) * 1e-3;


/**
 * 关系图上哪几个名字露出来：照先后（悬停的、它的父子、选中的、根、等人的、在跑的）一个个放，和已经放下的叠在一起的不露
 * （2026-12-07 主人看 20 个子代理的放射图：名字全写出来叠成一团）。坐标是屏幕上的，`w` 是名字多宽，名字摆在点的正下方。
 * @param {{key: string, x: number, y: number, w: number}[]} wants @param {number} h 名字一行多高 @returns {Set<string>}
 */
export function placeLabels(wants, h) {
  /** @type {{x0: number, y0: number, x1: number, y1: number}[]} */
  const taken = [];
  const out = new Set();
  for (const a of wants) {
    const r = { x0: a.x - a.w / 2, y0: a.y, x1: a.x + a.w / 2, y1: a.y + h };
    if (taken.some((b) => r.x0 < b.x1 && b.x0 < r.x1 && r.y0 < b.y1 && b.y0 < r.y1)) continue;
    taken.push(r);
    out.add(a.key);
  }
  return out;
}
