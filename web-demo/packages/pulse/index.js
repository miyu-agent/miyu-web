// @ts-check
//! 运行状态行（软件包 `pulse`，蓝图 `web.md`「运行状态行」「排队的消息」）：挂进输入框上面的挂载位 `composer.above`（排在
//! 待办后面）；照对话区每画一次发的事件 `view.changed` 画：在跑的那一轮、这一轮出过的事（换词）、在等的重试、排着的话；在等你确认、
//! 回答时（会话状态的 `waiting`）换成静止的「等待回答」；等批准的这一行空着（2026-10-23 项目主人：「等待批准」删掉），照样占着地方不跳。
//! 提示浮在它上面：写一个页面变量 `--pulse-lines`（它占几行）。停用了回答时那一行没有，排着的话照样发。

import { PulseLine } from './line.js';
import { entriesBeat, statusRetry, localWords, withOwn, ownWords, OWN_KEYS } from './model.js';

/** @param {any} ctx */
export function apply(ctx) {
  // 词库照界面语言挑（每一档每种语言各一组）
  const shipped = localWords(ctx.config.words, ctx.local);
  // 排着的那几行点了撤回（核心 `session.withdraw`，蓝图「排队的消息」第 4a 条）：交给整页 app 的 `chat`
  const line = new PulseLine({ ...ctx.config, words: shipped }, (path, fields) => ctx.text(path, fields),
    ctx.chat?.withdraw ? (seq) => ctx.chat.withdraw(seq) : null);
  const root = document.documentElement;
  // 自定义词（核心配置里网页自己的两项，蓝图「运行状态行」第 1b 条）：起来时读一次，改了（`config.changed` 带着这两项）当场重读
  const core = ctx.core;
  const readOwn = () => core?.request('config.get', { keys: OWN_KEYS })
    .then((got) => { line.config.words = withOwn(shipped, ownWords(got)); }, () => {});
  const onPush = (/** @type {string} */ method, /** @type {any} */ params) => {
    if (method === 'config.changed' && OWN_KEYS.some((k) => k in (params?.keys ?? {}))) void readOwn();
  };
  if (core) {
    void readOwn();
    core.onPush?.(onPush);
  }
  ctx.effect(() => () => {
    core?.pushes?.delete?.(onPush);
    line.set(null);
    root.style.removeProperty('--pulse-lines');
  });
  ctx.slots.mount('composer.above', { id: 'pulse', order: 20, render: () => line.el });
  const draw = (v) => {
    // 正在压缩：这一行不写，压缩的进度那一行在说（蓝图「压缩的进度」第 1 条，2026-11-02 项目主人：原来一直写「思考中…」）
    const run = v.compacting ? null : v.running;
    // 在等什么、重试、出过的事都照会话状态和条目（核心 9-8）
    const st = v.status;
    const kind = st?.waiting?.[0]?.what ?? null;
    // 等批准的不写字（2026-10-23 项目主人），这一行空着、照样占着地方
    const wait = kind === 'approve' ? '' : kind ? ctx.text('waiting_ask') : null;
    line.set(run ? {
      id: `${v.session}:${run.turn}`,
      start: run.start,
      beat: entriesBeat(v.entries, st),
      retry: statusRetry(st, run.turn, (message) => (message ? ctx.text('stalled_with', { message }) : ctx.text('stalled'))),
      queued: v.queued.map((q) => ({ seq: q.seq, text: q.text, own: q.own !== false })),
      waiting: wait,
      // 等你的那几段不算用时（核心会话状态的 `waited_ms`、`waiting_since`，2026-11-12 项目主人）
      waited: typeof st?.waited_ms === 'number' ? st.waited_ms : 0,
      waitingSince: st?.waiting_since ? Date.parse(st.waiting_since) : null,
    } : null);
    root.style.setProperty('--pulse-lines', String(1 + (run ? v.queued.length : 0)));
  };
  ctx.on('view.changed', draw);
}
