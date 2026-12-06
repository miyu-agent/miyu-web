// @ts-check
//! 放大看里子代理图的手上动作（蓝图 `web.md`「仪表盘」第 4 条「子代理」）：滚轮照指针缩放、按住空白处拖着看、双击空白处回到自动摆；
//! 关系图里按住一个点拖着走（力仿真重新加热，松手慢慢冷下来）。缩放、拖过以后不再照这一页自动摆，直到点「适应」（2026-12-07 主人：
//! 子代理多的时候图要照可用的地方铺满——人自己调过的就别再替人挪了）。

import { zoomAt } from './graph-model.js';

/** 按下以后挪过这么多 px 才算拖（不然是点） */
const SLOP = 4;

/** @param {import('./graph.js').AgentGraph} g */
export function wireInput(g) {
  const host = g.host;
  /** 此刻的镜头（人没动过的是上一帧自动摆成的） */
  const current = () => g.view ?? g.frameBox?.cam ?? null;
  /** 屏幕上的 px 换成这一块自己的 px（界面整体放大时外面有 `zoom`、变换，两边不是一个尺度） */
  const scale = () => host.getBoundingClientRect().width / (host.offsetWidth || 1) || 1;
  /** 指针在这一块里的坐标 @param {MouseEvent} e */
  const local = (e) => {
    const r = host.getBoundingClientRect();
    const k = scale();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  // 滚轮缩放（触控板捏合也是带 Ctrl 的滚轮）：一格滚轮（按行算的）约 1.08 倍，触控板一点点地来
  host.addEventListener('wheel', (e) => {
    const cam = current();
    if (!cam) return;
    e.preventDefault();
    const step = e.deltaMode === 1 ? e.deltaY * 0.05 : e.deltaY * 0.0015;
    g.snap = true;
    g.setView(zoomAt(cam, local(e), Math.exp(-step)));
    g.showTip(null, null);
  }, { passive: false });

  host.addEventListener('dblclick', (e) => {
    if (/** @type {HTMLElement} */ (e.target).closest('.dash-gn')) return;
    g.refit();
  });

  /** 拖空白处（`node` 空）或关系图里拖一个点 @type {{x: number, y: number, cam: import('./graph-model.js').View, node: string|null, moved: boolean}|null} */
  let drag = null;
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const cam = current();
    if (!cam) return;
    const on = /** @type {HTMLElement} */ (e.target).closest('.dash-gn');
    // 树状里点名牌就是点；关系图里按住一个点可以拖着走
    if (on && g.mode !== 'force') return;
    drag = { x: e.clientX, y: e.clientY, cam: { ...cam }, node: on ? /** @type {HTMLElement} */ (on).dataset.key ?? null : null, moved: false };
    g.dragged = false;
  });
  host.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < SLOP) return;
      // 挪开了才算拖、才抓住指针（一按下就抓的，点一个点的 click 落到整块上，点不进去）
      drag.moved = true;
      host.setPointerCapture(e.pointerId);
      host.classList.add('is-dragging');
      // 拖点的时候镜头不再跟着整张的大小挪（不然点在指针底下滑走）
      if (drag.node != null) g.setView({ ...drag.cam });
    }
    if (drag.node != null) {
      // 拖一个点：照此刻的镜头把指针换成图上的坐标，钉在那里
      const cam = g.cam ?? drag.cam;
      const at = local(e);
      g.dragging = true;
      g.showTip(null, null);
      g.sim?.drag(drag.node, (at.x - cam.x) / cam.s, (at.y - cam.y) / cam.s);
      g.kick();
      return;
    }
    g.snap = true;
    const k = scale();
    g.setView({ s: drag.cam.s, x: drag.cam.x + dx / k, y: drag.cam.y + dy / k });
  });
  const end = () => {
    if (!drag) return;
    if (drag.node != null) {
      g.sim?.release(drag.node);
      g.kick();
    }
    // 拖过的松手那一下浏览器还会补一个 click：这一下不算点
    g.dragged = drag.moved;
    g.dragging = false;
    drag = null;
    host.classList.remove('is-dragging');
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
}
