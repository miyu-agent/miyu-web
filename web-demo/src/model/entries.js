// @ts-check
//! 条目 → 正文的几种（蓝图 `web.md`「照条目画」第 2 条；核心 9-8，`view.md`「条目」）：核心算好了显示什么，这里只换成对话区画的那几种，
//! 形状和原来照事件算的一样（`ui/chat.js`、`ui/timeline.js`、`ui/said.js`、`ui/notes.js` 不用管条目是哪来的）。纯函数。
//!
//! - `user` 是你的话：`queued` 的不进正文（画在运行状态行下面），`withdrawn` 的不画；开这一轮的那一句（这一轮第一条她的条目前面最后
//!   一条你的话）记 `opens`，编辑只在它上面。带 `shell` 的是你用 `!` 跑的命令（`model/shell.js`）。
//! - `reply` 是她的回答，`open` 的照在收的画。
//! - `group` 连它的 `thought`、`tool` 是时间线的一段：收起那一行照核心给的 `summary`（界面语言是自动的照 `summary_en`）；一步的标题照
//!   `title`（`ui/steps.js` 经 `model/words.js` 的 `row`）、改了多少行照 `diff`、用时照 `took_ms`。
//! - `end` 是收尾那一行，`notice` 是不挂在她头下的一行：字由网页写，照原来的写法（`model/notes.js`）。
//! - `voice` 是她说出来的一段语音（核心 SD-1）：一个播放条，同她发的图（`media`）跟着她这一轮。
//! - `hidden` 的不画；一轮在跑、这一轮还没有她的条目的，画三个球。

import { seqOf } from '../lib/seq.js';
import { res, t } from '../util/res.js';
import { short, hitRate, seconds, hhmm } from './format.js';
import { shownOf } from './artifacts.js';
import { nestedTail } from '../lib/nested.js';
import { voiceItem } from './voice.js';
import { shellOf } from './shell.js';
import { speakerOf, pokeNote, peerNote, changeNote, modelNote, compactedNote, failureText, recapNote, compactFailedNote, workspaceNote, agentLabel } from './notes.js';
import { agentNumbers, realTitle } from '../lib/jobs.js';

/**
 * 记下的级别读成现在的两样（LV-3，2026-11-09 项目主人定：级别只剩「只读」「开放权限」）：`full` 是 `full`，别的都按只读
 * （核心 AUD-4 起不认识的级别按最严的算，`guard.md`）；没记的是 `null`。 @param {string|null|undefined} level
 */
export const levelName = (level) => (level == null ? null : level === 'full' ? 'full' : 'read_only');

/**
 * 权限级别：只读开关开着、或者级别不是 `full` 的写 `read_only`，别的是 `full`（`tui.md`「正文」第 4 条；核心 AUD-4 起不认识的级别
 * 按只读算）；没有权限这一格的照 `full`。 @param {any} p
 */
export const levelOf = (p) => (p == null ? 'full' : p.read_only || p.level !== 'full' ? 'read_only' : 'full');

// 条目编号里的序号（`lib/seq.js`）：排排着的话、回报的编号用
export { seqOf };

/** `tool` 的状态：在写参数、在跑，别的都算做完了（`status` 是哪一种） */
const RUNNING = new Set(['preparing', 'running']);

/**
 * @typedef {{parent?: string|null, dream?: boolean}} Options 这个会话是子会话的，派它的会话；
 *   是整理会话的（核心 D-2 上）：记忆模块交来的那一句、她的回答交给记忆包画（挂载位 `chat.item` 的 `dream.batch`、`dream.answer`）
 */

/**
 * 条目和会话状态 → 正文的条目、排着的话、在跑的那一轮、权限级别（同原来 `model/transcript.js` 的 `project` 交回的）。
 * @param {any[]} entries 照显示的先后
 * @param {any} status `view.status`（订阅前是 `null`）
 * @param {Options} [opts]
 */
