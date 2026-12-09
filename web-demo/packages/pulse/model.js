// @ts-check
//! 运行状态行挑哪个词、点几个（蓝图 `web.md`「运行状态行」，规矩照 `tui.md`「运行状态行和排队的消息」第 1–2 条，
//! 做法照 TUI 演示的 `pulse.rs`、`ui/status.rs`；软件包 `pulse`）。纯的：时刻、随机数都从外面给，测试里定死。
//!
//! 词是中性的，按这一轮跑了多久分档（`resources/pulse.json`）。事件来得很快，一串算一阵，最后一件之后安静够了
//! （`quiet_ms`）这一阵才算完，完了换一个词；一个词至少停一会儿（`dwell_ms`，换上时随机定），没停够等停够；
//! 没有事件时待久了也换（`idle_ms`，随机）。跨档时同样先停够。不连着重复刚才那个，新的一轮从头挑。

import { clock } from '../../src/lib/format.js';

/** @typedef {{after: number, words: string[]}} Tier 这一轮跑了 `after` 秒以后用这些词 */
/** @typedef {{dwell_ms: number[], quiet_ms: number, idle_ms: number[], tiers: Tier[]}} Words 词库；范围是 `[最小, 最大]` 毫秒 */
/** @typedef {{id: string, start: number}} Turn 哪一轮（会话加回合，变了就是新的一轮）、什么时候开始的（毫秒） */

/** 正在写的那个词，和换词要记的几样。 */
export class Pulse {
  /** @param {() => number} random `[0, 1)` 的随机数：挑词、定时长用；测试里给定死的 */
  constructor(random = Math.random) {
    this.random = random;
    /** 哪一轮：变了就从头挑。 */
    this.turn = /** @type {string|null} */ (null);
    this.current = '';
    /** 这个词什么时候换上的（毫秒）：流光照它从头扫，点照它轮，停没停够也照它算。 */
    this.shown = /** @type {number|null} */ (null);
    this.dwell = 0;
    this.idle = 0;
    /** 最后看到的事件记号，和它变的时刻：一阵事件还在来还是已经安静下来。 */
    this.beat = /** @type {unknown} */ (null);
    this.lastEvent = /** @type {number|null} */ (null);
    /** 有一阵事件完了，还没换过词。 */
    this.due = false;
  }

  /**
   * 这一刻写哪个词。`beat` 是这一轮到现在出过的事的记号（`entriesBeat`），变了就是来了新的事。
   * @param {Turn} turn
   * @param {unknown} beat
   * @param {number} now 毫秒
   * @param {Words} words
   */
  word(turn, beat, now, words) {
    if (this.turn !== turn.id) {
      this.turn = turn.id;
      this.current = '';
      this.beat = beat;
      this.lastEvent = null;
      this.due = false;
    }
    if (beat !== this.beat) {
      this.beat = beat;
      this.lastEvent = now;
    }
    // 最后一件事之后安静够了：这一阵完了，记一笔该换了
    if (this.lastEvent != null && now - this.lastEvent >= words.quiet_ms) {
      this.lastEvent = null;
      this.due = true;
    }
    const pool = poolOf(words, now - turn.start);
    const held = this.shown == null ? Infinity : now - this.shown;
    const settled = held >= this.dwell;
    const change = this.current === '' || (settled && (this.due || !pool.includes(this.current))) || held >= this.idle;
    if (change) {
      this.pick(pool);
      this.shown = now;
      this.due = false;
      this.dwell = this.between(words.dwell_ms);
      this.idle = this.between(words.idle_ms);
    }
    return this.current;
  }

  /** 在 `pool` 里随机挑一个，不挑刚才那个（只有一个词的除外）。 */
  pick(pool) {
    const others = pool.filter((w) => w !== this.current);
    const choices = others.length ? others : pool;
    if (choices.length) this.current = choices[Math.floor(this.random() * choices.length)];
  }

  /** `[最小, 最大]` 毫秒里随机一个时长，两头都取得到。 */
  between([low, high]) {
    const lo = Math.min(low, high);
    return lo + Math.floor(this.random() * (Math.abs(high - low) + 1));
  }
}

/** 这一轮跑了 `ran` 毫秒该用哪一档的词：`after` 不超过它的最后一档；都超过的用第一档。 */
function poolOf(words, ran) {
  const secs = Math.floor(ran / 1000);
  const tier = [...words.tiers].reverse().find((t) => t.after <= secs) ?? words.tiers[0];
  return tier?.words ?? [];
}

/**
 * 照界面语言挑词：每一档的词按语言写（`{zh: […], ja: […]}`，照 TUI 的 `pulse.json`），挑这一种的；个人改成只写一串的原样用
 * （蓝图 `web.md`「界面语言」）。
 * @param {any} words 设置项 `words`
 * @param {(value: any) => any} pick 按语言挑一块（`ctx.local`）
 * @returns {Words}
 */
export function localWords(words, pick) {
  return { ...words, tiers: words.tiers.map((t) => ({ ...t, words: pick(t.words) })) };
}

/** 自定义词的两项（网页软件包清单 `webui/package.toml` 的 `[settings.status_words]`、`[settings.status_words_only]`）。 */
export const OWN_KEYS = ['web.status_words', 'web.status_words_only'];

