// @ts-check
//! 确认和提问的抽屉怎么走（蓝图 `web.md`「确认和提问」第 3–6 条，照 `tui.md`「确认和提问的抽屉」和 TUI 演示的 `drawer/`）：
//! 选到哪、勾了哪些、写了什么；按一下键交回新的抽屉，交了的交回照 `question.answered`、`tool.approval_decided` 的形状；
//! 确认的问题行；了结以后正文末尾留什么。纯函数，画在 `drawer.js`、`report.js`。
//!
//! 确认也当成一道题：选项是几种决定（`decision`），没有「输入其他答案」。

import { packagePlan } from './package-plan.js';

/**
 * @typedef {{label: string, description?: string, preview?: string, decision?: string}} Option
 * @typedef {{header?: string, question: string, options: Option[], multiple?: boolean}} Question
 * @typedef {{kind: 'ask'|'approve', id: string, who: string|null, body: any, questions: Question[], tab: number,
 *   cursor: number[], checked: Set<number>[], choice: (number|null)[], custom: string[], notes: string[], done: boolean[], reason: string}} Drawer
 *   `tab` 是第几道题，题数那一格是「确认」页（两道题及以上才有）；`choice` 单选选了哪一项；`custom` 自己写的；`notes` 补充的；
 *   `reason` 确认的「不允许」后面写着的理由（光标移走再回来还在）
 * @typedef {{kind: 'ask', answers: {picked: string[], text?: string, notes?: string}[]}|{kind: 'approve', decision: string, reason?: string}
 *   |{kind: 'ask'|'approve', cancelled: true}} Result
 * @typedef {{d: Drawer, done: Result|null, edit: 'other'|'note'|'reason'|null}} Step 按一下以后：新的抽屉、交出去的、要进编辑的
 */

/** 放行的几种决定，照先后。核心 PV-RM 起确认都不带放行规则，「此目录不再询问」（`session`）随私密目录去掉了。 */
const DECISIONS = ['once', 'deny'];

/** @param {'ask'|'approve'} kind @param {{who?: string, body: any}} item @param {Question[]} questions @returns {Drawer} */
function make(kind, item, questions) {
  const n = questions.length;
  return {
    kind, id: item.body.call_id, who: item.who ?? null, body: item.body, questions, tab: 0,
    cursor: Array(n).fill(0), checked: questions.map(() => new Set()), choice: Array(n).fill(null),
    custom: Array(n).fill(''), notes: Array(n).fill(''), done: Array(n).fill(false), reason: '',
  };
}

/**
 * 一组题（`question.asked` 的 `body`，`who` 是谁在问）。没有选项的题核心不写 `options`（只能自己写答案）：补成空的，
 * 只剩「输入其他答案」一行（同终端；原来照 `options` 数行时出错，抽屉整个画不出来）。
 * @param {{who?: string, body: {call_id: string, questions: (Omit<Question, 'options'> & {options?: Option[]})[]}}} item
 */
export function openAsk(item) {
  return make('ask', item, item.body.questions.map((q) => ({ ...q, options: q.options ?? [] })));
}

/**
 * 一次确认（`tool.approval_requested` 的 `body`）：一道题，选项是几种决定，标题由画的一方照 `decision` 写。
 * @param {{who?: string, body: {call_id: string, access: string, detail?: any}}} item
 */
export function openApproval(item) {
  const options = DECISIONS.map((decision) => ({ label: decision, decision }));
  return make('approve', item, [{ question: '', options }]);
}

/**
 * 选项前面那个小方块写什么：一律写序号（按 `1`–`9` 直接选的就是它）；多选题勾上的变主色、写 ✓（2026-12-12 主人选的：原来多选题
 * 整个换成勾选框，序号没了）。
 * @param {boolean} multiple @param {boolean} picked @param {number} i 第几项（从 0 起）
 */
export function optionMark(multiple, picked, i) {
  return multiple && picked ? { text: '✓', on: true } : { text: String(i + 1), on: false };
}

/** 这一道能选的有几行：提问多一行「输入其他答案」。 @param {Drawer} d */
export function rows(d, q = d.tab) {
  return d.questions[q].options.length + (d.kind === 'ask' ? 1 : 0);
}