export function itemsOf(entries, status, opts = {}) {
  const shown = entries.filter((e) => !e.hidden && !e.withdrawn);
  const byId = new Map(shown.map((e) => [e.id, e]));
  const jobs = jobsOf(entries, status);
  const items = [];
  const queued = [];
  /** 每一轮来过她的条目（不是你的话）：开轮的那一句、三个球照它 */
  const spoke = new Set();
  /** 整理会话：第几批、每一轮记忆模块交来的原文（她的回答照它把编号写成正文） */
  let batch = 0;
  /** @type {Map<number, string>} */
  const asked = new Map();
  for (const e of shown) {
    switch (e.kind) {
      case 'user': {
        // 整理会话里记忆模块交来的一批（蓝图「记忆页」第 13a 条）：收成一行，原文能点开
        if (opts.dream && e.from?.kind === 'module') {
          batch += 1;
          if (e.turn != null) asked.set(e.turn, e.text ?? '');
          items.push({ type: 'note', key: e.id, seq: seqOf(e.id), turn: e.turn ?? null, slot: 'dream.batch', batch, text: e.text ?? '' });
          break;
        }
        // 人敲 `/loop`（旧日志里还有 `/goal <目标>`）当场开的第一轮（视图带 `command`，核心 FX-15）：照人敲的那一行画成你的话（2026-11-22 项目主人）
        const typed = e.command != null && (e.from?.kind === 'module' || e.from?.kind === 'schedule');
        // 旧日志里长期目标自己开的一轮（模块 `goal`，长期目标 12-04 撤了，核心 GOAL-RM）：一行小字，英文续轮提示不露、不能点开
        // （2026-10-12 项目主人定，12-04 core1 照它要的）
        if (e.from?.kind === 'module' && e.from.id === 'goal' && !typed) {
          items.push({ type: 'note', key: e.id, seq: seqOf(e.id), turn: null, tone: 'module', mark: res.layout.note_marks.module ?? '', text: res.text.notes.continued, detail: null });
          break;
        }
        // 循环、定时任务到点交进来的那句（W-1206；2026-11-22 主人：画成用户消息的样子）：别人说的话那样的气泡，上面一行小字
        // 「◷ 循环」，字淡一档（`said.js`）；光打 `/loop` 交的出厂英文（`from.builtin`，核心 FX-15）写「由 AI 自己决定」。排着的等她听到
        // 再画（退不回去，不进排着的话）
        if (e.from?.kind === 'schedule' && !typed) {
          if (!e.queued) items.push(userItem(e.from.builtin === true ? { ...e, text: res.text.notes.builtin_words } : e, jobs, opts));
          break;
        }
        // 场所里的人戳了她一下（核心 VP-1补，W-1212）：一行灰字「名字 戳了戳你后缀」，不画空气泡；排着的等她听到再画
        if (e.poke === true) {
          if (!e.queued) items.push({ ...pokeNote(e), seq: seqOf(e.id) });
          break;
        }
        const item = userItem(typed ? { ...e, from: null } : e, jobs, opts);
        // 排着的记下是不是你发的：别处来的照样画在排着的那几行，但点不撤回、`/undo` 不撤它（WD-2，照 LiteMiyu）
        if (e.queued) queued.push({ ...item, own: !e.from || typed });
        else items.push(item);
        break;
      }
      case 'reply':
        spoke.add(e.turn);
        // 整理会话里她的回答（一段 JSON）：写成一条条决定，原文能点开
        if (opts.dream) {
          items.push({ type: 'note', key: e.id, turn: e.turn ?? null, slot: 'dream.answer', text: e.text ?? '', streaming: !!e.open, request: asked.get(e.turn) ?? '' });
          break;
        }
        // 这一轮是哪个人格回的（核心 70d6ff7d，无人格是 `null`）：她那一块的头照它画；老核心没有这一格的不带
        items.push({ type: 'reply', key: e.id, turn: e.turn ?? null, text: e.text ?? '', streaming: !!e.open, ...('persona' in e ? { persona: e.persona ?? null } : {}) });
        break;
      case 'media': {
        // 她发出去的一张图（核心 X-19）：跟着她这一轮画在正文里，和回答的字一样（2026-10-16 项目主人定）
        const item = mediaItem(e);
        if (!item) break;
        spoke.add(e.turn);
        items.push(item);
        break;
      }
      case 'voice': {
        // 她说出来的一段语音（核心 SD-1，W-1212）：一个播放条，跟着她这一轮画在正文里，同她发的图
        const item = voiceItem(e);
        if (!item) break;
        spoke.add(e.turn);
        items.push(item);
        break;
      }
      case 'group':
        spoke.add(e.turn);
        items.push(segmentOf(e, byId, jobs), ...cancelledApprovals(e, byId), ...shownItems(e, byId));
        break;
      case 'end':
        items.push(endItem(e, status));
        break;
      case 'notice': {
        const note = noticeItem(e, jobs);
        if (note) items.push(note);
        break;
      }
      default:
        // `thought`、`tool` 跟着它的那一段画
        break;
    }
  }
  markOpeners(items);
  const level = status?.permission ? levelOf(status.permission) : items.findLast((it) => it.type === 'user')?.level ?? 'full';
  const busy = status && status.state && status.state !== 'idle';
  const turn = busy ? currentTurn(shown) : null;
  // 在压缩的不画：压缩的进度那一行已经说着在做什么（2026-10-10 项目主人：手动压缩时进度条上面多一个头像和三个球）
  const compacting = status?.doing?.what === 'compacting';
  if (busy && turn != null && !spoke.has(turn) && !compacting) items.push({ type: 'waiting', key: `w${turn}`, turn });
  return {
    items,
    queued,
    running: busy ? { turn, start: status.since ? Date.parse(status.since) : Date.now(), level } : null,
    level,
  };
}

