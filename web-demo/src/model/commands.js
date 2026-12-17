// @ts-check
//! 斜杠命令怎么认、怎么筛（蓝图 `web.md`「斜杠命令」「命令列表」，规矩照 `tui.md`「斜杠命令列表」，做法照 TUI 演示的
//! `commands.rs`、`menu.rs`）。纯的；清单在 `resources/commands.json`，加命令只登记。
//!
//! - 像不像命令：`/` 开头，后面像个命令名（英文字母打头，只有英文字母、数字、`-`、`_`；刚打一个 `/` 也算）。
//!   `/你吃了吗`、路径 `/home/…` 不算，照普通的话发。
//! - 列表：没有空白时开；边打边筛，名字（或别名）开头的排前面、含着的排后面；`Esc` 关掉以后字变了才再开。
//! - 回车：`/名字` 是命令；带参数的命令名字后面空一格接着的字是参数；列表里没有的名字（带不带字）是 `unlisted`：开着的会话里
//!   交核心认（`command.catalog` 第 2 条：菜单里没有的头照样交 `command.run`，照拒绝的 `data.why` 说），核心不认的、带着字的
//!   照普通的话发；空会话里带字的是一句话，不带的弹「命令不存在」。

import { seqOf } from './entries.js';

/**
 * @typedef {{form: string, summary: string}} Usage 一种写法（核心 O-6 四补的 `usage`）：`/loop stop`，和它的一句说明
 * @typedef {{name: string, aliases?: string[], summary: string, run: string, args?: boolean, argument?: string, usage?: Usage[], later?: boolean, session?: boolean}} Spec
 *   一条命令：名字（不带 `/`）、别名、列表里的说明、做什么（`ui/commands.js` 照它找处理）、名字后面能不能接参数、参数的提示（核心的命令带）；
 *   有几种写法的（核心给的 `usage`）帮助里一行一种（菜单照 shell 的语法提要一条一行，`argument` 写几种）；`later` 是空会话里列着的核心的命令（要造好的会话才能执行）
 */

/**
 * 核心认的斜杠命令（`command.catalog`，核心 O-6 补）写成网页的命令：做法是交给核心（`command.run`），带参数的照它的提示。
 * 能点名用的技能（核心 PT-2下：`skill: true`）名字后面都能接字，交给技能当参数。
 * @param {{name: string, aliases?: string[], summary?: string, argument?: string, skill?: boolean}[]} catalog @returns {Spec[]}
 */
export function coreSpecs(catalog) {
  return (catalog ?? []).map((c) => {
    const usage = (Array.isArray(c.usage) ? c.usage : []).filter((u) => u && typeof u.form === 'string' && u.form.startsWith(`/${c.name}`))
      .map((u) => ({ form: u.form, summary: typeof u.summary === 'string' ? u.summary : '' }));
    return { name: c.name, aliases: c.aliases ?? [], summary: c.summary ?? '', run: 'core', args: !!c.argument || usage.length > 1 || c.skill === true, ...(c.argument ? { argument: c.argument } : {}), ...(usage.length ? { usage } : {}) };
  });
}

/**
 * 网页自己的（出厂的、软件包登记的）在前，核心的接在后面；核心的名字、别名和网页的撞了的不要（网页的那条做得更多：空会话里怎么说、
 * 回执怎么画），核心新加的命令网页不用改就有。网页自己的、核心清单也列了同名的（`/stop`、`/clear`……）：做法照网页的，说明、
 * 参数提示、几种写法照核心那条（2026-11-13 主人验收 1113：`/stop` 写的还是头自己那句旧说明，核心 11-09 早改了）。
 * @param {Spec[]} local @param {Spec[]} core @returns {Spec[]}
 */
