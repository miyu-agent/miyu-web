// @ts-check
//! 动图、视频那一层（核心 P-19，蓝图 `web.md`「跟着人格的外观」第 6 条）：静态图照旧铺成 `.app-shell` 的 CSS 背景；动图、视频另放一层
//! （`<img>`、`<video>`），排在整页最底下、底色那一层上面，上面盖人格的底色（透明度），模糊用 CSS 的 `filter`（动图、视频没法预先糊好，
//! 每一帧都要糊：耗电是用的人自己选的，2026-12-11 项目主人），焦点用 `object-position`（都照页面根上的变量，`style.css`）。
//! 视频静音、循环、不全屏地放；标签页到后台、窗口最小化时停，回来接着放；`still` 的（系统设了减少动态效果）停在第一帧。

import { h } from '../../src/lib/dom.js';

export class MotionLayer {
  constructor() {
    /** 这一层（不在页面上的是 `null`） @type {HTMLElement|null} */
    this.el = null;
    /** 铺着的那个 `<video>`、`<img>` @type {HTMLVideoElement|HTMLImageElement|null} */
    this.media = null;
    /** 铺着的是哪个地址、是不是视频 */
    this.src = '';
    this.still = false;
  }

  /**
   * 铺上这一张（同一张只换停不停）。
   * @param {{url: string, video: boolean, still: boolean}} want
   */
  show(want) {
    if (!this.el) {
      const shell = document.querySelector('.app-shell');
      this.el = h('div.persona-motion', { 'aria-hidden': 'true' }, h('div.persona-motion-veil'));
      if (shell) shell.prepend(this.el);
      else document.body.prepend(this.el);
    }
    const key = `${want.video ? 'v' : 'i'}\n${want.url}`;
    if (key !== this.src) {
      this.src = key;
      this.media?.remove();
      this.media = want.video ? this.video(want.url) : h('img.persona-motion-media', { src: want.url, alt: '', decoding: 'async' });
      this.el.prepend(this.media);
    }
    this.still = want.still;
    this.play();
  }

  /** 一个静音、循环、不全屏放的视频 @param {string} url @returns {HTMLVideoElement} */
  video(url) {
    const video = /** @type {HTMLVideoElement} */ (h('video.persona-motion-media', { muted: true, loop: true, playsinline: true, preload: 'auto' }));
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = true;
    video.disablePictureInPicture = true;
    video.src = url;
    return video;
  }

  /** 照现在该不该动放、停：到后台、`still` 的停（`still` 的回到第一帧）。 */
  play() {
    const video = this.media instanceof HTMLVideoElement ? this.media : null;
    if (!video) return;
    if (this.still) {
      video.pause();
      if (video.currentTime) video.currentTime = 0;
    } else if (document.hidden) {
      video.pause();
    } else {
      // 浏览器不让放的（没有静音、省电模式）：停在第一帧，不报错
      video.play().catch(() => {});
    }
  }

  /** 拿掉这一层。 */
  clear() {
    this.el?.remove();
    this.el = null;
    this.media = null;
    this.src = '';
  }
}
