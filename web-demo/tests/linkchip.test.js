// @ts-check
//! 段尾链接的小标签（蓝图 `web.md`「链接卡片」第 6 条）：哪几个链接算段尾、标签上写什么。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chipLabel, githubName, hostOf, trailingLinks } from '../src/model/linkchip.js';

const text = (/** @type {string} */ t) => ({ kind: /** @type {const} */ ('text'), text: t });
const a = (/** @type {string} */ href) => ({ kind: /** @type {const} */ ('a'), href });
const br = { kind: /** @type {const} */ ('br') };
const other = { kind: /** @type {const} */ ('other') };

test('段尾：一段话最后紧跟着的一个或几个链接，中间的空白、换行不挡', () => {
  assert.deepEqual(trailingLinks([text('Tokio 用得最多。'), a('https://github.com/tokio-rs/tokio')]), [1]);
  assert.deepEqual(trailingLinks([text('对照这两份：'), a('https://deepwiki.com/x'), text(' '), a('https://docs.rs/x')]), [1, 3]);
  assert.deepEqual(trailingLinks([text('看这个视频'), br, a('https://b23.tv/x'), text('\n')]), [2]);
  assert.deepEqual(trailingLinks([other, a('https://example.com')]), [1], '前面是加粗、代码这些也算有字');
});

test('不算段尾：句子中间的、整段只有链接的、不是网页的', () => {
  assert.deepEqual(trailingLinks([text('比如 '), a('https://tokio.rs'), text(' 这样。')]), [], '后面还有字');
  assert.deepEqual(trailingLinks([a('https://github.com/rust-lang/rust')]), [], '整段一个链接：链接卡片');
  assert.deepEqual(trailingLinks([a('https://a.com'), text(' '), a('https://b.com')]), [], '整段一串链接');
  assert.deepEqual(trailingLinks([text('写信给 '), a('mailto:x@example.com')]), []);
  assert.deepEqual(trailingLinks([text('本机的 '), a('file:///tmp/a.md')]), []);
  assert.deepEqual(trailingLinks([text('只有字')]), []);
  assert.deepEqual(trailingLinks([]), []);
});

test('表格的格子：整格只有链接的也算（放不下卡片）；格子中间的照旧不算', () => {
  assert.deepEqual(trailingLinks([a('https://github.com/tokio-rs/tokio')], { alone: true }), [0]);
  assert.deepEqual(trailingLinks([a('https://a.com'), text(' '), a('https://b.com')], { alone: true }), [0, 2]);
  assert.deepEqual(trailingLinks([text('见 '), a('https://smol.rs'), text(' 的说明')], { alone: true }), []);
  assert.deepEqual(trailingLinks([text('—')], { alone: true }), []);
});

test('GitHub：仓库写 owner/repo，issue、PR 带编号；站点自己的页面不算', () => {
  assert.equal(githubName('https://github.com/tokio-rs/tokio'), 'tokio-rs/tokio');
  assert.equal(githubName('https://github.com/tokio-rs/tokio/tree/master/tokio/src'), 'tokio-rs/tokio');
  assert.equal(githubName('https://github.com/rust-lang/rust/issues/12345'), 'rust-lang/rust#12345');
  assert.equal(githubName('https://github.com/rust-lang/rust/pull/678#discussion'), 'rust-lang/rust#678');
  assert.equal(githubName('https://github.com/user/repo.git'), 'user/repo');
  assert.equal(githubName('https://github.com/topics/rust'), null);
  assert.equal(githubName('https://github.com/torvalds'), null, '只有用户名');
  assert.equal(githubName('https://gitlab.com/a/b'), null);
  assert.equal(githubName('不是地址'), null);
});

test('标签上写什么：GitHub 写仓库名，别的写标题，没有标题写网站名，再没有写主机名', () => {
  assert.equal(chipLabel('https://github.com/tokio-rs/tokio', { title: 'GitHub - tokio-rs/tokio: A runtime', site: 'GitHub' }), 'tokio-rs/tokio');
  assert.equal(chipLabel('https://docs.rs/tokio', { title: ' tokio - Rust ', site: 'docs.rs' }), 'tokio - Rust');
  assert.equal(chipLabel('https://www.bilibili.com/video/BV1', { title: '', site: '哔哩哔哩' }), '哔哩哔哩');
  assert.equal(chipLabel('https://www.bilibili.com/video/BV1', null), 'bilibili.com', '还没取回');
  assert.equal(chipLabel('https://deepwiki.com/x', { title: null, site: null }), 'deepwiki.com');
});

test('主机名去掉 www.，认不出的是空串', () => {
  assert.equal(hostOf('https://www.example.com/a'), 'example.com');
  assert.equal(hostOf('坏的'), '');
});

test('表格一格里的小标签最宽到格子宽，正文里照旧最宽 18em（2026-12-12 主人：表格那一列空着，owner/repo 照样被截成「…」）', () => {
  const css = readFileSync(new URL('../styles/media.css', import.meta.url), 'utf8');
  assert.match(css, /\.markdown-body a\.link-chip \{[^}]*max-width: min\(18em, 100%\)/, '正文照旧 18em');
  const cell = css.match(/\.markdown-body :is\(td, th\) a\.link-chip \{[^}]*\}/)?.[0] ?? '';
  assert.match(cell, /max-width: 100%/, '表格里最宽到格子宽');
});