export function mergeSpecs(local, core) {
  const byName = new Map(core.map((s) => [s.name, s]));
  const own = local.map((s) => {
    const c = byName.get(s.name);
    if (!c) return s;
    return { ...s, ...(c.summary ? { summary: c.summary } : {}), ...(c.argument ? { argument: c.argument } : {}), ...(c.usage?.length ? { usage: c.usage } : {}) };
  });
  const taken = new Set(local.flatMap((s) => [s.name, ...(s.aliases ?? [])]));
  return [...own, ...core.filter((s) => ![s.name, ...(s.aliases ?? [])].some((n) => taken.has(n)))];
}
/**
 * 平台会话（软件包列出的场所会话，会话表那一项带 `listed_by`）里网页自己的命令列哪些（2026-12-17 主人定，直播线报的：打 `/` 列了 32 条，
 * 核心给这个会话的只有 6 条）：不碰这个会话的照列（`/new`、`/help`……）；碰这个会话的（规格带 `session`：`/undo`、`/edit`……）只在核心给这个
 * 会话的目录里有同名（或别名）时列，没有的打了照旧交核心、照拒绝的话说。不是平台会话的照旧全列。
 * @param {Spec[]} local @param {Spec[]} core 核心给这个会话的（`command.catalog {session}`） @param {boolean} venue
 * @returns {Spec[]}
 */
export function forVenue(local, core, venue) {
  if (!venue) return local;
  const known = new Set(core.flatMap((s) => [s.name, ...(s.aliases ?? [])]));
  return local.filter((s) => !s.session || known.has(s.name));
}

/**
 * @typedef {{kind: 'command', spec: Spec, words: string|null}|{kind: 'unlisted', name: string, words: string|null, opens?: boolean}|{kind: 'unknown'}|{kind: 'later', name: string, words: string|null}|{kind: 'needs_words', spec: Spec}|{kind: 'empty_fixed', spec: Spec}|{kind: 'talk'}} Line
 *   回车时框里那一行是什么（`later`：空会话里打了核心的命令；`unlisted`：列表里没有的名字，`words` 是后面的字，没写的是 `null`；
 *   `needs_words`：空会话里打了开会话的命令（`/loop`）没写字；`empty_fixed`：空会话里打了它的一种固定写法（`/loop off`））
 */

/**
 * 框里的字像不像命令：像的交回命令名（刚打一个 `/` 的是空的），不像的是 `null`。名字要紧挨着 `/`。MCP 服务的提示词做成的命令
 * 名字是 `<服务名>:<提示词名>`（核心 X-39，`/github:review-pr 123`），中间可以有一个 `:`；正在打的 `/github:` 也算。
 */
export function typed(value) {
  if (!value.startsWith('/')) return null;
  const name = value.slice(1).split(/\s/u, 1)[0];
  return /^([A-Za-z][A-Za-z0-9_-]*(:[A-Za-z0-9_-]*)?)?$/.test(name) ? name : null;
}

/** 列表要不要开、照什么筛：像命令名，名字后面还没打空白（打了空白是在写参数，名字已经打全了）。 */
export function menuTyped(value) {
  const name = typed(value);
  if (name == null) return null;
  return value.length === 1 + name.length ? name : null;
}

/** 照打的字筛：名字或别名以它开头的排前面，含着它的排后面，各照清单的先后；不分大小写。 */
export function filter(list, name) {
  const want = name.toLowerCase();
  const starts = [];
  const contains = [];
  for (const spec of list) {
    const names = [spec.name, ...(spec.aliases ?? [])];
    if (names.some((n) => n.startsWith(want))) starts.push(spec);
    else if (names.some((n) => n.includes(want))) contains.push(spec);
  }
  return [...starts, ...contains];
}

/** 名字或别名正好是 `name` 的那一条；没有是 `null`。 */
export function find(list, name) {
  return list.find((s) => s.name === name || (s.aliases ?? []).includes(name)) ?? null;
}

/**
 * 回车时这一行是什么：`later` 是核心认、要造好的会话才能用的命令名和别名（小写；空会话里不列，打了也不当话发，提示开了会话才能用）；
 * 其中 `opens` 里的（`commands.json` 的 `opens_session`：`/loop`）后面带着字的交外面先开会话（`unlisted`）；`nones` 里的（`commands.json`
 * 的 `empty_none`：`/todo`、`/loop`）不带字的、固定写法照核心「没有」的那一句（`empty_fixed`）。
 * @param {Spec[]} list
 * @param {string} value 框里的字
 * @param {Set<string>} [later]
 * @param {Set<string>} [opens]
 * @param {Set<string>} [nones]
 * @returns {Line}
 */
