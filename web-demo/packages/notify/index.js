// @ts-check
//! 系统通知（软件包 `notify`，蓝图 `web.md`「系统通知」；2026-10-17 项目主人问网页能不能发通知）：一轮做完了、有问题等回答、要人确认（时机照
//! 终端），正在看的会话在这个标签页不在前台时弹一条浏览器的通知，别的会话前台也弹、不出声（2026-11-02），别的头开着的不弹（核心 HV-1），点了回到那个会话。要人留意的照会话仓库的 `onAttention`（读进来了的会话推来的
//! 会话状态）；子会话、一次性的会话不弹。权限：第一次在输入框里发话（回车、点发送）的那一下问（Firefox 只认人点了、按了键那一下里
//! 问的），问过的这个浏览器记着不再问；人拒了的不再问。标签页关了以后的推送先不做。停用了什么都不弹。
//! 账号级的提醒（核心 J-3 中的 `notices` 流，蓝图第 6 条）：每次新开会话的定时跑完了照同样的规矩弹（tag 同「回答完了」，互相换掉）；
//! 定时任务的记录坏了（`schedules.reset`）、扩展发来的通知（`package`，核心 VL-1）不管前台后台都在输入框上面提示一句，后台再弹。
//! 软件包列出的场所会话（核心 VL-1）只能看，不为它弹（`noteOf`）。

import { noteOf, noticeNote, popOf } from './model.js';

/** 问过权限，记在这个浏览器里的名字 */
const ASKED = 'notify_asked';
/** 没有标题的会话等核心起的标题最多多久（毫秒） */
const TITLE_WAIT_MS = 5000;

/** @param {any} ctx */
export function apply(ctx) {
  const t = (/** @type {string} */ path, /** @type {any} */ fields) => ctx.text(path, fields);
  const host = ctx.host.notify;
  if (!host) return;
  // 第一次在输入框里发话的那一下问权限
  const ask = (/** @type {Event} */ e) => {
    if (host.permission() !== 'default' || ctx.storage.get(ASKED, false)) return;
    const target = /** @type {Element|null} */ (e.target);
    const send = e.type === 'keydown'
      ? /** @type {KeyboardEvent} */ (e).key === 'Enter' && !/** @type {KeyboardEvent} */ (e).shiftKey && !!target?.closest?.('.composer-input')
      : !!target?.closest?.('.composer-send, .send-button');
    if (!send) return;
    ctx.storage.set(ASKED, true);
    host.request().catch((/** @type {Error} */ err) => console.error(`要不到通知的权限：${err.message}`));
  };
  ctx.effect(() => {
    document.addEventListener('keydown', ask, true);
    document.addEventListener('click', ask, true);
    return () => {
      document.removeEventListener('keydown', ask, true);
      document.removeEventListener('click', ask, true);
    };
  });
  /** 有托盘认领了后台通知（核心 TR-1，`notices` 流的 `claimed`、`notices.claimed` 推送；W-1088） */
  let claimed = false;
  /** 还没有标题、在等核心起的标题的：`会话:哪一种` → 发出去的那一下（等到了标题、或者到点了）、不发了的那一下 @type {Map<string, {id: string, send: () => void, drop: () => void}>} */
  const waiting = new Map();
  // 会话表里一项变了：这个会话等着的有了标题就发
  ctx.sessions.index.on?.((/** @type {string} */ id, /** @type {any} */ _before, /** @type {any} */ after) => {
    if (!after?.title) return;
    for (const w of [...waiting.values()]) if (w.id === id) w.send();
  });
  ctx.effect(() => ctx.sessions.onAttention((/** @type {string} */ id, /** @type {'done'|'ask'|'approve'} */ what) => {
    const pop = host.permission() === 'granted' ? popOf(id, ctx.chat.current?.() ?? null, host.away(), ctx.sessions.index.get(id)?.viewed === true, claimed) : null;
    if (!pop) return;
    const tag = `${id}:${what}`;
    const show = () => {
      const note = noteOf(what, ctx.sessions.index.get(id), ctx.chat.lookOf?.(id), t);
      if (note) host.show({ ...note, ...pop, tag, onclick: () => ctx.chat.open(id) });
    };
    // 提问、要确认的当场弹：新会话的标题要等这一轮结束才起，等待只会晚 TITLE_WAIT_MS（2026-12-28 项目主人：被提问时没有通知）。上一轮的
    // 「回答完了」还在等标题的不再弹：已经过时，跟在后面会盖过这一条
    if (what !== 'done') {
      waiting.get(`${id}:done`)?.drop();
      return show();
    }
    // 新会话第一轮做完时核心起的标题多半还没到（2026-10-31 项目主人：通知写的是第一句话）：等它最多 TITLE_WAIT_MS，到了照标题写
    if (ctx.sessions.index.get(id)?.title) return show();
    if (waiting.has(tag)) return;
    const timer = setTimeout(() => waiting.get(tag)?.send(), TITLE_WAIT_MS);
    const drop = () => { clearTimeout(timer); waiting.delete(tag); };
    waiting.set(tag, { id, drop, send: () => { drop(); show(); } });
  }));

  // 账号级的提醒：订 `notices`（掉队、断了又连上重订；旧核心没有这个流的不报错）。回应里 `claimed` 是有托盘认领了后台通知（核心 TR-1，
  // W-1088）：这时没在看的会话、账号级的提醒都由托盘出，这个标签页不弹；之后变了推 `notices.claimed`
  const subscribe = () => {
    ctx.core?.request('subscribe', { stream: 'notices' }).then((/** @type {any} */ r) => { claimed = r?.claimed === true; }, () => {});
  };
  /** 定时任务那句话（会话表里还没有那个会话时当标题）：照 `schedule.list` 找 @param {string} id */
  const promptOf = (id) => ctx.core.request('schedule.list', {}).then((/** @type {any} */ r) => (r?.schedules ?? []).find((/** @type {any} */ s) => s.id === id)?.prompt ?? null, () => null);
  const onPush = async (/** @type {string} */ method, /** @type {any} */ params) => {
    if (method === 'resync' && params?.stream === 'notices') return subscribe();
    if (method === 'notices.claimed') {
      claimed = params?.claimed === true;
      return;
    }
    if (method !== 'notice') return;
    const entry = typeof params?.session === 'string' ? ctx.sessions.index.get(params.session) : null;
    const prompt = params?.kind === 'schedule.ran' && !entry?.title && !entry?.preview && typeof params.schedule === 'string' ? await promptOf(params.schedule) : null;
    const note = noticeNote(params, entry, params?.session ? ctx.chat.lookOf?.(params.session) : null, prompt, t);
    if (!note) return;
    if (note.say) ctx.composer?.say?.(note.say, false);
    // 托盘认领了的：账号级的提醒都由托盘出
    if (claimed) return;
    const pop = host.permission() === 'granted' ? popOf(note.session, ctx.chat.current?.() ?? null, host.away(), !!note.session && ctx.sessions.index.get(note.session)?.viewed === true) : null;
    if (!pop) return;
    const session = note.session;
    host.show({ title: note.title, body: note.body, ...(note.icon ? { icon: note.icon } : {}), tag: note.tag, ...pop, onclick: () => (session ? ctx.chat.open(session) : window.focus()) });
  };
  if (ctx.core) {
    ctx.core.onPush(onPush);
    ctx.effect(() => () => { ctx.core.pushes?.delete(onPush); ctx.core.request('unsubscribe', { stream: 'notices' }).catch(() => {}); });
    ctx.effect(() => ctx.core.onRejoin?.(subscribe) ?? (() => {}));
    subscribe();
  }
}
