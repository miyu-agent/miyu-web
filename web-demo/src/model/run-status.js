// @ts-check
//! 运行状态（蓝图 `web.md`「运行状态行」第 1c 条）：照对话区每画一次的 `view.changed` 和核心 `status.words` 的回应，算出公开事件
//! `status.changed` 交的那一份。纯的：只算，不发、不问核心（接线在 `kernel/run-status.js`）。形状写死，软件包照它画，
//! 也写进核心仓库的作者文档，不随手改。

/**
 * @typedef {{attempt: number, limit: number, message: string, failover: boolean, due?: number, stalled: boolean}} Retry
 *   在等的重试：第几次、上限、原话、换了端点当场再来没有、什么时候再试（毫秒，不知道的不带）、是不是模型连上了却一直不出字（`stalled`）
 * @typedef {{seq: number, text: string, own: boolean}} Queued 排着的一句话：序号（撤回用）、字、是不是这边的人说的（别处来的不能撤回）
 * @typedef {{session: string, turn: number, start: number, waited_ms: number, waiting_since: number|null,
 *   waiting: null|'approve'|'ask', retry: Retry|null, compacting: boolean, beat: string, queued: Queued[], words: any,
 *   elapsed: (now?: number) => number}} RunStatus 在回答时的一份；没在回答是 `null`
 */

/**
 * 这一刻的运行状态：正在看的会话没在回答是 `null`。
 * @param {any} view `view.changed` 那一份（`ui/app.js`：`session`、`running`、`queued`、`entries`、`status`、`compacting`）
 * @param {any} words 核心 `status.words` 的回应，原样交出去；拿不到是 `null`
 * @returns {RunStatus|null}
 */
export function runStatusOf(view, words) {
  const run = view?.running;
  if (!run || !view.session) return null;
  const st = view.status ?? null;
  const what = st?.waiting?.[0]?.what ?? null;
  // 等你的那几段不算用时（核心会话状态的 `waited_ms`、`waiting_since`，2026-11-12 项目主人）
  const waited = typeof st?.waited_ms === 'number' ? st.waited_ms : 0;
  const since = st?.waiting_since ? Date.parse(st.waiting_since) : Number.NaN;
  const waitingSince = Number.isNaN(since) ? null : since;
  const start = run.start;
  return Object.freeze({
    session: view.session,
    turn: run.turn,
    start,
    waited_ms: waited,
    waiting_since: waitingSince,
    waiting: what == null ? null : what === 'approve' ? 'approve' : 'ask',
    retry: statusRetry(st),
    compacting: !!view.compacting,
    beat: entriesBeat(view.entries ?? [], st),
    queued: (view.queued ?? []).map((/** @type {any} */ q) => ({ seq: q.seq, text: q.text, own: q.own !== false })),
    words: words ?? null,
    elapsed: (now = Date.now()) => ranMs(start, now, waited, waitingSince),
  });
}

/** 比变没变用的记号：函数（`elapsed`）不算，它只照别的几格算。 @param {RunStatus|null} status */
export function statusKey(status) {
  return JSON.stringify(status);
}

/**
 * 这一轮出过的事的记号（核心 9-8 的条目）：换词的时机。照 TUI，算一件事的只有步与步的交界：多了一条（开了新的一步、落了盘）、
 * 一条收全了（还开着的少了）、会话状态换了正在做的。接着往一条里写字不算，不然她写回答时一直算在来事、词永远换不了。只比变没变。
 * @param {any[]} entries @param {any} status
 */
export function entriesBeat(entries, status) {
  const open = entries.filter((e) => e.open).length;
  return `${entries.length}|${open}|${status?.doing?.what ?? ''}|${status?.doing?.entry ?? ''}`;
}

/**
 * 照会话状态的重试（`doing.retrying`，核心 9-8 补上）：第几次、上限、原话、换端点没有、什么时候再试（`at` 换成毫秒）；模型连上了却
 * 一直不出字的（分类 `stalled`，核心 YC-3）标出来，原话不动（怎么写由画的那一方定）。不在重试的是 `null`。
 * @param {any} status
 * @returns {Retry|null}
 */
export function statusRetry(status) {
  const d = status?.doing;
  if (d?.what !== 'retrying') return null;
  const due = d.at ? Date.parse(d.at) : Number.NaN;
  return { attempt: d.attempt, limit: d.limit, message: d.message ?? '', failover: d.failover === true, stalled: d.class === 'stalled',
    ...(Number.isNaN(due) ? {} : { due }) };
}

/**
 * 这一轮扣掉等你的那几段以后跑了多少毫秒（2026-11-12 项目主人：「抽屉出来的时候计时没有暂停」）：算法照核心 `view.md`「会话状态」：
 * 现在 − 开始 − 等完的 −（现在 − 正在等的起点）。等着的时候停在开始等的那一刻，答完从停住的地方接着走；刷新页面也对得上。
 * @param {number} start 这一轮开始的时刻 @param {number} now @param {number} [waited] `waited_ms` @param {number|null} [waitingSince] `waiting_since`
 */
export function ranMs(start, now, waited = 0, waitingSince = null) {
  const until = waitingSince != null && waitingSince <= now ? waitingSince : now;
  return Math.max(0, until - start - (waited || 0));
}
