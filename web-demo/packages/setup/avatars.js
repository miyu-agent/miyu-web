// @ts-check
//! 人格的头像（核心 P-5）、背景图（核心 P-6，`personas.md`）、深色背景图（核心 P-18）：列表、`persona.get` 里只有版本（图的 SHA-256
//! 前 16 位），图经 `persona.avatar`、`persona.background`、`persona.background_dark` 取（base64），照「人格 + 版本」缓存成 blob 地址，版本变了重取。读到了叫一声（列表、对话区
//! 她那一轮的头、对话区的背景重画）。换：选一张图，长边大于设置项（头像 `avatar_side` 512、背景图 `background_side` 2560）的先在浏览器里
//! 缩小（核心收头像 1 MiB、1024 像素以内，背景图 5 MiB、4096 像素以内），传成 blob，再 `persona.set` 带 `avatar` / `background: {blob}`；
//! 移除是 `{unset: true}`。
//!
//! 动图、视频（核心 P-19）：回应不带整张的 `data`（几十 MiB 装不进一行），带 `blob`，照宿主的 blob 地址（`ctx.host.blobUrl`，桥的 `/blob`，能拖进度）
//! 给 `<video>`、`<img>`；带 `data` 的（不超过 5 MiB 的图）照旧解成 `blob:` 地址，顺手照开头认是不是动图。

import { upload } from '../../src/lib/upload.js';
import { motionOf, motionOfFile, isVideo, uploadPlan } from '../../src/lib/media-kind.js';

/** @typedef {{url: string, type: string, motion: import('../../src/lib/media-kind.js').Motion}} Shown 一张取到了的：地址、媒体类型、动不动 */

/** 核心收的几种图 */
const KINDS = ['image/png', 'image/jpeg', 'image/webp'];
/** 核心收静态背景图的上限（P-6：5 MiB，`blob.put` 收图就封在 5 MiB）：缩小以后还超的再压 */
const BACKGROUND_BYTES = 5 * 1024 * 1024;
/** 选背景图的框收哪几种：图，另有动图、视频（核心 P-19） */
export const BACKGROUND_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,image/*';

/** 动图、视频太大，不传（给人看的那一句在 `message` 里） */
export class TooBigMotion extends Error {}

/**
 * 要传的那张背景图（核心 P-19）：静态图照旧在画布上缩（[`shrink`]）；动图、视频不过画布（缩了只剩第一帧、视频画不上去），不超过设置项
 * `motion_mib`（100，核心 P-20）的原样传，超了的不传、说一句。
 * @param {File|Blob} file @param {{background_side: number, motion_mib: number}} cfg @param {(key: string, fields?: any) => string} t
 * @returns {Promise<Blob>}
 */
export async function backgroundBlob(file, cfg, t) {
  const limit = (Number(cfg.motion_mib) || 100) * 1024 * 1024;
  const plan = uploadPlan(await motionOfFile(file), file.size, limit);
  if (plan === 'raw') return file;
  if (plan === 'too_big') throw new TooBigMotion(t('edit.motion_too_big', { n: Math.round(limit / 1024 / 1024) }));
  return shrink(file, cfg.background_side, { fallback: 'image/jpeg', maxBytes: BACKGROUND_BYTES });
}

export class PersonaImages {
  /**
   * @param {any} core 核心的连接 @param {() => void} changed 读到了一张新的（重画）
   * @param {'avatar'|'background'|'background_dark'} [kind] 头像、背景图还是深色背景图（方法名、回应里版本那一格都照它）
   * @param {(hash: string, type: string) => (Promise<string>|string|undefined)} [blobUrl] 宿主给 blob 的地址（核心 P-19：大的照它取）
   */
  constructor(core, changed, kind = 'avatar', blobUrl = () => undefined) {
    this.core = core;
    this.changed = changed;
    this.kind = kind;
    this.blobUrl = blobUrl;
    /** `人格@版本` → 取到了的那张 @type {Map<string, Shown>} */
    this.shown = new Map();
    /** 正在取的 @type {Set<string>} */
    this.loading = new Set();
  }

  /** 这个人格这个版本的图的地址：缓存里有的交回，没有的去取（取到了叫 `changed`），先交 `null`。 @param {string} id @param {string|null|undefined} version */
  url(id, version) {
    return this.entry(id, version)?.url ?? null;
  }