/**
 * 她发出去的一张图：图照附件那一格（`blob`、媒体类型、宽高一定有）；`alt` 一句描述，`sticker` 是表情包。没有 `blob` 的不画。
 * @param {any} e
 */
function mediaItem(e) {
  const a = e.image;
  if (!a || typeof a.blob !== 'string' || !a.blob) return null;
  return {
    type: 'media',
    key: e.id,
    turn: e.turn ?? null,
    image: { blob: a.blob, media_type: a.media_type ?? 'image/png', width: a.width ?? null, height: a.height ?? null, name: a.name ?? null },
    alt: typeof e.alt === 'string' && e.alt ? e.alt : null,
    sticker: !!e.sticker,
  };
}

/**
 * 这一段里她 `show` 过的（核心 D-5）：一样一条，接在这一段后面、画在正文里（2026-10-17 项目主人定：和她发的图一样）。图片画缩略图，
 * 别的画一张卡片；没展示成的那一步照出错画，这里不出。
 * @param {any} g @param {Map<string, any>} byId
 */
function shownItems(g, byId) {
  return (g.steps ?? []).map((/** @type {string} */ id) => shownOf(byId.get(id))).filter(Boolean)
    .map((/** @type {any} */ s) => ({ type: 'shown', key: `${s.id}.shown`, turn: s.turn, shown: s }));
}

/** 在跑的那一轮：最后一条带 `turn`、这一轮还没有 `end` 的。 @param {any[]} entries */
function currentTurn(entries) {
  const ended = new Set(entries.filter((e) => e.kind === 'end').map((e) => e.turn));
  for (let i = entries.length - 1; i >= 0; i--) {
    const n = entries[i].turn;
    if (n != null) return ended.has(n) ? null : n;
  }
  return null;
}

/**
 * 派出去的任务：编号 → 种类、标题、子会话、命令（你的话是子代理说的照它写是谁；回报那一行写标题）。照会话状态的 `jobs`，再补上条目里
 * 派它的那一步（`tool` 的 `job`、标题的 `object`）。
 * @param {any[]} entries @param {any} status
 */
