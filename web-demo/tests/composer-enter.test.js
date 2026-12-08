// @ts-check
//! 输入框在运行中空着按回车不中断，只有点停止按钮才中断

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/ui/composer.js', import.meta.url), 'utf8');

test('运行中空着按回车不会触发中断，点击停止按钮才传入 allowInterrupt', () => {
  assert.match(src, /sendButton[\s\S]*?this\.submit\(\{\s*allowInterrupt:\s*true\s*\}\)/);
  assert.match(src, /if \(ev\.key === 'Enter' && !ev\.shiftKey\)[\s\S]*?this\.submit\(\);/);
  assert.match(src, /if \(this\.running && allowInterrupt\) this\.on\.interrupt\(\);/);
});