export function read(list, value, later = new Set(), opens = new Set(), nones = new Set()) {
  const name = typed(value);
  // `:` 结尾的（`/github:` 还没打完）回车时照样算命令，交核心说「命令不存在」，同终端：打一半的命令误当话发给她更糟（2026-10-21 核心定）
  if (name == null) return { kind: 'talk' };
  const words = value.slice(1 + name.length).trim();
  const spec = find(list, name);
  // 空会话里列着的核心的命令（2026-10-17 项目主人：新会话里打 / 要弹出来）：带着字、开会话的（`/loop <话>`）先开会话再交核心；
  // 正好是一种固定写法的（`/loop off`，核心的 `usage` 里有、不带占位）和别的一样提示开了会话才能用，不为它白开一个会话
  // 开会话的（`/loop`）没写字的提示写上内容（2026-10-17 项目主人：原来提示需要先开始会话），它的固定写法照核心「没有」的那一句，
  // 都不开会话；`/todo`、`/todo clear`（核心 D-3 再补）还没有会话就还没有待办，一样照核心「无待办。」
  if (spec?.later) {
    const opening = opens.has(spec.name.toLowerCase());
    const fixed = words && (spec.usage ?? []).some((u) => u.form === `/${spec.name} ${words}`);
    if (opening && !words) return { kind: 'needs_words', spec };
    if (nones.has(spec.name.toLowerCase()) && (!words || fixed)) return { kind: 'empty_fixed', spec };
    return words && opening ? { kind: 'unlisted', name: spec.name, words, opens: true } : { kind: 'later', name: spec.name, words: words || null };
  }
  if (spec && !words) return { kind: 'command', spec, words: null };
  if (spec?.args) return { kind: 'command', spec, words };
  // 核心认、要造好的会话才能用的（空会话里不列）：不当话发出去（2026-10-10：空会话里打 `/remember 内容` 被当成一句话发给了她）
  if (!spec && name && later.has(name.toLowerCase())) return words && opens.has(name.toLowerCase()) ? { kind: 'unlisted', name, words, opens: true } : { kind: 'later', name, words: words || null };
  // 列表里没有的名字：交给外面（开着的会话里问核心，2026-10-12：没开记忆的会话里打 `/remember 内容` 被当成一句话发给了她）
  if (!spec && name) return { kind: 'unlisted', name, words: words || null };
  if (!spec && !words) return { kind: 'unknown' };
  return { kind: 'talk' };
}

/**
 * 核心拒绝的写核心给的那一句（2026-10-10 起网页不再照原因码另写一份）：带了 `data.why` 的（`/remember` 这类用不了的，核心
 * 照连接的语言说为什么，`command.catalog` 第 2 条）写它，不然写拒绝本身的话；别的错写它自己的话。扩展的命令答了错的（`command_failed`，
 * 核心 X-14 下）`why` 是扩展的原话，两行：拒绝的话、原话。
 */
export function refusalText(err) {
  const why = typeof err?.data?.why === 'string' && err.data.why ? err.data.why : null;
  if (why && err?.reason === 'command_failed') return `${err.message}\n${why}`;
  return why ?? err.message;
}

/**
 * 列表里没有的命令交核心被拒了以后，要不要照普通的话发：只有核心认不出（原因码 `unknown_command`）、后面带着字的（`/etc 目录是干什么的`）。
 * 只认原因码：数字码 -32010 别的拒绝也用（`memory_unavailable`），照它判会把没开记忆的会话里的 `/remember 内容` 发给她。
 * @param {string|null|undefined} reason @param {string|null} words
 */
export function talkAfterRefusal(reason, words) {
  return !!words && reason === 'unknown_command';
}

/** 命令列表的状态：开没开、选中哪一条（照 TUI 演示的 `menu.rs`）。 */
export class Menu {
  constructor() {
    /** 选中的是筛出来的第几条。 */
    this.selected = 0;
    /** 上一次照什么名字筛的：变了，选中回到第一条。 */
    this.typed = /** @type {string|null} */ (null);
    /** 按 `Esc` 时框里的字；字没变就一直关着。 */
    this.dismissed = /** @type {string|null} */ (null);
  }

