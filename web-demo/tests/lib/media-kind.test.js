// @ts-check
//! 人格背景的动图、视频（核心 P-19，蓝图「跟着人格的外观」第 4、6 条）：照文件头认，同核心；上传时动图、视频原样传，超了上限的不传。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motionOf, isVideo, uploadPlan } from '../../src/lib/media-kind.js';

const bytes = (/** @type {(number|string)[]} */ ...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [p])));
/** PNG 的一块（长度、类型、内容、校验填 0） @param {string} kind @param {number} n */
const chunk = (kind, n) => [0, 0, 0, n, kind, ...new Array(n + 4).fill(0)];
/** 扩展格式的 WebP @param {number} flags */
const webp = (flags) => bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8X', 10, 0, 0, 0, flags, 0, 0, 0, 9, 0, 0, 9, 0, 0);
/** EBML 头，DocType 是 `doc` @param {string} doc */
const ebml = (doc) => bytes(0x1a, 0x45, 0xdf, 0xa3, 0x80 | (doc.length + 7), 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x80 | doc.length, doc);

test('视频：MP4 照 ftyp，WebM 照 EBML 头的 DocType；MKV 不算', () => {
  assert.equal(motionOf(bytes(0, 0, 0, 0x18, 'ftypisom', 0, 0)), 'video');
  assert.equal(motionOf(ebml('webm')), 'video');
  assert.equal(motionOf(ebml('matroska')), null);
  assert.equal(isVideo('video/mp4'), true);
  assert.equal(isVideo('image/gif'), false);
  assert.equal(isVideo(null), false);
});

test('动图：GIF 都算，WebP 看动画位，PNG 看 IDAT 以前有没有 acTL；JPEG、静态的不算', () => {
  assert.equal(motionOf(bytes('GIF89a', 1, 0, 1, 0)), 'animated');
  assert.equal(motionOf(bytes('GIF87a')), 'animated');
  assert.equal(motionOf(webp(0x02)), 'animated');
  assert.equal(motionOf(webp(0x10)), null);
  const sig = [0x89, 'PNG\r\n', 0x1a, '\n'];
  assert.equal(motionOf(bytes(...sig, ...chunk('IHDR', 13), ...chunk('acTL', 8), ...chunk('IDAT', 4))), 'animated');
  assert.equal(motionOf(bytes(...sig, ...chunk('IHDR', 13), ...chunk('IDAT', 4), ...chunk('acTL', 8))), null, 'IDAT 以后的不算');
  assert.equal(motionOf(bytes(0xff, 0xd8, 0xff, 0xe0)), null);
  assert.equal(motionOf(new Uint8Array()), null);
});

test('上传：静态图照旧缩；动图、视频在上限内原样传，超了的不传', () => {
  const limit = 20 * 1024 * 1024;
  assert.equal(uploadPlan(null, 30 * 1024 * 1024, limit), 'shrink', '静态的照旧缩到上限以内');
  assert.equal(uploadPlan('animated', limit, limit), 'raw', '正好在线上的传');
  assert.equal(uploadPlan('video', 1024, limit), 'raw');
  assert.equal(uploadPlan('video', limit + 1, limit), 'too_big');
  assert.equal(uploadPlan('animated', limit + 1, limit), 'too_big');
});

test('小图（2026-12-12 真文件实测）：系统设了减少动态效果的，图换成第一帧的静态图；视频本来就只露第一帧；没设的照原样', async () => {
  const { thumbOf } = await import('../../src/lib/media-kind.js');
  assert.equal(thumbOf('image/png', true), 'still', 'APNG 这类在小图里也不许动');
  assert.equal(thumbOf('image/gif', true), 'still');
  assert.equal(thumbOf('image/webp', false), 'as-is');
  assert.equal(thumbOf('video/mp4', true), 'first-frame');
  assert.equal(thumbOf('video/webm', false), 'first-frame');
});
