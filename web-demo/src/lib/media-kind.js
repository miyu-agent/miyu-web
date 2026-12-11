// @ts-check
//! 动图、视频是什么（核心 P-19，蓝图 `web.md`「跟着人格的外观」第 4、6 条）：人格的背景图另收动图（GIF、动态 WebP、APNG）和视频（MP4、WebM）。
//! 照文件头认，同核心（`miyu_tool::picture::{animated, video}`）；GIF 不管几帧都算动图（核心照动图的上限收）。上传时动图、视频不走画布缩图
//! （缩了只剩第一帧），在上限内原样传。`setup` 包（编辑卡片、引导）和 `theme-persona`（铺背景）共用。

/** 认格式看开头多少字节：APNG 的 `acTL` 在 `IDAT` 以前，够了 */
export const MOTION_HEAD = 64 * 1024;

/** @typedef {'video'|'animated'|null} Motion 视频、动图；静态的是 `null` */

/**
 * 开头的字节是什么：视频、动图，还是静态的（别的也是 `null`）。
 * @param {Uint8Array} b 开头的字节（[`MOTION_HEAD`] 个以内） @returns {Motion}
 */
export function motionOf(b) {
  const at = (/** @type {number} */ i, /** @type {string} */ text) => [...text].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b.length >= 8 && at(4, 'ftyp')) return 'video';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return webm(b) ? 'video' : null;
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return 'animated';
  if (b.length > 20 && at(0, 'RIFF') && at(8, 'WEBPVP8X')) return b[20] & 0x02 ? 'animated' : null;
  if (b.length > 8 && b[0] === 0x89 && at(1, 'PNG')) return apng(b) ? 'animated' : null;
  return null;
}

/** EBML 头的 `DocType` 是不是 `webm`（只看前 64 个字节） @param {Uint8Array} b */
function webm(b) {
  const head = b.subarray(0, 64);
  for (let i = 4; i + 1 < head.length; i++) {
    if (head[i] !== 0x42 || head[i + 1] !== 0x82) continue;
    const first = head[i + 2] ?? 0;
    let width = 1;
    while (width <= 8 && !(first & (0x80 >> (width - 1)))) width++;
    if (width > 8) return false;
    let size = first & (0xff >> width);
    for (let k = 1; k < width; k++) size = size * 256 + (head[i + 2 + k] ?? 0);
    const start = i + 2 + width;
    return String.fromCharCode(...head.subarray(start, start + size)) === 'webm';
  }
  return false;
}

/** PNG 在 `IDAT` 以前有没有 `acTL`（APNG） @param {Uint8Array} b */
function apng(b) {
  let at = 8;
  while (at + 8 <= b.length) {
    const size = ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
    const kind = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
    if (kind === 'acTL') return true;
    if (kind === 'IDAT' || kind === 'IEND') return false;
    at += 12 + size;
  }
  return false;
}

/** 一个文件是什么（读开头） @param {Blob} file @returns {Promise<Motion>} */
export async function motionOfFile(file) {
  return motionOf(new Uint8Array(await file.slice(0, MOTION_HEAD).arrayBuffer()));
}

/** 媒体类型是不是视频 @param {string|null|undefined} type */
export const isVideo = (type) => typeof type === 'string' && type.startsWith('video/');

/**
 * 视频的第一帧画成一张图（选焦点的窗口、减少动态效果时用）：交回 `blob:` 地址；读不了的 `null`。
 * @param {string} url
 * @returns {Promise<string|null>}
 */
export function stillOf(url) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;
    const fail = () => resolve(null);
    video.addEventListener('error', fail, { once: true });
    video.addEventListener('loadeddata', () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const g = canvas.getContext('2d');
      if (!g || !canvas.width) return fail();
      g.drawImage(video, 0, 0);
      canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : null), 'image/jpeg', 0.9);
    }, { once: true });
    video.src = url;
  });
}

/**
 * 背景图怎么传：静态的照旧在画布上缩（`shrink`）；动图、视频不过画布（缩了只剩第一帧），不超过 `limit` 的原样传（`raw`），超了的不传
 * （`too_big`，给人一句话）。
 * @param {Motion} motion @param {number} size 字节数 @param {number} limit 动图、视频的上限（字节）
 * @returns {'shrink'|'raw'|'too_big'}
 */
export function uploadPlan(motion, size, limit) {
  if (!motion) return 'shrink';
  return size <= limit ? 'raw' : 'too_big';
}

/**
 * 小图里怎么放一张（2026-12-12 主人要真文件实测时查出：设了减少动态效果，编辑卡片里的动图小图还在动）：视频只露第一帧（`first-frame`）；
 * 系统设了减少动态效果的图换成第一帧的静态图（`still`，[`stillImage`]）；别的照原样（`as-is`，动图照常动）。
 * @param {string|null|undefined} type 媒体类型 @param {boolean} reduce 系统设了减少动态效果
 * @returns {'first-frame'|'still'|'as-is'}
 */
export function thumbOf(type, reduce) {
  if (isVideo(type)) return 'first-frame';
  return reduce ? 'still' : 'as-is';
}

/**
 * 一张图（动图取第一帧）画成静态的，交回 `blob:` 地址；画不了的 `null`。
 * @param {string} url
 * @returns {Promise<string|null>}
 */
export async function stillImage(url) {
  try {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : null), 'image/png'));
  } catch {
    return null;
  }
}