/** 有「确认」页（两道题及以上）。 @param {Drawer} d */
export function hasReview(d) {
  return d.kind === 'ask' && d.questions.length > 1;
}

/** 光标在不在「输入其他答案」上。 @param {Drawer} d */
export function onOther(d) {
  return d.kind === 'ask' && d.tab < d.questions.length && d.cursor[d.tab] === d.questions[d.tab].options.length;
}

/** @param {Drawer} d @param {Partial<Drawer>} patch @returns {Drawer} */
const next = (d, patch) => ({ ...d, ...patch });
/** @param {any[]} list @param {number} i @param {any} v */
const put = (list, i, v) => list.map((x, j) => (j === i ? v : x));

/**
 * 按一下键。`key`：`up` `down` `left` `right` `tab` `space` `enter` `n`，或者数字 `1`–`9`。
 * @param {Drawer} d
 * @param {string} key
 * @returns {Step}
 */
export function press(d, key) {
  const stay = { d, done: null, edit: null };
  const count = d.questions.length;
  const last = hasReview(d) ? count : count - 1;
  if (key === 'left') return { ...stay, d: next(d, { tab: Math.max(0, d.tab - 1) }) };
  if (key === 'right' || key === 'tab') return { ...stay, d: next(d, { tab: Math.min(last, d.tab + 1) }) };
  if (d.tab === count) return key === 'enter' ? { ...stay, done: submit(d) } : stay;
  const n = rows(d);
  const at = d.cursor[d.tab];
  if (key === 'up' || key === 'down') return { ...stay, d: next(d, { cursor: put(d.cursor, d.tab, (at + (key === 'down' ? 1 : n - 1)) % n) }) };
  if (key === 'n') return d.kind === 'ask' ? { ...stay, edit: 'note' } : stay;
  if (/^[1-9]$/.test(key)) {
    const k = Number(key) - 1;
    if (k >= n) return stay;
    const moved = next(d, { cursor: put(d.cursor, d.tab, k) });
    return d.questions[d.tab].multiple && k < d.questions[d.tab].options.length ? { ...stay, d: toggle(moved) } : press(moved, 'enter');
  }
  if (key === 'space') return d.questions[d.tab].multiple && !onOther(d) ? { ...stay, d: toggle(d) } : stay;
  if (key !== 'enter') return stay;
  if (onOther(d)) return { ...stay, edit: 'other' };
  // 确认：不允许也是按一下就交，理由照它后面写着的（2026-10-07 项目主人：原来要先按 Enter 开框、再按一次才交）
  if (d.kind === 'approve') {
    const decision = d.questions[0].options[at].decision ?? '';
    const reason = decision === 'deny' ? d.reason.trim() : '';
    return { ...stay, done: { kind: 'approve', decision, ...(reason ? { reason } : {}) } };
  }
  const q = d.questions[d.tab];
  const answered = q.multiple
    ? next(d, { checked: d.checked[d.tab].size ? d.checked : put(d.checked, d.tab, new Set([at])) })
    : next(d, { choice: put(d.choice, d.tab, at), custom: put(d.custom, d.tab, '') });
  return advance(next(answered, { done: put(d.done, d.tab, true) }));
}

/** 光标在确认的「不允许」上。 @param {Drawer} d */
export function onDeny(d) {
  return d.kind === 'approve' && d.questions[0].options[d.cursor[0]]?.decision === 'deny';
}

/** 「不允许」后面的理由框里打了字：记下来（不交）。 @param {Drawer} d @param {string} text @returns {Drawer} */
export function withReason(d, text) {
  return next(d, { reason: text });
}

/**
 * 多选题最下面那个按钮能不能点（蓝图「确认和提问」第 3 条）：在这一道的题目页上、勾了至少一项或写了其他答案的才行。
 * @param {Drawer} d
 */
export function multiReady(d) {
  const q = d.questions[d.tab];
  return !!q?.multiple && (d.checked[d.tab].size > 0 || !!d.custom[d.tab]);
}