/**
 * 照 `config.get` 的回应读自定义词（蓝图 `web.md`「运行状态行」第 1b 条，2026-12-10 主人）：一串字，空的、全是空白的不算，两头的
 * 空白去掉；读不到的（旧核心、没装新清单）是一个都没加。
 * @param {any} got
 * @returns {{words: string[], only: boolean}}
 */
export function ownWords(got) {
  const list = got?.items?.[OWN_KEYS[0]]?.value;
  const words = Array.isArray(list) ? list.filter((w) => typeof w === 'string').map((w) => w.trim()).filter(Boolean) : [];
  return { words, only: got?.items?.[OWN_KEYS[1]]?.value === true };
}

/**
 * 自定义词接在每一档出厂词后面一起轮换，不分语言、不分档；「只用自定义词」开着、又写了词的，每一档只有自定义词。
 * @param {Words} words 照界面语言挑好的词库
 * @param {{words: string[], only: boolean}} own
 * @returns {Words}
 */
export function withOwn(words, own) {
  if (!own.words.length) return words;
  return { ...words, tiers: words.tiers.map((t) => ({ ...t, words: own.only ? [...own.words] : [...t.words, ...own.words] })) };
}

/**
 * 点写几个：一趟亮光（`sweep` 秒）正好轮一圈 `.`、`..`、`...`，一个点停 `sweep / count` 秒。`t` 是这个词换上以后
 * 过了几秒（换了词和亮光一起从一个点重来）。照 TUI 的 `ui/status.rs` 的 `swept`。
 */
export function dotCount(t, sweep, count) {
  const n = Math.max(1, count);
  const phase = sweep > 0 ? (((t % sweep) + sweep) % sweep) / sweep : 0;
  return Math.min(Math.floor(phase * n), n - 1) + 1;
}

/**
 * 这一轮出过的事的记号（核心 9-8 的条目）。照 TUI，算一件事的只有步与步的交界：多了一条（开了新的一步、落了盘）、一条收全了
 * （还开着的少了）、会话状态换了正在做的。接着往一条里写字不算，不然她写回答时一直算在来事、词永远换不了。只比变没变，不比大小。
 * @param {any[]} entries @param {any} status
 */
export function entriesBeat(entries, status) {
  const open = entries.filter((e) => e.open).length;
  return `${entries.length}|${open}|${status?.doing?.what ?? ''}|${status?.doing?.entry ?? ''}`;
}

/**
 * 照会话状态的重试（`doing.retrying`，核心 9-8 补上）：第几次、上限、原话、换端点没有、什么时候再试（`at`）；不在重试的是 `null`。
 * 模型连上了却一直不出字的（分类 `stalled`，核心 YC-3）前面加「模型没有响应」，原话接在后面（`stalled` 照它写一句；W-1138）。
 * @param {any} status @param {number|null} turn 在跑的那一轮 @param {(message: string) => string} [stalled]
 */
export function statusRetry(status, turn, stalled) {
  const d = status?.doing;
  if (d?.what !== 'retrying') return null;
  const due = d.at ? Date.parse(d.at) : Number.NaN;
  const said = d.message ?? '';
  const message = d.class === 'stalled' && stalled ? stalled(said) : said;
  return { turn, attempt: d.attempt, limit: d.limit, message, failover: d.failover === true, ...(Number.isNaN(due) ? {} : { due }) };
}

/**
 * 重试那一截写哪句、填什么（蓝图「运行状态行」）：换端点当场再来的写「换端点重试」；还在等的写还要等多久（往上取整到秒，
 * 写法同用时），等到了、不知道等多久的写「重试」。原话里的换行压成空格。
 * @param {{attempt: number, limit: number, message: string, failover?: boolean, due?: number}|null} retry
 * @param {number} now
 * @returns {{key: string, fields: Record<string, any>}|null}
 */
export function retryLine(retry, now) {
  if (!retry) return null;
  const fields = { attempt: retry.attempt, limit: retry.limit, message: retry.message.replace(/\s+/g, ' ').trim() };
  if (retry.failover) return { key: 'retry_failover', fields };
  if (typeof retry.due === 'number' && retry.due > now) return { key: 'retry_wait', fields: { ...fields, wait: clock(Math.ceil((retry.due - now) / 1000)) } };
  return { key: 'retry', fields };
}

/**
 * 这一轮扣掉等你的那几段以后跑了多少毫秒（2026-11-12 项目主人：「抽屉出来的时候计时没有暂停」）：照核心会话状态的 `waited_ms`
 * （等完了的总毫秒）、`waiting_since`（正在等的这一段的起点），算法照 `view.md`「会话状态」：现在 − 开始 − 等完的 −（现在 − 正在等的起点）。
 * 等着的时候停在开始等的那一刻，答完从停住的地方接着走；刷新页面也对得上（数是核心记的）。
 * @param {number} start 这一轮开始的时刻 @param {number} now @param {number} [waited] `waited_ms` @param {number|null} [waitingSince] `waiting_since`
 */
export function ranMs(start, now, waited = 0, waitingSince = null) {
  const until = waitingSince != null && waitingSince <= now ? waitingSince : now;
  return Math.max(0, until - start - (waited || 0));
}