function jobsOf(entries, status) {
  /** @type {Map<string, {what: string, title: string, session: string|null, command: string|null, since: number|null, n: number|null}>} */
  const jobs = new Map();
  for (const j of status?.jobs ?? []) {
    const since = j.started ? Date.parse(j.started) : null;
    jobs.set(j.job, { what: j.what, title: j.title ?? '', session: j.session ?? null, command: j.command ?? null, since: Number.isFinite(since) ? since : null, n: null });
  }
  // 子代理是这个会话第几个派出去的（没起名字的写「子代理 N」，同右栏、子代理图，`lib/jobs.js` 的 `agentNumbers`）：只数任务表里的，
  // 同右栏那几张卡数的一样；只在条目里见到的不知道是第几个（写「子代理」）
  const nums = agentNumbers([...jobs].map(([job, j]) => ({ ...j, job })));
  for (const [job, j] of jobs) j.n = nums.get(job) ?? null;
  for (const e of entries) {
    if (e.kind === 'tool' && e.job && !jobs.has(e.job)) jobs.set(e.job, { what: e.name === 'subagent' ? 'agent' : 'command', title: e.title?.object ?? '', session: null, command: null, since: null, n: null });
  }
  return jobs;
}

/** @param {any} e @param {Map<string, any>} jobs @param {Options} opts */
function userItem(e, jobs, opts) {
  const speaker = e.from ? speakerOf(e.from, jobs, opts.parent ?? null) : { kind: 'person', name: '' };
  return {
    type: 'user',
    key: e.id,
    seq: seqOf(e.id),
    turn: e.turn ?? null,
    text: e.text ?? '',
    // 只给路径的（核心 AT-1：没有 `blob`，带 `path_only`）另带路径、大小；有内容的知道原来路径的也带上（放回输入框时照带）
    attachments: (e.attachments ?? []).map((/** @type {any} */ a) => ({
      kind: a.kind, blob: a.blob, media_type: a.media_type, width: a.width ?? null, height: a.height ?? null, name: a.name ?? null,
      ...(typeof a.path === 'string' && a.path ? { path: a.path } : {}),
      ...(a.path_only === true || (!a.blob && typeof a.path === 'string') ? { path_only: true, size: typeof a.size === 'number' ? a.size : null } : {}),
    })),
    // 场所消息带的、没下载进来的图片表情视频（核心 FX-16 `media`）：画成「[图片]」这样的字；`name` 不可信，只当字画
    media: (Array.isArray(e.media) ? e.media : []).filter((/** @type {any} */ m) => typeof m?.kind === 'string').map(mediaTag),
    // 叫了 AI 的那一条（核心 FX-16 `trigger`）：群里只把它画成气泡，一起收进这一轮的旁听收起来（`overheard.js`）
    trigger: e.trigger === true,
    speaker,
    opens: false,
    level: levelName(e.level),
    // 人用 `!` 跑的命令（核心 SH-1，视图的 `shell`）：`text` 是那一行命令；跑着是 `running`，跑完带退出码、输出、用时（`model/shell.js`，
    // 2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」）；不是跑命令的是 `null`
    shell: shellOf(e.shell),
  };
}

/**
 * 群里的话带的一样没下载进来的东西写成什么：「[图片]」「[表情：狗头]」，跟平台上原来的写法一样。表情、文件带上名字（表情的字、文件名），
 * 图片视频语音的文件名是一串乱码，不写；名字不可信，界面只当字放进去。认不得的种类照文件写。
 * @param {{kind: string, name?: unknown}} m @returns {string}
 */
export function mediaTag(m) {
  const words = res.text.said.media;
  const kind = words[m.kind] ?? words.file;
  const named = typeof m.name === 'string' && m.name && (m.kind === 'sticker' || m.kind === 'file');
  return named ? t('said.media_named', { kind, name: m.name }) : t('said.media_tag', { kind });
}

/** 开这一轮的那一句：每一轮第一条不是你的话的条目前面，最后一条这一轮的你的话。 @param {any[]} items */
function markOpeners(items) {
  /** @type {Map<number, any>} */
  const last = new Map();
  const done = new Set();
  for (const it of items) {
    if (it.turn == null || done.has(it.turn)) continue;
    if (it.type === 'user') last.set(it.turn, it);
    else {
      done.add(it.turn);
      const opener = last.get(it.turn);
      if (opener) opener.opens = true;
    }
  }
  for (const [turn, it] of last) if (!done.has(turn)) it.opens = true;
}

/**
 * 时间线的一段：照它的 `steps` 找出每一步（`thought`、`tool`），换成 `ui/steps.js` 画的那一种；收起那一行照核心给的。
 * @param {any} g @param {Map<string, any>} byId
 */
