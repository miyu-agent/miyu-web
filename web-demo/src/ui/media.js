// @ts-check
//! 图片、视频、音频卡片（蓝图 `web.md`「图片」「音视频、图片卡片」）：照旧版 `app.js:4867-4891`（视频）、`6455-6535`（图片）、
//! `shared.js:97-290`（音频播放器）。地址由调用的一方给（本机的经宿主换，可能要等：交 `Promise`；网上的照原样）。
//!
//! - 图片：最宽最高 250px，按图的宽高先占好地方；点开是灯箱；读不出来的写一句，本机的再写按哪个路径找的。
//! - 表情包（她发出去的、`sticker` 的）：长边照 `layout.json` 的 `sticker`，不放大；不铺底、不罩黑、点不开。
//! - 视频：原生控制条，右上角一个全页播放的按钮（悬停才露），下面一行说明。
//! - 音频：旧版的自制播放器：封面块、名字、时长；播放、进度条（点、拖、左右键 5 秒）、静音、音量、下载。

import { h, icon, replace, setUrl } from './dom.js';
import { res, t } from '../util/res.js';
import { openExternal } from '../core/host.js';

/** 写上地址（可能要等，`setUrl`）再交回这个元素。 @template {Element} E @param {E} el @param {string} attr @param {string|Promise<string>} url */
const withUrl = (el, attr, url) => {
  setUrl(el, attr, url);
  return el;
};

/** 比这还瘦（宽比高）的图算长图：缩略图定宽、高到上限，从顶上裁（2026-11-22 主人：很长的竖截图缩成一根细条，看不出是什么） */
export const TALL = 1 / 2;

/**
 * 一张图（`.conversation-media`）。知道宽高的先按比例占好地方，图来了不跳；长图（[`TALL`]）照最大边长的一半定宽、从顶上裁，
 * 点开照旧看原图。
 * @param {{url: string|Promise<string>, name?: string, alt?: string, width?: number, height?: number, workspace?: () => void, lightbox?: () => any, tried?: string, download?: string|Promise<string>, vector?: boolean}} what
 *   `lightbox` 交回现在的灯箱（软件包 lightbox 的服务；没装是 `undefined`）；`tried` 本机的图按哪个路径找（读不出来时写出来）；
 *   `alt` 一句描述（她发出去的图带的）：写进图的 alt，读不出来时写在那一句下面；`workspace` 给了的灯箱里多「在右栏打开」；
 *   `download` 下载用的地址（blob 的要带名字，没给的照图的地址）；`vector` 是矢量图（没给的照名字的后缀认）
 */
export function imageCard(what) {
  const vector = what.vector ?? /\.svg$/i.test(what.name ?? '');
  // 矢量图不懒加载：只写了 viewBox 的 SVG 载入以前是 0 高，Firefox 不去取 0 大小的懒加载的图，就一直不出来
  const img = /** @type {HTMLImageElement} */ (h('img', { alt: what.alt ?? what.name ?? '', loading: vector ? null : 'lazy', decoding: 'async' }));
  /** 点开时用的地址：要等的等到了才有 */
  let url = typeof what.url === 'string' ? what.url : '';
  setUrl(img, 'src', what.url).then((u) => { url = u; });
  /** 下载的地址：给了的等它到了才有 */
  let download = '';
  if (what.download) Promise.resolve(what.download).then((u) => { download = u; });
  const fallback = h('div.conversation-media-fallback', { hidden: true }, icon('circle-alert'), h('span', t('media.image_failed')),
    what.alt ? h('span.conversation-media-alt', what.alt) : null, what.tried ? h('span.conversation-media-tried', what.tried) : null);
  const ratio = what.width && what.height && what.width / what.height;
  const tall = !!ratio && ratio < TALL;
  const visual = h(`div.conversation-media-visual${tall ? '.is-tall' : ratio && ratio > 0.05 && ratio < 20 ? '.has-aspect' : ''}`,
    { role: 'button', tabindex: '0', title: what.name ?? '', style: ratio && !tall ? `aspect-ratio: ${what.width} / ${what.height}` : null }, img, fallback);
  // 不知道宽高的：图到了再看是不是长图
  if (!ratio) {
    img.addEventListener('load', () => {
      if (img.naturalWidth && img.naturalHeight && img.naturalWidth / img.naturalHeight < TALL) visual.classList.add('is-tall');
    }, { once: true });
  }
  img.addEventListener('error', () => {
    img.remove();
    fallback.hidden = false;
    visual.removeAttribute('role');
  }, { once: true });
  // 点开：有灯箱（软件包 lightbox）在灯箱里看，没有的经宿主在外面开
  const open = () => {
    if (!img.isConnected) return;
    const box = what.lightbox?.();
    if (!url) return;
    if (box) box.open({ url, name: what.name, workspace: what.workspace, download: download || undefined, vector });
    else openExternal(url);
  };
  visual.addEventListener('click', open);
  visual.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  });
  // 矢量图照最宽画、高照它的比例：只写了 viewBox 的 SVG 不给卡片撑宽，卡片照图的宽收拢会收成 0（2026-10-31 项目主人：SVG 显示不出来）
  return h(`figure.conversation-media${vector ? '.is-vector' : ''}`, visual);
}

