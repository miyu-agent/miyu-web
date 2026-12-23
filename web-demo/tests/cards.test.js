// @ts-check
//! 回答里的地址（蓝图 `web.md`「读本机文件」「音视频、图片卡片」）：本机路径换成绝对路径；单独一行的媒体地址认成卡片。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { localPath } from '../src/model/paths.js';
import { mediaLine, embedKind } from '../src/model/cards.js';

loadRes();

const WHERE = { home: '/home/me', cwd: '/home/me/proj' };

test('本机路径：绝对路径、~/、file:// 照写，相对路径照工作目录，网上的地址不算', () => {
  assert.equal(localPath('/tmp/a.png', WHERE), '/tmp/a.png');
  assert.equal(localPath('~/pics/a.png', WHERE), '/home/me/pics/a.png');
  assert.equal(localPath('file:///tmp/%E5%9B%BE.png', WHERE), '/tmp/图.png');
  assert.equal(localPath('out/a.png', WHERE), '/home/me/proj/out/a.png');
  assert.equal(localPath('./out/../b.png', WHERE), '/home/me/proj/b.png');
  assert.equal(localPath('https://x.com/a.png', WHERE), null);
  assert.equal(localPath('mailto:a@b.c', WHERE), null);
  assert.equal(localPath('', WHERE), null);
  // 不知道家目录的，~/ 不认
  assert.equal(localPath('~/a.png', { home: null, cwd: '/p' }), null);
});

test('工作目录自己写成 ~/… 的（会话记着人写的样子）：相对路径照家目录接上，不接成 /~/…', () => {
  assert.equal(localPath('out/a.png', { home: '/home/me', cwd: '~/proj' }), '/home/me/proj/out/a.png');
  assert.equal(localPath('a.png', { home: '/home/me', cwd: '~' }), '/home/me/a.png');
  assert.equal(localPath('a.png', { home: null, cwd: '~/proj' }), null);
});

test('Windows 上的本机路径：盘符开头的认，\\ 和 / 一样；相对路径、~/、file:/// 都写成 C:\\…；网络位置不认', () => {
  const win = { home: 'C:\\Users\\me', cwd: 'C:\\Users\\me\\proj', platform: 'windows' };
  assert.equal(localPath('C:\\Users\\me\\a.png', win), 'C:\\Users\\me\\a.png');
  assert.equal(localPath('D:/pics/./x/../a.png', win), 'D:\\pics\\a.png');
  assert.equal(localPath('out/a.png', win), 'C:\\Users\\me\\proj\\out\\a.png');
  assert.equal(localPath('.\\out\\..\\b.png', win), 'C:\\Users\\me\\proj\\b.png');
  assert.equal(localPath('~/pics/a.png', win), 'C:\\Users\\me\\pics\\a.png');
  assert.equal(localPath('~\\pics\\a.png', win), 'C:\\Users\\me\\pics\\a.png');
  assert.equal(localPath('file:///C:/Users/me/%E5%9B%BE.png', win), 'C:\\Users\\me\\图.png');
  assert.equal(localPath('\\\\?\\C:\\Temp\\b.png', win), 'C:\\Temp\\b.png');
  assert.equal(localPath('/Temp/b.png', win), 'C:\\Temp\\b.png', '没写盘符的照工作目录在的那个盘');
  assert.equal(localPath('C:/../../a.png', win), 'C:\\a.png', '越不过盘符');
  assert.equal(localPath('a.png', { ...win, cwd: '~\\proj' }), 'C:\\Users\\me\\proj\\a.png');
  // 网络位置：去问它就会连到别的机器
  assert.equal(localPath('\\\\server\\share\\a.png', win), null);
  assert.equal(localPath('//server/share/a.png', win), null);
  assert.equal(localPath('file://server/share/a.png', win), null);
  // 网上的地址、没带斜杠的盘符照旧不算
  assert.equal(localPath('https://x.com/a.png', win), null);
  assert.equal(localPath('C:a.png', win), null);
  // 别的系统上盘符不是路径
  assert.equal(localPath('C:\\Users\\me\\a.png', WHERE), null);
});

test('单独一行的媒体地址：光地址、[说明](地址)，照扩展名分视频、音频、图片', () => {
  assert.deepEqual(mediaLine('/tmp/clip.MP4'), { kind: 'video', target: '/tmp/clip.MP4', label: 'clip.MP4' });
  assert.deepEqual(mediaLine('  [演示](~/a/demo.webm)  '), { kind: 'video', target: '~/a/demo.webm', label: '演示' });
  assert.deepEqual(mediaLine('https://x.com/song.mp3?t=1'), { kind: 'audio', target: 'https://x.com/song.mp3?t=1', label: 'song.mp3' });
  assert.equal(mediaLine('out/chart.png').kind, 'image');
  // Windows 的：盘符里的冒号不当中文一句话里的标点，名字照 \ 断
  assert.deepEqual(mediaLine('C:\\out\\chart.png'), { kind: 'image', target: 'C:\\out\\chart.png', label: 'chart.png' });
});

test('不是单独一行的、不认得扩展名的、句子里的，都不是卡片', () => {
  assert.equal(mediaLine('看这个 /tmp/clip.mp4'), null);
  // 中文的一句话里没有空格：前面有说明、冒号的不是相对路径（2026-12-11 主人：被拼到工作目录后面，画成载入失败的图）
  assert.equal(mediaLine('文件在这里：/home/me/Downloads/catgirl-logo-cutout.png'), null);
  assert.equal(mediaLine('窝另外还留了一个严格几何圆形裁剪版：/home/me/Downloads/catgirl-logo-circle.png'), null);
  assert.equal(mediaLine('结果:out/chart.png'), null);
  assert.equal(mediaLine('截图，见附件.png'), null);
  assert.equal(mediaLine('/tmp/notes.md'), null);
  assert.equal(mediaLine('[说明](/tmp/a.mp4) 后面还有字'), null);
  assert.equal(mediaLine('```'), null);
  assert.equal(mediaLine(''), null);
});

test('![说明](地址) 照扩展名：图片、视频、音频各画各的；没有扩展名的照图；别的扩展名（网页、文档）不是图，交 null 照链接写（2026-10-01）', () => {
  assert.equal(embedKind('out/chart.PNG'), 'image');
  assert.equal(embedKind('https://x.com/pic?id=3'), 'image');
  assert.equal(embedKind('~/a/demo.webm'), 'video');
  assert.equal(embedKind('song.mp3#t=1'), 'audio');
  assert.equal(embedKind('pelican-bicycle-anim.html'), null);
  assert.equal(embedKind('/tmp/notes.md'), null);
});