/** 点了那个按钮：交这一道（等于按 `Enter`，不管光标在哪一行），跳到下一道没答的，只有一道题的直接交。 @param {Drawer} d @returns {Step} */
export function submitMulti(d) {
  return advance(next(d, { done: put(d.done, d.tab, true) }));
}

/** 能多选的：勾上、取消光标所在的那一项。 @param {Drawer} d */
function toggle(d) {
  const set = new Set(d.checked[d.tab]);
  const at = d.cursor[d.tab];
  if (set.has(at)) set.delete(at);
  else set.add(at);
  return next(d, { checked: put(d.checked, d.tab, set) });
}

/** 答了一道：只有一道题的直接交；别的跳到下一道没答的，都答了到「确认」页。 @param {Drawer} d @returns {Step} */
function advance(d) {
  if (!hasReview(d)) return { d, done: submit(d), edit: null };
  const count = d.questions.length;
  const after = [...Array(count).keys()].map((k) => (d.tab + 1 + k) % count).find((k) => !d.done[k]);
  return { d: next(d, { tab: after ?? count }), done: null, edit: null };
}

/**
 * 编辑完了保存：`other` 自己写的（空的不算答了；单选的清掉选的）、`note` 补充的（不跳题）、`reason` 不允许的理由（保存就交）。
 * @param {Drawer} d
 * @param {string} text
 * @param {'other'|'note'|'reason'} [what] 不给的照光标：在「输入其他答案」上是 `other`，确认是 `reason`
 * @returns {Step}
 */
export function saveEdit(d, text, what) {
  const kind = what ?? (d.kind === 'approve' ? 'reason' : onOther(d) ? 'other' : 'note');
  const value = text.trim();
  if (kind === 'reason') return { d, done: { kind: 'approve', decision: 'deny', ...(value ? { reason: value } : {}) }, edit: null };
  if (kind === 'note') return { d: next(d, { notes: put(d.notes, d.tab, value) }), done: null, edit: null };
  const withText = next(d, { custom: put(d.custom, d.tab, value) });
  if (!value) return { d: withText, done: null, edit: null };
  const q = d.questions[d.tab];
  return advance(next(withText, { choice: q.multiple ? d.choice : put(d.choice, d.tab, null), done: put(d.done, d.tab, true) }));
}

/** 交整份：照题目的先后一道一条。 @param {Drawer} d @returns {Result} */
function submit(d) {
  return {
    kind: 'ask',
    answers: d.questions.map((q, i) => {
      const picked = q.multiple
        ? [...d.checked[i]].sort((a, b) => a - b).map((k) => q.options[k].label)
        : d.choice[i] != null ? [q.options[/** @type {number} */ (d.choice[i])].label] : [];
      return { picked, ...(d.custom[i] ? { text: d.custom[i] } : {}), ...(d.notes[i] ? { notes: d.notes[i] } : {}) };
    }),
  };
}

/** 取消：提问算没回答，确认算跳过。 @param {Drawer} d @returns {Result} */
export function cancel(d) {
  return { kind: d.kind, cancelled: true };
}

/** 这一道现在的回答（「确认」页、标签上的 `✓` 用）：选的、自己写的，用「、」接；没答的是 `null`。 @param {Drawer} d @param {number} i */
export function answerOf(d, i) {
  const got = submit(d).answers[i];
  const parts = [...got.picked, ...(got.text ? [got.text] : [])];
  return parts.length ? parts.join('、') : null;
}

/**
 * 确认的问题行：`运行 shell` 这类（`access.<种类>`，没有的 `access_other`）。
 * 跑命令的（核心 D-4 起 `detail` 是 `{command, title, tool}`；沙盒没了以后不再有 `sandbox` 那一格，核心 LV-2）：问题行是她写的短标题，
 * 没有的写「要运行一条命令」；下面是命令原文。装、卸软件包的（核心 F-10 下上，`access: install`，`detail.preview`）：问题行是「安装软件包 notes 0.2.0」，
 * 下面是包文件夹和「包含」「无法加载」这几行（`package-plan.js`）。扩展的守卫要问人的（核心 HK-1，`detail.guard`）：问题行是「notes 请你确认：shell」，
 * 下面是守卫写的话（`guard`，原样）。
 * @param {{access: string, detail?: any}} body
 * @param {string|null} home
 * @param {(key: string, fields?: Record<string, any>) => string} text 照键取字（`ctx.text`：没有这个键的交回键本身）
 */
