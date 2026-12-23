// @ts-check
//! 会话信息卡的工作区那一行（软件包 setup，蓝图 `web.md`「对话区左上角」；2026-12-23 主人：「无法打开会话工作区文件夹」）：行末的图标打开那个文件夹，
//! 点整行照旧更换工作区（W-1072）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRes } from '../support.js';
import { withPage, settle, FakeElement } from '../page.js';
import { workspaceRow } from '../../packages/setup/folders.js';
import { Menu } from '../../packages/setup/menu.js';
import { fileOpener } from '../../src/lib/open-file.js';
import { localPath } from '../../src/model/paths.js';
import { t } from '../../src/util/res.js';

loadRes();
const manifest = JSON.parse(readFileSync(new URL('../../packages/setup/manifest.json', import.meta.url), 'utf8'));
const words = (/** @type {string} */ lang) => (/** @type {string} */ key) => key.split('.').reduce((at, k) => at?.[k], manifest.text[lang]);

/**
 * 真的菜单里画这一行 @param {{dir: string|null, local?: boolean, reply?: any}} o
 */
function card({ dir, local = true, reply = { ok: true } }) {
  const log = /** @type {string[]} */ ([]);
  const files = fileOpener({ files: { local: () => local, reveal: async (/** @type {string} */ p) => { log.push(`reveal ${p}`); return reply; } },
    resolve: (p) => localPath(p, { home: '/home/me', cwd: '/w' }), copy: (p) => { log.push(`copy ${p}`); }, say: (text) => { log.push(`say ${text}`); }, t });
  const menu = new Menu('返回');
  menu.show(/** @type {any} */ (new FakeElement('button')), { title: '', below: true, rows: [workspaceRow({ t: words('zh'), files, dir, title: '~/proj', change: () => { log.push('change'); } })] });
  const row = /** @type {any} */ (menu.el).querySelector('.setup-menu-row');
  return { log, row, button: row.querySelector('button') };
}
const page = { requestAnimationFrame: () => 0, innerWidth: 1600, innerHeight: 900 };

test('行末的图标：打开现在的工作区文件夹，不更换工作区；点整行照旧更换', () => withPage(async () => {
  const { log, row, button } = card({ dir: '~/proj' });
  assert.deepEqual([button.title, button.querySelector('.icon').getAttribute('data-icon')], ['打开文件夹', 'folder-open']);
  assert.equal(row.title, '更换工作区');
  button.click();
  await settle();
  assert.deepEqual(log, ['reveal /home/me/proj'], '显示用的 ~/… 先照家目录换成绝对路径');
  row.click();
  assert.deepEqual(log.slice(1), ['change']);
}, page));

test('文件夹不在的说找不到；开不了的复制路径', () => withPage(async () => {
  for (const [reply, said] of /** @type {[any, string][]} */ ([[{ missing: true }, 'say 找不到这个文件夹：/w/gone'], [{ unavailable: true }, 'copy /w/gone'], [null, 'copy /w/gone']])) {
    const { log, button } = card({ dir: '/w/gone', reply });
    button.click();
    await settle();
    assert.deepEqual(log, ['reveal /w/gone', said]);
  }
}, page));

test('页面不在这台电脑上、还不知道工作区在哪：没有这个图标，点整行照旧', () => withPage(() => {
  for (const o of [{ dir: '/w', local: false }, { dir: null }]) {
    const { log, row, button } = card(o);
    assert.equal(button, null);
    row.click();
    assert.deepEqual(log, ['change']);
  }
}, page));

test('这两句三种语言都有', () => {
  for (const lang of ['zh', 'en', 'ja']) for (const key of ['info.open_workspace', 'info.change_workspace']) assert.ok(words(lang)(key), `${lang} ${key}`);
});