function segmentOf(g, byId, jobs = null) {
  const en = res.language?.summary === 'en';
  const parts = (en ? g.summary_en : g.summary) ?? g.summary ?? [];
  return {
    type: 'steps',
    key: g.id,
    turn: g.turn ?? null,
    finished: !g.open,
    steps: (g.steps ?? []).map((/** @type {string} */ id) => byId.get(id)).filter(Boolean).map((/** @type {any} */ e) => stepOf(e, jobs)),
    summary: { failed: !!g.failed, spans: parts.map((/** @type {any} */ p) => ({ text: p.text, tone: p.tone ?? 'base' })) },
  };
}

/**
 * 一步：思考、工具。`jobs` 给了的，派子代理那一步带上它是这个会话第几个派出去的子代理（`agentN`，没起名字的写「子代理 N」，同右栏）
 * @param {any} e @param {Map<string, {n?: number|null}>|null} [jobs]
 */
export function stepOf(e, jobs = null) {
  const start = e.at ? Date.parse(e.at) : null;
  if (e.kind === 'thought') {
    const end = !e.open && start != null && e.took_ms != null ? start + e.took_ms : null;
    return { key: e.id, kind: 'thought', text: e.text ?? '', state: e.open ? 'thinking' : 'done', start, end };
  }
  const done = !RUNNING.has(e.state);
  let parsed = null;
  try {
    // 读、写、改文件的参数不是标准写法的（`path`、`oldText` 这些别名，顶层直接写一处，`edits` 写成一个对象），核心另给一格整理过的
    // `standard_args`（核心 ED-3）：差异、合计、侧栏、标题里的路径照它算；给人看的参数原文照旧是 `args`
    const raw = e.standard_args ?? e.args;
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    // 还在写的参数读不全：照原文
  }
  return {
    key: e.id,
    kind: 'tool',
    name: e.name ?? '',
    args: e.args ?? '',
    parsed,
    state: done ? 'done' : e.state,
    status: done ? e.state : null,
    output: '',
    said: null,
    callId: e.call ?? null,
    start,
    end: done && start != null && e.took_ms != null ? start + e.took_ms : null,
    duration: done ? e.took_ms ?? null : null,
    job: e.job ?? null,
    toTitle: e.to_title ?? null,
    // 核心给的（9-8）：标题那一句、改了多少行、结果里的图、确认、改了哪些文件（三补，`action` 是 `created`、`changed`、`trashed`）
    title: e.title ?? null,
    lines: e.diff ?? null,
    images: e.images ?? [],
    approval: e.approval ?? null,
    files: e.files ?? [],
    // 给人看的结构化结果（核心 10-17：翻记忆、查知识库、读文档；老日志、出错的没有）
    detail: e.detail && typeof e.detail === 'object' ? e.detail : null,
    // 脚本里经 `miyu call` 调的工具（核心 M-5 上）：个数和最近一个，点开照 `view.detail` 要整份
    nested: e.nested && typeof e.nested === 'object' ? e.nested : null,
    // 执行中的进度（核心 X-45 补：脚本印的 `miyu-progress: ` 整行，核心切好、去了前缀，取最新一条）：在跑的才有，结果来了核心就不带
    progress: e.state === 'running' && typeof e.progress === 'string' && e.progress.trim() ? e.progress.trim() : null,
    // 读的是技能的 SKILL.md（视图条目的 `skill`，`{name, title}`）：那一行写「使用技能 · 显示名」
    skill: e.skill && typeof e.skill.name === 'string' ? { name: e.skill.name, title: typeof e.skill.title === 'string' && e.skill.title ? e.skill.title : e.skill.name } : null,
    ...(e.name === 'subagent' && e.job && jobs?.get(e.job)?.n != null ? { agentN: jobs.get(e.job)?.n } : {}),
  };
}

/** 图标和它后面的空照 `layout.json`；没记着级别的用 `✻`（`tui.md`「正文」第 4 条）。 @param {string|null} level */
function icon(level) {
  const l = res.layout;
  const mark = level ? l.level_icons[level] : null;
  return mark ? mark + (l.done_gap[level ?? ''] ?? '') : l.done_icon;
}

