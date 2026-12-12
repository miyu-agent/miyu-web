// @ts-check
//! 运行状态行挑哪个词、点几个（蓝图 `web.md`「运行状态行」，规矩照 `tui.md`「运行状态行和排队的消息」第 1–2 条，
//! 做法照 TUI 演示的 `pulse.rs`、`ui/status.rs`；软件包 `pulse`）。纯的：时刻、随机数都从外面给，测试里定死。
//!
//! 词由核心给（`status.words`，经内核的公开事件 `status.changed` 交过来；包里不带词库），按这一轮跑了多久分档。事件来得很快，一串算一阵，最后一件之后安静够了
//! （`quiet_ms`）这一阵才算完，完了换一个词；一个词至少停一会儿（`dwell_ms`，换上时随机定），没停够等停够；
//! 没有事件时待久了也换（`idle_ms`，随机）。跨档时同样先停够。不连着重复刚才那个，新的一轮从头挑。
//! 没有词的（旧核心拿不到、所有词包都停用又没写自定义词、这一档是空的）：词那一格空着，点、用时照画。

import { clock } from '../../src/lib/format.js';

/** @typedef {{after: number, words: string[]}} Tier 这一轮跑了 `after` 秒以后用这些词 */
/** @typedef {{dwell_ms: number[], quiet_ms: number, idle_ms: number[], tiers: Tier[]}} Words 核心给的词（`status.words`）；范围是 `[最小, 最大]` 毫秒 */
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
   * @param {Words|null} words 拿不到是 `null`
   */
  word(turn, beat, now, words) {
    const fresh = this.turn !== turn.id;
    if (fresh) {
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
    const pool = words ? poolOf(words, now - turn.start) : [];
    // 没有词：空着，换上的时刻只在这一轮开头（或刚从有词变成没词时）定一次，流光、点照它走，不来回换节点
    if (!pool.length) {
      if (fresh || this.current !== '' || this.shown == null) this.shown = now;
      this.current = '';
      return '';
    }
    // 最后一件事之后安静够了：这一阵完了，记一笔该换了
    if (this.lastEvent != null && now - this.lastEvent >= words.quiet_ms) {
      this.lastEvent = null;
      this.due = true;
    }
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
 * 点写几个：一趟亮光（`sweep` 秒）正好轮一圈 `.`、`..`、`...`，一个点停 `sweep / count` 秒。`t` 是这个词换上以后
 * 过了几秒（换了词和亮光一起从一个点重来）。照 TUI 的 `ui/status.rs` 的 `swept`。
 */
export function dotCount(t, sweep, count) {
  const n = Math.max(1, count);
  const phase = sweep > 0 ? (((t % sweep) + sweep) % sweep) / sweep : 0;
  return Math.min(Math.floor(phase * n), n - 1) + 1;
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
 * 照公开事件 `status.changed` 那一份算这一行画什么（蓝图「运行状态行」）：没在回答不写；正在压缩的写「正在压缩上下文」并照旧
 * 画排队消息（不把整行和排队消息一起藏掉，也不挑思考词）；等批准的空着、照样占着地方（2026-10-23 项目主人：「等待批准」删掉），
 * 等回答的写「等待回答」；模型没有响应的重试（`stalled`，W-1138）前面写「模型没有响应」，原话接在后面。
 * @param {any} status `status.changed` 交的；没在回答是 `null`
 * @param {(key: string, fields?: any) => string} t 这个包的字
 * @returns {import('./line.js').PulseState|null}
 */
export function lineState(status, t) {
  if (!status) return null;
  const r = status.retry;
  const retry = r?.stalled ? { ...r, message: r.message ? t('stalled_with', { message: r.message }) : t('stalled') } : r ?? null;
  return {
    id: `${status.session}:${status.turn}`,
    start: status.start,
    beat: status.beat,
    retry,
    queued: status.queued,
    waiting: status.waiting === 'approve' ? '' : status.waiting ? t('waiting_ask') : null,
    compacting: status.compacting ? t('compacting') : null,
    words: status.words ?? null,
    elapsed: status.elapsed,
  };
}
