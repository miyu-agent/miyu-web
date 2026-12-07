// @ts-check
//! 后台任务的纯逻辑（`lib/`：纯的，谁都能用；蓝图 `web.md`「后台任务」「左栏」的「子代理的会话」）：照会话状态的任务表（核心 9-8）
//! 认出派出去的任务、在跑还是结束了、怎么排；挂在它下面的子代理。软件包 `jobs` 画后台任务的浮层，左栏画子代理的树，都照它。

/**
 * @typedef {{job: string, what: string, title: string, session: string|null, state: string, since: number|null, ended: number|null,
 *   duration: number|null, code: number|null, signal: number|null, command: string|null, nested: any, fork: boolean, n: number|null}} Task 一个任务（后台命令带着命令本身；
 *   子代理的是 `null`；`nested` 是脚本里经 `miyu call` 调的工具，核心 M-5 上：个数和最近一个；`n` 是子代理在这个会话里第几个派出去的，后台命令 `null`）
 */

/** 在跑的有几个。 */
export const running = (/** @type {Task[]} */ tasks) => tasks.filter((x) => x.state === 'running').length;

/** 任务编号照一段一段的数比（`j2` 在 `j2.1` 前面，`j2.9` 在 `j10` 前面；施工 7-1 补）。 */
export function compareJobs(a, b) {
  const pa = a.slice(1).split('.').map(Number);
  const pb = b.slice(1).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] == null) return -1;
    if (pb[i] == null) return 1;
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * 会话状态的任务表（核心 9-8 补上的 `view.status` 的 `jobs`，蓝图 `web.md`「照条目画」第 3 条）换成上面那一种：`stopped` 的照 `why`
 * （人停、随撤销、因重启）写，别的照 `state`。子代理的 `done` 是它那一轮结束了（还能留言叫醒）。在跑的排前面，结束的排后面，各照编号
 * 从新到旧。
 * @param {any[]|null|undefined} jobs
 * @returns {Task[]}
 */
export function tasksFromStatus(jobs) {
  const at = (/** @type {string|undefined} */ t) => (t ? Date.parse(t) : null);
  const list = (jobs ?? []).map((/** @type {any} */ j) => {
    const since = at(j.started);
    const ended = at(j.ended);
    return {
      job: j.job, what: j.what, title: j.title ?? '', session: j.session ?? null,
      state: j.state === 'stopped' ? j.why ?? 'stopped' : j.state,
      since, ended, duration: since != null && ended != null ? ended - since : null,
      code: j.exit_code ?? null, signal: j.signal ?? null, command: j.command ?? null, nested: j.nested ?? null,
      // 分叉出来的子代理（核心照 A-F 给 `what: agent` 的那一项加 `fork: true`；没有这一格的照普通子代理）
      fork: j.what === 'agent' && j.fork === true,
      n: /** @type {number|null} */ (null),
    };
  });
  // 子代理是这个会话第几个派出去的（没起名字的写「子代理 N」，`agentName`）；后台命令是 `null`
  const nums = agentNumbers(list);
  for (const x of list) x.n = nums.get(x.job) ?? null;
  const by = (/** @type {string} */ state) => list.filter((x) => (state === 'running' ? x.state === 'running' : x.state !== 'running')).sort(newerFirst);
  return [...by('running'), ...by('done')];
}

/** 任务编号的写法（`j2`、`j2.1`）：场所会话的并行支线（核心 VW-2）的编号是支线的会话编号，不是这种。 */
const JOB_ID = /^j\d+(\.\d+)*$/;

/**
 * 从新到旧：两个都是任务编号的照编号比；有一个是并行支线的（编号是会话编号，照编号比不出先后）照开始的时刻，没有时刻的排后面。
 * @param {Task} a @param {Task} b
 */
function newerFirst(a, b) {
  if (JOB_ID.test(a.job) && JOB_ID.test(b.job)) return compareJobs(b.job, a.job);
  return (b.since ?? -Infinity) - (a.since ?? -Infinity) || 0;
}

/** 照会话状态挂在这个会话下面的子代理（左栏那棵树）。 @param {any[]|null|undefined} jobs */
export function childrenFromStatus(jobs) {
  return tasksFromStatus(jobs)
    .filter((x) => x.what === 'agent' && x.session)
    .sort((a, b) => compareJobs(b.job, a.job))
    .map((x) => ({ session: /** @type {string} */ (x.session), job: x.job, title: x.title, n: x.n, running: x.state === 'running', paused: false }));
}