/**
 * 一张表情包（`.conversation-media.is-sticker`）：长边照 `layout.json` 的 `sticker`，小的不放大，按宽高写死大小（图来了不跳）；
 * 透明的照原样，不铺底、不罩黑，点不开。读不出来的同 `imageCard`。
 * @param {{url: string|Promise<string>, width: number, height: number, alt?: string}} what
 */
export function stickerCard(what) {
  const img = /** @type {HTMLImageElement} */ (h('img', { alt: what.alt ?? '', decoding: 'async' }));
  setUrl(img, 'src', what.url);
  const [width, height] = stickerSize(what.width, what.height, res.layout.sticker);
  const fallback = h('div.conversation-media-fallback', { hidden: true }, icon('circle-alert'), h('span', t('media.image_failed')),
    what.alt ? h('span.conversation-media-alt', what.alt) : null);
  // 宽写在外框 figure 上、内层占满宽（同 `.has-aspect` / `.is-vector`）：外层若留着 `fit-content`、内层写 `min(100%, Npx)` 是循环百分比，
  // Firefox 162 算内在尺寸时当 0，整张表情包塌成 0x0；宽定在外框上，窄屏下也能按比例一起缩
  const visual = h('div.conversation-media-visual', { style: `aspect-ratio: ${width} / ${height}` }, img, fallback);
  img.addEventListener('error', () => {
    img.remove();
    fallback.hidden = false;
    visual.style.removeProperty('aspect-ratio');
  }, { once: true });
  return h('figure.conversation-media.is-sticker', { style: `width: min(100%, ${width}px)` }, visual);
}

/** 表情包画多大：长边缩到 `long`，比它小的照原样。 @param {number} width @param {number} height @param {number} long @returns {[number, number]} */
export function stickerSize(width, height, long) {
  const k = Math.min(1, long / Math.max(width, height, 1));
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
}

/**
 * 一段视频（`.video-card`）：原生控制条；右上角的按钮铺满整页再点收回。
 * @param {{url: string|Promise<string>, name: string}} what
 */
export function videoCard(what) {
  const video = h('video', { controls: true, preload: 'metadata', playsinline: true });
  setUrl(video, 'src', what.url);
  const shell = h('div.video-shell', video);
  // 铺满窗口（不是浏览器的全屏，那个在控制条里）：再点收回
  const full = h('button.vfs-btn', { type: 'button', title: t('media.fill_window'), 'aria-label': t('media.fill_window') }, icon('maximize-2'));
  full.addEventListener('click', () => {
    const on = shell.classList.toggle('is-webfs');
    replace(full, icon(on ? 'minimize-2' : 'maximize-2'));
    const label = t(on ? 'media.fill_restore' : 'media.fill_window');
    full.title = label;
    full.setAttribute('aria-label', label);
  });
  shell.append(full);
  return h('div.video-card', shell, h('div.video-caption', { title: what.name }, what.name));
}

/**
 * 一段音频：旧版的自制播放器（`shared.js:97-290`）。
 * @param {{url: string|Promise<string>, name: string, download?: string|Promise<string>}} what `download` 是下载的地址，没有的不画下载
 */