/**
 * 收尾那一行：照常结束的写时刻、端点/模型、用时、本轮用量；打断、出错、别的原因各一种写法（同原来的 `doneItem`）。
 * @param {any} e @param {any} status
 */
function endItem(e, status) {
  const level = levelName(e.level);
  const base = { type: 'done', key: e.id, turn: e.turn ?? null, level, tone: 'dim' };
  const reason = e.reason;
  if (reason === 'interrupted') {
    // 打断的那一轮还有在跑的后台任务：后面接一句「后台仍有 N 个任务在运行」
    const jobs = (status?.jobs ?? []).filter((/** @type {any} */ j) => j.state === 'running').length;
    return { ...base, text: icon(level) + t('interrupted'), interrupted: true, jobs };
  }
  if (reason === 'error') return { ...base, tone: 'error', text: t('failed', { message: failureText(e.error ?? { class: 'other', message: '' }) }) };
  if (reason !== 'completed') {
    const said = res.text.turn_end?.[reason];
    return { ...base, text: said ? icon(level) + said : reason };
  }
  // 没带模型的（整理会话这类，核心没给）不写「供应商/模型」那一截
  const by = e.model || e.endpoint;
  const head = by
    ? t('done', { time: hhmm(e.at), endpoint: e.endpoint ?? '', model: e.model ?? '', elapsed: seconds(e.took_ms ?? 0) })
    : t('done_bare', { time: hhmm(e.at), elapsed: seconds(e.took_ms ?? 0) });
  const lead = icon(level);
  const usage = usageText(e.usage);
  const text = lead + head + usage + speedText(e.speed);
  // 窄屏一行放不下时的短写法（2026-11-03 项目主人，W-1082）：先去掉出字速度，再去掉用时；和前一种一样的不列
  const brief = by ? t('done_short', { time: hhmm(e.at), endpoint: e.endpoint ?? '', model: e.model ?? '' }) : hhmm(e.at);
  const shorter = [lead + head + usage, lead + brief + usage].filter((s, i, all) => s !== text && s !== all[i - 1]);
  return { ...base, text, shorter };
}

/**
 * 一行放得下的那种写法（收尾那一行在窄屏上，W-1082）：照先后挑第一个 `fits` 的；都放不下的交最后一个（再由 CSS 截掉加 `…`）。
 * @param {string[]} texts 从全到短 @param {(text: string) => boolean} fits @returns {string}
 */
export function fitText(texts, fits) {
  return texts.find(fits) ?? texts.at(-1) ?? '';
}

/**
 * 这一轮的出字速度（核心 SP-1：轮的结束条目的 `speed: {output, ms}`，各次主请求的输出、首字到结束的毫秒加起来）：写整数 `tok/s`，接在用时后面；
 * 没有这一格（旧核心）、`ms` 是 0 的不写（2026-10-26 项目主人：从框下面那一行挪过来）。 @param {any} s
 */
export function speedText(s) {
  if (!s || !(s.output > 0) || !(s.ms > 0)) return '';
  return t('done_speed', { rate: Math.round((s.output * 1000) / s.ms) });
}

/** 本轮用量：输入加输出，括号里是命中率；没有的不写。 @param {any} u */
function usageText(u) {
  if (!u) return '';
  const input = (u.uncached ?? 0) + (u.cache_read ?? 0) + (u.cache_write ?? 0);
  return input === 0 ? '' : t('done_usage', { tokens: short(input + (u.output ?? 0)), percent: hitRate(u.cache_read ?? 0, input) });
}

/**
 * 旁白 → 不挂在她头下的一行（字照原来 `model/notes.js` 的写法）。撤销那一条不画（撤掉的条目本来就藏起了，提示在输入框上面）。
 * @param {any} e @param {Map<string, any>} jobs
 */