  /** 同 [`url`]，连媒体类型、动不动一起交。 @param {string} id @param {string|null|undefined} version @returns {Shown|null} */
  entry(id, version) {
    if (!version) return null;
    const key = `${id}@${version}`;
    const got = this.shown.get(key);
    if (got) return got;
    if (!this.loading.has(key)) this.fetch(id, key);
    return null;
  }

  /** @param {string} id @param {string} key */
  async fetch(id, key) {
    this.loading.add(key);
    try {
      const got = await this.core.request(`persona.${this.kind}`, { persona: id });
      const type = String(got?.media_type ?? 'image/jpeg');
      /** @type {Shown|null} */
      let shown = null;
      if (got?.data) {
        const bytes = Uint8Array.from(atob(got.data), (c) => c.charCodeAt(0));
        shown = { url: URL.createObjectURL(new Blob([bytes], { type })), type, motion: isVideo(type) ? 'video' : motionOf(bytes) };
      } else if (got?.blob) {
        // 不带整张的只有视频和超过 5 MiB 的动图（核心 P-19）
        const url = await this.blobUrl(got.blob, type);
        if (url) shown = { url, type, motion: isVideo(type) ? 'video' : 'animated' };
      }
      if (!shown) return;
      this.shown.set(`${id}@${got[this.kind]}`, shown);
      this.changed();
    } catch {
      // 取不到的照没有画（头像画名字的第一个字，背景图不铺）
    } finally {
      this.loading.delete(key);
    }
  }
}

/**
 * 要传的那张图（2026-10-11 项目主人定：各个头先缩小再传，核心的上限只当兜底）：核心收的类型、长边不超过 `side`、不比 `maxBytes` 大的照原样；
 * 别的在浏览器里照比例画到长边 `side` 的画布上重新存：先存 WebP，浏览器存不了的存 `fallback`（头像 PNG，背景图 JPEG），还比 `maxBytes`
 * 大的存成 JPEG（透明的地方铺白）。都超的交最小的那一份，由核心照上限拒（写它的原话）。
 * @param {Blob} file @param {number} side 长边最多多少像素 @param {{fallback?: string, maxBytes?: number}} [opts]
 * @returns {Promise<Blob>}
 */
export async function shrink(file, side, opts = {}) {
  const max = opts.maxBytes ?? Infinity;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && KINDS.includes(file.type) && file.size <= max) {
    bitmap.close();
    return file;
  }
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  /** 画一张、存成这一种；JPEG 没有透明，先铺白 @param {string} type @param {number} quality */
  const encode = (type, quality) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return Promise.resolve(null);
    if (type === 'image/jpeg') {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
    }
    g.drawImage(bitmap, 0, 0, w, h);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b?.type === type ? b : null), type, quality));
  };
  const tried = [];
  for (const [type, quality] of [['image/webp', 0.9], [opts.fallback ?? 'image/png', 0.9], ['image/jpeg', 0.8]]) {
    const got = /** @type {Blob|null} */ (await encode(type, quality));
    if (!got) continue;
    if (got.size <= max) {
      bitmap.close();
      return got;
    }
    tried.push(got);
  }
  bitmap.close();
  if (!tried.length) throw new Error('canvas');
  return tried.reduce((a, b) => (b.size < a.size ? b : a));
}

/**
 * 传成 blob：分块上传（`blob.open`、`blob.write`、`blob.close`），交回内容哈希。
 * @param {any} core @param {Blob} blob
 * @param {{chunk: number, tries: number, purpose?: string, progress?: (received: number) => void, signal?: AbortSignal}} limits 一块多大、接几次；
 *   背景照 `persona_background` 的用途传、报进度、能取消（核心 P-20，`upload.js`）
 * @param {string} [name] 起名用（`avatar`、`background`）
 * @returns {Promise<string>}
 */
export async function store(core, blob, limits, name = 'avatar') {
  const request = (/** @type {string} */ method, /** @type {any} */ params) => core.request(method, params);
  const read = async (/** @type {number} */ offset, /** @type {number} */ length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
  const got = await upload(request, { name: `${name}.${blob.type.split('/')[1] ?? 'png'}`, size: blob.size }, blob.type || null, read, limits);
  return got.blob;
}