  /**
   * 照框里的字定开不开：开着的交回筛出来的几条，关着的（不像命令、`Esc` 关了、一条都没有）交回空的。
   * @param {string} value
   * @param {Spec[]} list
   */
  sync(value, list) {
    const name = menuTyped(value);
    if (name == null) {
      // 不是命令了（`/` 删掉了、打了空白）：Esc 关掉的那一次也算过去了
      this.typed = null;
      this.dismissed = null;
      return [];
    }
    if (this.typed !== name) {
      this.typed = name;
      this.selected = 0;
    }
    if (this.dismissed !== value) this.dismissed = null;
    const matches = filter(list, name);
    this.selected = Math.min(this.selected, Math.max(0, matches.length - 1));
    return this.dismissed == null ? matches : [];
  }

  /** 往下、往上挪一条，到头就停。 */
  step(down, count) {
    this.selected = down ? Math.min(this.selected + 1, Math.max(0, count - 1)) : Math.max(0, this.selected - 1);
  }

  /** 关掉，直到框里的字变了。 */
  dismiss(value) { this.dismissed = value; }
}

/** 路径的最后一段（两种分隔符都认）；空的写 `file`。 @param {string} path */
export const baseName = (path) => path.split(/[\\/]/).filter(Boolean).pop() ?? 'file';

/** 路径所在的文件夹（去掉最后一段；两种分隔符都认）；只有一段的是它自己。 @param {string} path */
export const dirName = (path) => {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return at > 0 ? path.slice(0, at) : at === 0 ? path.slice(0, 1) : path;
};

/**
 * 你的一句话（条目 `user`）带的附件，换成附件包放回框里的样子（`{blob, name, media_type, size}`，核心存好的那一份）：大小照这台设备的
 * 输入历史（发的时候记下的），查不到的是 `null`；没名字的照种类和媒体类型起一个（`image.png`）。知道原来路径的带 `path`；只给路径的
 * （核心 AT-1，没有 `blob`）是 `{path, name, size, media_type, path_only: true}`。
 * @param {{attachments?: {kind?: string, blob?: string, media_type?: string, name?: string|null, path?: string, path_only?: boolean, size?: number|null}[]}} said
 * @param {{parts?: Record<string, any>}[]} history 输入历史的条目
 */
export function keptAttachments(said, history) {
  const sizes = new Map();
  for (const item of history ?? []) for (const k of item.parts?.attachments ?? []) if (k?.blob) sizes.set(k.blob, k.size);
  return (said.attachments ?? []).map((a) => {
    if (a.path_only || !a.blob) return { path: a.path ?? '', name: a.name ?? baseName(a.path ?? ''), size: a.size ?? null, media_type: a.media_type ?? '', path_only: true };
    const type = a.media_type ?? '';
    return {
      blob: a.blob,
      name: a.name ?? `${a.kind}.${(type.split('/')[1] ?? 'bin').split('+')[0]}`,
      media_type: type,
      size: sizes.get(a.blob) ?? null,
      ...(a.path ? { path: a.path } : {}),
    };
  });
}

/**
 * 撤掉、要放回框里的那几句（条目 `user`，不是别处来的）。只撤一句的（核心 UN-2：回应里 `turn.reverted` 带 `messages`）照那几个序号找；
 * 撤整轮的照最后一条撤销的旁白里最早的那一轮，这一轮里第一条你说的话。没有的是空的。
 * @param {any[]} entries
 * @param {any[]|undefined} events 回应的 `events`
 */
export function revertedEntries(entries, events) {
  const reverted = events?.findLast?.((e) => e?.kind === 'turn.reverted');
  const seqs = reverted?.body?.messages;
  if (Array.isArray(seqs) && seqs.length) {
    const wanted = new Set(seqs);
    return entries.filter((e) => e.kind === 'user' && !e.from && wanted.has(seqOf(e.id)));
  }
  const note = entries.findLast((e) => e.kind === 'notice' && e.what === 'reverted');
  if (!note?.turns?.length) return [];
  const turn = Math.min(...note.turns);
  const first = entries.find((e) => e.kind === 'user' && e.turn === turn && !e.from);
  return first ? [first] : [];
}

/**
 * `session.retitle` 拒的是不是「没东西可起」（核心 TT-1：她一句带正文的回答都还没有，`bad_params`）：是的说一句人话，别的照原话。
 * @param {any} err
 */