export function audioCard(what) {
  const audio = /** @type {HTMLAudioElement} */ (h('audio', { preload: 'metadata' }));
  setUrl(audio, 'src', what.url);
  const meta = h('div.media-audio-meta', '--:--');
  const play = h('button.media-audio-play', { type: 'button' });
  const now = h('span.media-audio-time', '0:00');
  const total = h('span.media-audio-time', '--:--');
  const fill = h('div.media-audio-track-fill');
  const track = h('div.media-audio-track.is-static', { role: 'slider', tabindex: '0', 'aria-label': t('media.progress'), 'aria-valuemin': '0', 'aria-valuenow': '0' }, fill);
  const mute = h('button.media-audio-icon-btn', { type: 'button' });
  const volume = /** @type {HTMLInputElement} */ (h('input.media-audio-volume', { type: 'range', min: '0', max: '1', step: '0.05', value: '1', title: t('media.volume'), 'aria-label': t('media.volume') }));
  const download = what.download
    ? withUrl(h('a.media-audio-icon-btn', { download: what.name, title: t('media.download'), 'aria-label': t('media.download') }, icon('download')), 'href', what.download)
    : null;
  const card = h('div.media-audio-card',
    h('div.media-audio-head', h('div.media-audio-cover', icon('music')), h('div.media-audio-info', h('div.media-audio-name', { title: what.name }, what.name), meta)),
    h('div.media-audio-controls', play, now, track, total, mute, volume, download),
    audio);

  const label = (el, name, text) => {
    replace(el, icon(name));
    el.title = text;
    el.setAttribute('aria-label', text);
  };
  const syncPlay = () => {
    const playing = !audio.paused && !audio.ended;
    label(play, playing ? 'pause' : 'play', t(playing ? 'media.pause' : 'media.play'));
    card.classList.toggle('is-playing', playing);
  };
  const syncDuration = () => {
    const d = audio.duration;
    const known = Number.isFinite(d) && d > 0;
    track.classList.toggle('is-static', !known);
    if (!known) return;
    total.textContent = clock(d);
    meta.textContent = clock(d);
    track.setAttribute('aria-valuemax', String(Math.floor(d)));
  };
  const syncProgress = () => {
    const d = audio.duration;
    const ratio = Number.isFinite(d) && d > 0 ? audio.currentTime / d : 0;
    fill.style.width = `${(Math.min(Math.max(ratio, 0), 1) * 100).toFixed(2)}%`;
    now.textContent = clock(audio.currentTime);
    track.setAttribute('aria-valuenow', String(Math.floor(audio.currentTime || 0)));
  };
  const syncVolume = () => {
    const muted = audio.muted || audio.volume === 0;
    label(mute, muted ? 'volume-x' : 'volume-2', t(muted ? 'media.unmute' : 'media.mute'));
    volume.value = String(audio.muted ? 0 : audio.volume);
  };
  play.addEventListener('click', () => {
    if (audio.paused || audio.ended) audio.play().catch((err) => console.error(`放不了 ${what.name}：${err.message}`));
    else audio.pause();
  });
  mute.addEventListener('click', () => { audio.muted = !audio.muted; });
  volume.addEventListener('input', () => {
    audio.volume = Number(volume.value);
    audio.muted = audio.volume === 0;
  });
  for (const e of ['play', 'pause', 'ended']) audio.addEventListener(e, syncPlay);
  audio.addEventListener('loadedmetadata', () => { syncDuration(); syncProgress(); });
  audio.addEventListener('durationchange', syncDuration);
  audio.addEventListener('timeupdate', syncProgress);
  audio.addEventListener('volumechange', syncVolume);
  audio.addEventListener('error', () => {
    meta.textContent = t('media.audio_failed');
    card.classList.add('is-error');
  });

  // 进度条：点、拖到哪放到哪；左右键跳几秒照 `cards.json` 的 `seek_seconds`，空格、回车播放暂停
  const seek = (x) => {
    const d = audio.duration;
    const box = track.getBoundingClientRect();
    if (!Number.isFinite(d) || d <= 0 || box.width <= 0) return;
    audio.currentTime = Math.min(Math.max((x - box.left) / box.width, 0), 1) * d;
    syncProgress();
  };
  let dragging = false;
  track.addEventListener('pointerdown', (e) => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    dragging = true;
    track.classList.add('is-scrubbing');
    track.setPointerCapture(e.pointerId);
    seek(e.clientX);
    e.preventDefault();
  });
  track.addEventListener('pointermove', (e) => { if (dragging) seek(e.clientX); });
  const stop = (/** @type {PointerEvent} */ e) => {
    if (!dragging) return;
    dragging = false;
    track.classList.remove('is-scrubbing');
    if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId);
  };
  track.addEventListener('pointerup', stop);
  track.addEventListener('pointercancel', stop);
  track.addEventListener('keydown', (e) => {
    const d = audio.duration;
    if (e.key === ' ' || e.key === 'Enter') play.click();
    else if (!Number.isFinite(d) || d <= 0) return;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') audio.currentTime = Math.min(audio.currentTime + res.cards.seek_seconds, d);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') audio.currentTime = Math.max(audio.currentTime - res.cards.seek_seconds, 0);
    else return;
    e.preventDefault();
  });
  syncPlay();
  syncVolume();
  return card;
}

/** 播放器上的时间：`m:ss`，一小时以上 `h:mm:ss`。 */
function clock(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const pad = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(s / 3600);
  return hours ? `${hours}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
