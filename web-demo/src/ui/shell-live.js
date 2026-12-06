// @ts-check
//! 人用 `!` 跑的命令跑着时的输出（2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」；照终端 `app/shell_live.rs`、软件包 jobs
//! 的 `preview.js`）：照核心的 `shell.output`（形状同 `job.output`）头一次要最后几行，之后照 `size` 带 `after`、`wait` 接着读——有新的字、
//! 命令结束了核心才答，不定时去问（2026-10-15 设计 00「避免轮询」）；上一段后面还有没交的（`more`）当场接着要，不等。
//!
//! 停下不再读的几种：节点不在页面上了（这条变成跑完了、换了会话，`stop`）；读到的说已经跑完（`running` 是 false）；回应里没有 `size`
//! （接不上，不然一遍遍要最后几行）；核心说没有这一份（`unknown_shell`：跑完删掉了）、没有这个方法（-32601：旧核心）。读不了的照旧只转圈，
//! 跑完由视图里的 `shell` 定稿。只管读和留哪几行，不碰 DOM：画由 `draw` 交回去（`ui/shell.js`），好测。

import { Tail } from '../lib/tail.js';
import { clean } from '../lib/clean.js';

/** JSON-RPC 的「没有这个方法」：连的核心比 `shell.output` 旧 */
const NO_METHOD = -32601;

/**
 * @typedef {(after: number|undefined, wait: boolean) => Promise<{output?: string, lines?: number, running?: boolean, size?: number, more?: boolean}>} Read
 *   不带 `after` 的读最后几行；带的读那个字节往后的，`wait` 的没有新的等着
 */

export class ShellLive {
  /**
   * @param {Read} read
   * @param {(text: string) => void} draw 露着的那几行（洗过的）变了
   * @param {number} keep 最多露几行
   * @param {() => boolean} [alive] 节点还在不在页面上：不在的不再读（`stop` 之外再兜一道）
   */
  constructor(read, draw, keep, alive = () => true) {
    this.read = read;
    this.draw = draw;
    this.alive = alive;
    /** 露着的原样的字：洗在画的时候做，一段转义序列、一行进度条被切在两段之间的接上了再洗 */
    this.tail = new Tail(keep);
    /** 读到第几个字节了；还没读过的是 `null` @type {number|null} */
    this.size = null;
    /** 上一段后面还有没交的 */
    this.more = false;
    /** 不再读 */
    this.done = false;
    /** 最后画上的那几行（洗过的）；还没画过是 `null`：换了节点（`handTo`）当场照它画 @type {string|null} */
    this.shown = null;
  }

  /** 开始读（画出来的时候）。 */
  start() {
    if (this.done) return Promise.resolve();
    return this.follow();
  }

  /**
   * 换一个节点画（同一条命令被重画了，新节点接过这一路，`ui/shell.js`）：之后读到的画到新的上，读到过的当场画上；挂着的那次读照旧等。
   * @param {(text: string) => void} draw @param {() => boolean} alive
   */
  handTo(draw, alive) {
    this.draw = draw;
    this.alive = alive;
    if (this.shown !== null) draw(this.shown);
  }

  /** 不再读（节点换掉、拿掉，换了会话）：已经发出去的那一条回来丢掉。 */
  stop() {
    this.done = true;
  }

  async follow() {
    try {
      // 节点刚造出来、还没挂进页面（对话区画完这一遍才挂），头一次照读；回来时再看它在不在
      while (!this.done) {
        const first = this.size === null;
        const got = await this.read(first ? undefined : /** @type {number} */ (this.size), !this.more);
        if (this.done || !this.alive()) {
          this.done = true;
          return;
        }
        if (first) this.tail.first(got.output ?? '', got.lines);
        else this.tail.add(got.output ?? '');
        if (first || got.output) {
          this.shown = clean(this.tail.text).replace(/\n$/, '');
          this.draw(this.shown);
        }
        // 接不上（没有 `size`）、跑完了的不再读：结果等视图里的 `shell`
        if (typeof got.size !== 'number' || got.running === false) {
          this.done = true;
          return;
        }
        this.size = got.size;
        this.more = got.more === true;
      }
    } catch (err) {
      // `unknown_shell`（跑完删掉了）、-32601（旧核心）照预料的停；别的错同样停，照旧只转圈、等视图定稿，不在正文里写错
      this.done = true;
      const e = /** @type {any} */ (err);
      if (e?.code !== NO_METHOD && e?.reason !== 'unknown_shell') console.warn(`读命令输出没读成：${e?.message ?? String(err)}`);
    }
  }
}
