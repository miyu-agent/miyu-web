// @ts-check
//! 运行状态的公开事件 `status.changed`（蓝图 `web.md`「运行状态行」第 1c 条、`web/architecture.md`「上下文（系统调用）」）：
//! 内核起来时接上，不在哪个软件包里产生，停用了运行状态行（`pulse`）照样有，别的包也能照它画。
//!
//! - 状态照对话区每画一次发的 `view.changed`（`ui/app.js`）算，词问核心的 `status.words`（照这个连接的语言合好的：出厂词、
//!   启用着的词包、人的自定义词），核心在 `config` 流上推 `status.words.changed` 时换；订阅掉了队、重连以后由 `boot.js`
//!   重订配置以后叫 `refresh` 再问一次。旧核心没有这个方法：词是 `null`。
//! - 是状态事件（`publish`）：起来就发一个 `null`，听的一登记就拿到现在的那一份；之后哪一格变了才再发，没变的不发。

import { runStatusOf, statusKey } from '../model/run-status.js';

/** 事件名 */
export const STATUS_EVENT = 'status.changed';
/** 核心推来新的词 */
const WORDS_CHANGED = 'status.words.changed';
/** JSON-RPC 的「没有这个方法」：旧核心 */
const NO_METHOD = -32601;

export class RunStatus {
  /**
   * @param {{request: (method: string, params: any) => Promise<any>, publish: (status: any) => void}} io 问核心、发事件
   */
  constructor(io) {
    this.io = io;
    /** 最后一份 `view.changed` */
    this.view = /** @type {any} */ (null);
    /** 核心给的词；拿不到是 `null` */
    this.words = /** @type {any} */ (null);
    /** 上一次发的记号：一样的不再发 */
    this.sent = /** @type {string|null} */ (null);
    /** 词的先后：问出去以后又推来了新的，晚到的回应不盖掉推来的 */
    this.ticket = 0;
    this.emit();
  }

  /** 对话区画了一次。 @param {any} view */
  see(view) {
    this.view = view;
    this.emit();
  }

  /** 核心推来的。 @param {string} method @param {any} params */
  push(method, params) {
    if (method !== WORDS_CHANGED) return;
    this.ticket += 1;
    this.useWords(params);
  }

  /** 问核心要一次词（起来时、重订配置以后）。交回问完了没有，不抛错。 */
  refresh() {
    const ticket = ++this.ticket;
    return this.io.request('status.words', {}).then((got) => {
      if (ticket === this.ticket) this.useWords(got);
    }, (err) => {
      if (ticket !== this.ticket) return;
      // 旧核心：没有词，那一格空着；一时的错留着上一次的
      if (err?.code === NO_METHOD || err?.reason === 'unknown_method') this.useWords(null);
      else console.error(`拿不到运行状态行的词：${err?.message ?? err}`);
    });
  }

  /** @param {any} got */
  useWords(got) {
    this.words = got && typeof got === 'object' && Array.isArray(got.tiers) ? got : null;
    this.emit();
  }

  /** 照现在的算一份，变了才发。 */
  emit() {
    const next = runStatusOf(this.view, this.words);
    const key = statusKey(next);
    if (key === this.sent) return;
    this.sent = key;
    this.io.publish(next);
  }
}

/**
 * 接上：听服务表上的 `view.changed`、连核心的那条线上的推送，往服务表上发 `status.changed`。交回它（`refresh` 由内核在订上配置以后叫）。
 * @param {{on: (event: string, fn: (...args: any[]) => void) => any, publish: (event: string, ...args: any[]) => void}} registry
 * @param {{request: (method: string, params: any) => Promise<any>, onPush: (fn: (method: string, params: any) => void) => void}} conn
 */
export function followRunStatus(registry, conn) {
  const status = new RunStatus({
    request: (method, params) => conn.request(method, params),
    publish: (value) => registry.publish(STATUS_EVENT, value),
  });
  registry.on('view.changed', (view) => status.see(view));
  conn.onPush((method, params) => status.push(method, params));
  return status;
}
