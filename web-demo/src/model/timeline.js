// @ts-check
//! 时间线的段和步（蓝图 `web.md`「时间线的数」，照 TUI 演示的 `transcript/steps.rs`）：她开口之前的一串步骤，思考、调工具。
//! 段和步照核心的条目拼（`model/entries.js` 的 `segmentOf`、`stepOf`，核心 9-8）；这里是它们的形状和画的时候要问的。

/**
 * @typedef {{key: string, kind: 'thought', text: string, state: 'thinking'|'done', start: number|null, end: number|null, summary?: boolean}} Thought
 * @typedef {{key: string, kind: 'tool', name: string, args: string, parsed: any, state: 'preparing'|'running'|'done',
 *   status: string|null, output: string, said: {key: string, fields: Record<string, string>}|null, callId: string|null,
 *   start: number|null, end: number|null, duration: number|null, job?: string|null, toTitle?: string|null,
 *   title?: {name: string, object?: string, said?: string}|null, lines?: {added: number, removed: number}|null, images?: any[], approval?: any,
 *   files?: {path: string, action: 'created'|'changed'|'trashed'}[], skill?: {name: string, title: string}|null, detail?: any,
 *   nested?: {count: number, last: any}|null, agentN?: number}} Tool
 *   `duration` 是这一步的用时（执行命令写在名字后面）；`job` 是派出去的任务的编号（派子代理那一行写它）；`toTitle` 是留言发给的那个子代理的
 *   标题（点开写在「发给」里；找不到的是 `null`）；`title`、`lines`、`images`、`approval`、`files` 是核心给的标题那一句、改了多少行、
 *   结果里的图、确认、改了哪些文件；`detail` 是给人看的结构化结果（翻记忆、查知识库、读文档）；`nested` 是脚本里经 `miyu call` 调的工具
 *   （核心 M-5 上：个数和最近一个）；`agentN` 是派子代理那一步派出去的是这个会话第几个子代理（没起名字的写「子代理 N」）
 * @typedef {Thought|Tool} Step
 * @typedef {{type: 'steps', key: string, turn: number|null, finished: boolean, steps: Step[], summary?: {failed: boolean, spans: {text: string, tone: string}[]}}} Segment
 *   `summary` 是收起那一行（核心给的）
 */

/**
 * 在转圈的那一步（`tui.md`「时间线」第 19 条）：她还在写的（思考中、准备……）是最后那一步；都写完了，是最前面那个
 * 没结果的（核心不报哪一个开始跑了，排在前面的就是在跑的那个）。都有结果了是 `null`。
 * @param {Segment} segment
 */
export function active(segment) {
  const last = segment.steps.at(-1);
  if (last && (last.state === 'thinking' || last.state === 'preparing')) return segment.steps.length - 1;
  const i = segment.steps.findIndex((s) => s.state !== 'done');
  return i < 0 ? null : i;
}

/**
 * 一段展不展开（蓝图「时间线」）：人点过收起那一行的照人（`open`）；没点过的，段里人点开、收起过哪一步（`touched`）就不再自动收起，
 * 一直开着等人自己收（2026-12-11 主人：运行中点开了一步，她一开口整段收起，看着看着突然没了）；都没碰过的照「进行中展开、做完收起」
 * （设置 `fold` 关了的不收）。一行的写法（`line`，照 LiteMiyu 安卓 12-05）：没碰过的进行中也收着，只画正在做的那一步那一行。
 * @param {{open: boolean|null, touched: boolean, finished: boolean, fold: boolean, line?: boolean}} o
 */
export function segmentExpanded(o) {
  return o.open ?? (o.touched || (!o.line && !o.finished) || !o.fold);
}

/**
 * 收着、进行中的一段那一行写哪一步（照 LiteMiyu 安卓 `headStep`）：还没做完的里最晚开始的（排在最后的那个）；都做完了（两步之间的
 * 空当）留着最后那一步，不闪成空的。没有步的是 `null`。
 * @param {Segment} segment
 * @returns {number|null}
 */
export function headStep(segment) {
  const steps = segment.steps;
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i].state !== 'done') return i;
  return steps.length ? steps.length - 1 : null;
}