function noticeItem(e, jobs) {
  const seq = seqOf(e.id);
  const event = (/** @type {string} */ kind, /** @type {any} */ body) => ({ seq, kind, at: e.at, turn: e.turn ?? null, body });
  const keyed = (/** @type {any} */ note) => (note ? { ...note, key: e.id } : null);
  switch (e.what) {
    case 'compaction':
      if (e.state === 'failed') return keyed(compactFailedNote(event('model.called', { error: e.error ?? {} })));
      if (e.state === 'running') return null;
      // 提前在后台压好、直接换上的（核心 6-11 三补的 `prepared`）：正文里不画，起压那一刻已经弹过「已触发上下文压缩」（2026-10-10 项目主人）
      if (e.prepared) return null;
      return keyed(withTurnUsage(compactedNote(event('context.compacted', { trigger: e.trigger, instructions: e.instructions, truncated: e.truncated }), e.before != null ? { before: e.before, after: e.after } : null), e, true));
    case 'cleared':
      return keyed(compactedNote(event('context.compacted', { trigger: 'clear' })));
    case 'job':
      return jobNote(e, jobs);
    case 'lines':
      return linesNote(e, jobs);
    case 'recap':
      return keyed({ ...recapNote(event('session.recapped', { text: e.text ?? '' })), covers: e.covers ?? null });
    case 'model':
      if (e.why === 'failover') return keyed(changeNote({ ...event('model.changed', { endpoint: e.endpoint, model: e.model }), local: 0 }));
      if (e.why === 'replaced') {
        const from = [e.from?.endpoint, e.from?.model].filter(Boolean).join('/');
        const to = [e.endpoint, e.model].filter(Boolean).join('/');
        return keyed(modelNote(event('session.policy_changed', { replaced: from, model: to })));
      }
      return null;
    case 'workspace':
      return keyed(workspaceNote(event('session.workspace_changed', { cwd: e.cwd })));
    case 'peer':
      return keyed(peerNote(event('peer.idle', { session: e.session, reason: e.reason, status: e.status })));
    case 'answered':
      return answeredNote(e);
    case 'retitle_failed':
      // 人要的重起标题没起成（核心 TT-3，2026-11-13：超时、出错、模型回工具调用或空字），标题没变：红点一行，字照核心写好的
      // （「更改标题失败」），后面接那一次的错。只在视图流里有，刷新就没了
      return keyed({ type: 'note', seq, turn: null, tone: 'failed', mark: res.layout.note_marks.failed,
        text: e.error ? `${e.text ?? ''} · ${failureText(e.error)}` : String(e.text ?? ''), detail: null });
    default:
      // `reverted`（撤销：提示在输入框上面）、`paused`（暂停了自动压缩：原来也不画）这些不画
      return null;
  }
}

/** 手动压缩那一行接上用时、用量（核心把那一轮的接在这一条上）。 @param {any} note @param {any} e @param {boolean} manual */
function withTurnUsage(note, e, manual) {
  if (!note || !manual || e.trigger !== 'manual' || e.took_ms == null) return note;
  return { ...note, text: `${note.text} · ${seconds(e.took_ms)}${usageText(e.usage)}` };
}

/**
 * 后台任务了结的那一行：命令完成绿点、失败红点，停了的暗点；点开看命令和输出（后台命令）、报告（子代理）。
 * @param {any} e @param {Map<string, any>} jobs
 */