export function approvalHead(body, home, text) {
  const access = body.access === 'execute' ? 'exec' : body.access;
  const fields = { tool: body.detail?.tool ?? access };
  const key = `access.${access}`;
  const known = text(key, fields);
  const exec = access === 'exec' && typeof body.detail?.command === 'string';
  const plan = packagePlan(body.detail, home, text);
  // 扩展的守卫要问人的（核心 HK-1：`detail` 是 `{guard, tool, reason?}`，只能允许这一次或者不允许）：问题行写是哪个包要你确认、
  // 哪件工具，下面原样写它的话
  const guard = typeof body.detail?.guard === 'string' ? body.detail.guard : null;
  const said = guard && typeof body.detail?.reason === 'string' ? body.detail.reason.trim() : '';
  return {
    title: guard ? text('guard_title', { guard, tool: body.detail?.tool ?? access }) : plan ? plan.title : exec ? body.detail?.title || text('exec_untitled') : known === key ? text('access_other', fields) : known,
    guard: said || null,
    plan,
    command: exec ? body.detail?.command ?? null : null,
  };
}

/**
 * 了结以后正文末尾留什么：提问一道一块（问题原文和回答）、记下是谁问的（没答的 `answer` 是 `null`）；确认不论允许、不允许都不留（`null`：
 * 不允许的那一步工具行已经是红的、点开看得到，2026-10-10 项目主人：不需要「不允许」这样的输出）；取消的一行。
 * @param {Drawer} d
 * @param {Result} result
 */
export function report(d, result) {
  if ('cancelled' in result) return { type: 'cancelled', kind: d.kind };
  if (result.kind === 'approve') return null;
  return {
    type: 'answered',
    who: d.who,
    rows: d.questions.map((q, i) => {
      // 核心记下的回答里空的格不写（只写了自己的字的没有 `picked`，这道没答的是 `{}`；`sessions.md` 的 `answers`：几格都可不写）
      const got = result.answers[i] ?? {};
      // 自己写的几行照原样留着（画的时候照原样分行），只去掉头尾的空白
      const parts = [...(got.picked ?? []), ...(got.text?.trim() ? [got.text.trim()] : [])];
      // 写问题原文，不写短名（2026-12-07 主人：「选择了回答之后显示的不是问题和回答」——原来写 `header`，问的那一整句没了，只剩
      // 「规则范围：不写」）；问题是空的才退回短名
      return { question: q.question?.trim() || q.header || '', answer: parts.length || got.notes ? { text: parts.join('、'), notes: got.notes ?? null } : null };
    }),
  };
}

/**
 * 还没了结的提问、确认（蓝图「确认和提问」第 1 条；核心 9-8 补上的会话状态 `waiting`）：照先后开：提问照那一步的参数（`ask_user` 的 `questions`），确认照那一步的
 * `approval`（同 `tool.approval_requested` 的 `body`）。条目里找不到的跳过。
 * @param {any} status @param {any[]} entries
 */
export function pendingFromStatus(status, entries) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  /** @type {any[]} */
  const out = [];
  for (const w of status?.waiting ?? []) {
    const e = byId.get(w.entry);
    if (w.what === 'approve') {
      // 脚本里调的（核心 M-7 上；BS-1中上 起装包走这条）：`waiting` 那一项和父 `shell` 那一步的 `approval` 带 `nested`，答的时候带上
      const nested = Number.isInteger(w.nested) ? w.nested : e?.approval?.nested;
      if (e?.approval) out.push(openApproval({ body: { call_id: w.call, ...e.approval, ...(Number.isInteger(nested) ? { nested } : {}) } }));
      continue;
    }
    let questions = [];
    try {
      questions = JSON.parse(e?.args ?? '{}').questions ?? [];
    } catch {
      // 参数读不懂的跳过
    }
    if (Array.isArray(questions) && questions.length) out.push(openAsk({ body: { call_id: w.call, questions: questions.map(asAsked) } }));
  }
  return out;
}