export function nothingToTitle(err) {
  return err?.reason === 'bad_params';
}

/**
 * `/compact-line` 后面写的（核心 CT-1，主人 todolist 第 33 条，W-1163）：空的看现在多少，`off` 回到跟着设置，整数（可以带 `%`）
 * 照它设（范围核心查），别的写法不对。
 * @param {string|null|undefined} words
 * @returns {{kind: 'show'}|{kind: 'off'}|{kind: 'set', value: number}|{kind: 'bad'}}
 */
export function compactLineArg(words) {
  const w = (words ?? '').trim().toLowerCase();
  if (!w) return { kind: 'show' };
  if (w === 'off') return { kind: 'off' };
  const m = /^(\d{1,3})%?$/.exec(w);
  return m ? { kind: 'set', value: Number(m[1]) } : { kind: 'bad' };
}

/** `session.configure` 的 `compaction_line` 不在 20 到 95 里被拒（核心 CT-1：`bad_params`，`data.field` 是 `compaction_line`）。 @param {any} err */
export function lineOutOfRange(err) {
  return err?.reason === 'bad_params' && err?.data?.field === 'compaction_line';
}

/**
 * 会话钉着的压缩线（`view.status` 顶层的 `compaction_line`，窗口的百分之几；没钉的不写）。注意 `context.compaction_line` 是生效的
 * 压缩线 token 数，单位不同。
 * @param {any} status @returns {number|null}
 */
export function pinnedLine(status) {
  const n = status?.compaction_line;
  return Number.isInteger(n) ? n : null;
}

/**
 * `/context <数值>` 设得太小被拒（核心 CTX-1：`bad_params`，`data.field` 是 `context`）：最少要多少；别的拒绝是 `null`。
 * @param {any} err @returns {number|null}
 */
export function contextMin(err) {
  const data = err?.data;
  return err?.reason === 'bad_params' && data?.field === 'context' && typeof data.min === 'number' ? data.min : null;
}

/**
 * `/rename` 后面写的什么（核心 TT-1，W-1157；2026-11-13 主人 1113 初验：只打 `/rename` 报「words is null」——不带字时交来的是
 * `null`）：没写字的让模型重起（`retitle`），只写一个 `-` 的去掉人起的标题、回到照第一句话写（`clear`，同终端），别的照它改（`set`）。
 * @param {string|null|undefined} words
 * @returns {{kind: 'retitle'}|{kind: 'clear'}|{kind: 'set', title: string}}
 */
export function renameArg(words) {
  const title = (words ?? '').trim();
  if (!title) return { kind: 'retitle' };
  if (title === '-') return { kind: 'clear' };
  return { kind: 'set', title };
}

/**
 * 提示那个小框怎么放一句（W-1211）：好几行的、整句要写全的（`whole`：核心的回执、拒绝的那一句，2026-11-17 核心实测长的被截成「…(pa…」）折行不截；
 * 别的一行放不下末尾截掉（「记下了：<那句话>」这类，悬停看全文）。`span` 是停几倍的时长：几行停几倍，整句的照长短（一倍约 60 个字），最多 4 倍。纯的。
 * @param {string} text @param {boolean} whole @returns {{wrap: boolean, span: number}}
 */
export function noticeShape(text, whole) {
  const lines = String(text).trim().split('\n').length;
  const long = whole ? Math.ceil([...String(text)].length / 60) : 1;
  return { wrap: lines > 1 || whole, span: Math.min(4, Math.max(lines, long)) };
}

/**
 * `/undo` 先撤排着的哪一句：你发的里最新的那句；别处来的不算、不撤（WD-2，照 LiteMiyu）。没有就是 `null`，撤上一轮。
 * @param {{seq: number, own?: boolean}[]} queued @returns {number|null}
 */
/**
 * Ctrl+Enter 在回答时要不要当场打断（照 TUI「按键」）：这一下发出去了一句，或者自己还有排着的话；别处来的排着的（`own: false`）不算。
 * @param {boolean} sent @param {{own?: boolean}[]} queued
 */
export function interjects(sent, queued) {
  return sent || queued.some((q) => q.own !== false);
}

export function undoQueued(queued) {
  return queued.filter((q) => q.own !== false).at(-1)?.seq ?? null;
}