function jobNote(e, jobs) {
  const what = e.job_kind === 'agent' ? 'agent' : 'command';
  const job = jobs.get(e.job);
  // 子代理照共用的名字规则（没起名字的写「子代理 N」，同左栏、右栏；2026-12-07 网页验收）
  const title = what === 'agent'
    ? agentLabel({ title: realTitle(e.title, e.job, job?.session) || job?.title, job: String(e.job ?? ''), session: job?.session, n: job?.n })
    : e.title ?? job?.title ?? e.job;
  const marks = res.layout.note_marks;
  const texts = res.text.notes[what];
  let tone = 'stopped';
  let text;
  if (e.mark === 'done') {
    tone = 'good';
    // 后台命令完成的接用时（核心 9-8 三补起旁白带 `took_ms`）
    text = t(`notes.${what}.done`, { title }) + (what === 'command' && e.took_ms != null ? ` · ${seconds(e.took_ms)}` : '');
  } else if (e.mark === 'failed') {
    tone = 'error';
    text = e.signal != null ? t(`notes.${what}.signal`, { title, signal: e.signal }) : e.exit_code != null ? t(`notes.${what}.failed`, { title, code: e.exit_code }) : t('notes.command.failed_plain', { title });
  } else if (texts[e.reason]) text = t(`notes.${what}.${e.reason}`, { title });
  else text = t(`notes.${what}.stopped`, { title });
  // 脚本里调过工具的后台命令（核心 M-5 上，旁白带最后那一份）：后面接 `#12 翻记忆`
  const tail = what === 'command' ? nestedTail(e.nested) : null;
  if (tail) text += ` · ${tail.text}`;
  // 子代理的报告是空的（只有空白的也算）：这一行不能点开，没有空的那一块（2026-10-23 项目主人）
  const report = typeof e.report === 'string' ? e.report.trim() : '';
  const detail = what === 'agent'
    ? (report ? { kind: 'text', text: e.report, truncated: false } : null)
    : { kind: 'output', command: e.command ?? jobs.get(e.job)?.command ?? null, hash: e.output?.blob ?? null, chars: e.output?.chars ?? null,
      job: e.job ?? null, nested: !!e.nested?.count };
  return { type: 'note', key: e.id, seq: seqOf(e.id), turn: null, tone, mark: marks[tone] ?? '', text, detail };
}

/**
 * 监视着的后台命令出了一批行（核心 MN-1，`what: "lines"`，W-1093）：一行「后台命令有新输出 · 标题 · N 行」，空心的点（命令还在跑，
 * 不是了结）；点开看命令和这一批的字（旁白里带着全文，最多 4000 个字，截过的中间核心写了一行省了多少），不用另取。
 * @param {any} e @param {Map<string, any>} jobs
 */
function linesNote(e, jobs) {
  const title = e.title ?? jobs.get(e.job)?.title ?? e.job;
  const text = t('notes.command.lines', { title, lines: e.lines ?? 0 });
  const detail = { kind: 'output', command: e.command ?? jobs.get(e.job)?.command ?? null, hash: null, chars: null, job: e.job ?? null, nested: false, text: String(e.text ?? '') };
  return { type: 'note', key: e.id, seq: seqOf(e.id), turn: null, tone: 'lines', mark: res.layout.note_marks.lines ?? '', text, detail };
}

/**
 * 这一段里要人确认、没定就取消了的（两下 Esc、打断，这一轮结束时还没结果的也记 `cancelled`）：每一步一行「批准已取消」，交给软件包
 * `asking` 画（同了结以后留下的，蓝图「确认和提问」第 6 条）。确认记在那一步的 `approval` 上（核心 view.md），定了的有 `decision`。
 * @param {any} g @param {Map<string, any>} byId
 */
function cancelledApprovals(g, byId) {
  return (g.steps ?? []).map((/** @type {string} */ id) => byId.get(id))
    .filter((e) => e?.kind === 'tool' && e.approval && !e.approval.decision && (e.state === 'cancelled' || e.state === 'skipped'))
    .map((e) => {
      const seq = seqOf(e.id);
      const asked = { seq, kind: 'tool.approval_requested', at: e.at, body: { call_id: e.call ?? e.id, name: e.name, ...e.approval } };
      const event = { seq, kind: 'tool.result', at: e.at, body: { call_id: e.call ?? e.id, status: e.state } };
      return { type: 'note', key: `${e.id}.cancelled`, seq, turn: e.turn ?? null, slot: 'asking', event, asked };
    });
}

/**
 * 一组题答了：交给软件包 `asking` 画（挂载位 `chat.item`），带上问的那一组、答的（同原来的 `question.asked`、`question.answered`）。
 * @param {any} e
 */
function answeredNote(e) {
  const seq = seqOf(e.id);
  const asked = { seq, kind: 'question.asked', at: e.at, body: { call_id: e.id, questions: e.questions ?? [] } };
  const event = { seq, kind: 'question.answered', at: e.at, by: e.by ?? null, body: { call_id: e.id, answers: e.answers ?? [], by: e.by ?? null } };
  return { type: 'note', key: e.id, seq, turn: e.turn ?? null, slot: 'asking', event, asked };
}