/**
 * 那一步的参数是模型写的（`ask_user` 的 `multiSelect`），换成 `question.asked` 事件里的写法（`multiple`，核心 `tools/ask_user.md`）：
 * 从会话状态补开的多选题原来被当成单选，空格勾不上、交不了（issue #90）。
 * @param {any} q
 */
function asAsked(q) {
  if (!q || typeof q !== 'object') return q;
  const { multiSelect, ...rest } = q;
  return multiSelect === true && rest.multiple === undefined ? { ...rest, multiple: true } : rest;
}

/**
 * 一问认成哪一个：会话、调用编号，脚本里调的再加 `nested`（同一次 `shell` 先后问的几件是不同的几问）。
 * @param {string|null} session @param {{id: string, body?: any}} d
 */
export const askKey = (session, d) => `${session ?? ''} ${d.id}${Number.isInteger(d.body?.nested) ? `#${d.body.nested}` : ''}`;

/**
 * 交给 `session.answer` 的参数（蓝图「确认和提问」第 5 条）：会话、调用编号、脚本里调的带 `nested`，再接回答。
 * @param {string|null} session @param {{id: string, body?: any}} d @param {Record<string, any>} answer
 */
export const answerParams = (session, d, answer) => ({ session, call: d.id, ...(Number.isInteger(d.body?.nested) ? { nested: d.body.nested } : {}), ...answer });

/**
 * 了结以后留下的（蓝图「确认和提问」第 6 条）：正文那一层在了结的那一条事件处放一条（`slot: 'asking'`），带着问的那一条；这里算留什么：
 * 回答了的提问一张卡片、问过没答就取消、跳过了的一行；别的（确认了的，允许、不允许都算）不留，交 `null`。
 * @param {any} settle 了结的那一条（`question.answered`、`tool.approval_decided`、`tool.result`）
 * @param {any} asked 问的那一条（`question.asked`、`tool.approval_requested`）
 */
export function reportOf(settle, asked) {
  const d = asked.kind === 'question.asked' ? openAsk({ body: asked.body }) : openApproval({ body: asked.body });
  const b = settle.body;
  if (settle.kind === 'question.answered') return report(d, { kind: 'ask', answers: b.answers ?? [] });
  if (settle.kind === 'tool.approval_decided') return report(d, { kind: 'approve', decision: b.decision, ...(b.reason ? { reason: b.reason } : {}) });
  if (b.status === 'cancelled' || b.status === 'skipped') return report(d, { kind: d.kind, cancelled: true });
  return null;
}

/**
 * 确认还剩多久自动拒绝（核心 CD-1：`tool.approval_requested` 的 `expires_at`、视图里那一步的 `approval.expires_at`；配置
 * `permission.confirm.timeout`，`0` 一直等、不带这一格，2026-12-06 起出厂就是 `0`（原来 5 分钟）；todolist 第 49 条）：`4:32`，一小时以上 `1:04:32`；没带的、
 * 读不懂的 `null`（不画）；过了的 `0:00`（核心到点记拒绝，抽屉跟着收）。
 * @param {unknown} expiresAt @param {number} now
 * @returns {string|null}
 */
export function countdown(expiresAt, now) {
  if (typeof expiresAt !== 'string') return null;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return null;
  const left = Math.max(0, Math.ceil((at - now) / 1000));
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const hours = Math.floor(left / 3600);
  const mins = Math.floor((left % 3600) / 60);
  return hours ? `${hours}:${pad(mins)}:${pad(left % 60)}` : `${mins}:${pad(left % 60)}`;
}

/**
 * 光标前面的字排出来高 `here`，空框高 `empty`、整段高 `full`：在第一行（和空的一样高）、最后一行（和整段一样高）吗。
 * @param {number} here @param {number} empty @param {number} full
 */
export function rowEdge(here, empty, full) {
  return { top: here <= empty, bottom: here >= full };
}