/**
 * 照会话状态数一个会话里在跑的后台任务：核心给了整棵树的（`running_deep`，9-8 补下）照它，没有的连读进来了的子代理再派的一层层往下数。
 * @param {string} id @param {(session: string) => any|null} statusOf 一个会话的会话状态（没读进来的是 `null`） @param {Set<string>} [seen]
 */
export function runningDeepStatus(id, statusOf, seen = new Set()) {
  const status = statusOf(id);
  if (!status || seen.has(id)) return 0;
  // 核心算好了整棵树（9-8 补下）：照它
  if (typeof status.running_deep === 'number') return status.running_deep;
  seen.add(id);
  const tasks = tasksFromStatus(status.jobs);
  return running(tasks) + tasks.reduce((n, x) => n + (x.what === 'agent' && x.session ? runningDeepStatus(x.session, statusOf, seen) : 0), 0);
}

// ── 子代理叫什么（蓝图 `web.md`「仪表盘」第 4 条「子代理」的名字规则） ──
// 起了名字的照它的标题；没起的（标题空、就是任务编号、就是会话编号）写「子代理 N」，N 是它在派它的那个会话里第几个派出去的子代理（从 1 起，
// 照派出去的先后）。左栏、后台任务卡、后台任务浮层、子代理图、正文里的回报那一行、时间线派子代理那一步都照这一个规则（2026-12-07
// 网页验收：同一个没名字的子代理左栏是空白、后台任务卡写「j18 · j18」、子代理图写「子代理 15」）。「子代理 N」那句字由调用的一方给。

/**
 * 标题算不算没起名字：空的、就是任务编号（`j3`）、就是会话编号（`01a2477c-5ca7-…`，场所的支线没有标题时任务表里只有它）。
 * 2026-12-07 主人看 20 个子代理的图：有的名字是会话编号「01a24…」。
 * @param {any} title @param {string} job @param {any} session
 */
export function isPlaceholder(title, job, session) {
  const s = typeof title === 'string' ? title.trim() : '';
  if (!s || s === job || s === session || JOB_ID.test(s)) return true;
  // 整个的、截过的（`01a2477c-5ca7…`）、不带横线的一长串十六进制
  return /^[0-9a-f]{8}(-[0-9a-f]{1,12})+…?$/i.test(s) || /^[0-9a-f]{8}…$/i.test(s) || /^[0-9a-f]{24,}$/i.test(s);
}

/** 真起了的标题（去掉两头空白）；没起名字的空串 @param {any} title @param {string} job @param {any} session */
export const realTitle = (title, job, session) => (isPlaceholder(title, job, session) ? '' : String(title).trim());

/**
 * 先派的在前：两个都是任务编号的照编号，不然照开始的时刻（没有时刻的排后面）
 * @param {{job: string, since?: number|null}} a @param {{job: string, since?: number|null}} b
 */
export function sentFirst(a, b) {
  if (JOB_ID.test(a.job) && JOB_ID.test(b.job)) return compareJobs(a.job, b.job);
  return (a.since ?? Infinity) - (b.since ?? Infinity) || 0;
}

/**
 * 一个会话的任务表里每个子代理是第几个派出去的（后台命令不算）：`任务编号 → N`
 * @param {Iterable<{job: string, what: string, since?: number|null}>} jobs
 * @returns {Map<string, number>}
 */
export function agentNumbers(jobs) {
  const agents = [...jobs].filter((x) => x?.what === 'agent').map((x) => ({ job: String(x.job ?? ''), since: typeof x.since === 'number' ? x.since : null }));
  agents.sort(sentFirst);
  return new Map(agents.map((x, i) => [x.job, i + 1]));
}

/**
 * 一个子代理写成什么：起了名字的照标题（整个的，截不截由画的一方定），没起的照 `nth(N)`（「子代理 N」；N 不知道的给 `null`）
 * @param {{title?: any, job: string, session?: any, n?: number|null}} x @param {(n: number|null) => string} nth
 */
export const agentName = (x, nth) => realTitle(x.title, x.job, x.session) || nth(x.n ?? null);
