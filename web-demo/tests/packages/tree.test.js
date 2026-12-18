// @ts-check
//! 软件包 tree（蓝图 `web.md`「目录树卡片」）：认目录树、数层级、拼路径、收起文件夹以后哪些行露着；认不出的照代码块写。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTree, visible } from '../../packages/tree/parse.js';

const TREE = `my-app/
├── src/
│   ├── main.rs        # 入口
│   └── ui/
│       └── chat.rs
├── Cargo.toml
└── README.md`;

/** @param {ReturnType<typeof parseTree>} nodes */
const shape = (nodes) => nodes?.map((n) => `${n.depth}${n.dir ? 'd' : 'f'} ${n.path}${n.comment ? ` #${n.comment}` : ''}`);


test('常见的 tree 输出：层级、文件夹、注释、从根拼起的路径', () => {
  assert.deepEqual(shape(parseTree(TREE)), [
    '0d my-app',
    '1d my-app/src',
    '2f my-app/src/main.rs #入口',
    '2d my-app/src/ui',
    '3f my-app/src/ui/chat.rs',
    '1f my-app/Cargo.toml',
    '1f my-app/README.md',
  ]);
  assert.equal(parseTree(TREE)?.[0].name, 'my-app/', '名字照原文，末尾的 / 留着');
  // 以 / 结尾、下面没东西的是空文件夹：是文件夹，但没有能收起的
  const empty = parseTree('a/\n├── b/\n└── c');
  assert.deepEqual(empty?.map((n) => [n.dir, n.kids]), [[true, true], [true, false], [false, false]]);
});

test('ASCII 画法、缩进不是四格、根是 . 的不拼进路径、没有根的最浅那层当第 0 层', () => {
  assert.deepEqual(shape(parseTree('.\n|-- a/\n|  `-- b.txt\n`-- c')), ['0d .', '1d a', '2f a/b.txt', '1f c']);
  assert.deepEqual(shape(parseTree('├─ docs/\n│  └─ x.md\n└─ y')), ['0d docs', '1f docs/x.md', '0f y']);
  // 只有竖线的行不算一项
  assert.deepEqual(shape(parseTree('root\n├── a\n│\n└── b')), ['0d root', '1f root/a', '1f root/b']);
});

test('认不出的照代码块：分叉的行太少、不到六成', () => {
  assert.equal(parseTree('fn main() {\n    println!("hi");\n}'), null);
  assert.equal(parseTree('root\n└── only'), null, '没写 tree 的至少两行分叉');
  assert.ok(parseTree('root\n└── only', 1), '写了 tree 的一行就够');
  assert.equal(parseTree('说明\n第二行\n第三行\n├── a\n└── b'), null, '分叉的不到六成');
  assert.equal(parseTree('| a | b |\n|---|---|\n| 1 | 2 |'), null, '表格不算');
  assert.equal(parseTree(''), null);
});

test('收起文件夹：它下面的都不露，出了它的范围照常露；套着收的照外面那层', () => {
  const nodes = /** @type {NonNullable<ReturnType<typeof parseTree>>} */ (parseTree(TREE));
  assert.deepEqual(visible(nodes, new Set()), [true, true, true, true, true, true, true]);
  assert.deepEqual(visible(nodes, new Set([1])), [true, true, false, false, false, true, true]);
  assert.deepEqual(visible(nodes, new Set([3])), [true, true, true, true, false, true, true]);
  assert.deepEqual(visible(nodes, new Set([0, 3])), [true, false, false, false, false, false, false]);
});

test('接哪几种语言：没写的、tree、纯文字的；认不出的交回 null 照代码块写', () => {
  const src = readFileSync(new URL('../../packages/tree/index.js', import.meta.url), 'utf8');
  assert.match(src, /const KEYS = \['', 'tree', 'text', 'txt', 'plaintext'\]/);
  assert.match(src, /return nodes \? treeCard\(nodes, text, say, deps\) : null;/);
  const manifest = JSON.parse(readFileSync(new URL('../../packages/tree/manifest.json', import.meta.url), 'utf8'));
  for (const lang of ['zh', 'en', 'ja']) assert.deepEqual(Object.keys(manifest.text[lang]).sort(), ['copy', 'copy_path', 'label', 'source', 'tree']);
});
