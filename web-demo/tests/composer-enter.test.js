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

test('Ctrl+Enter（照 TUI）：在回答时先发再交 interject（发没发出去），没在回答时同 Enter；分支在普通回车前面', () => {
  const ctrl = src.indexOf("if (ev.key === 'Enter' && ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey)");
  const plain = src.indexOf("if (ev.key === 'Enter' && !ev.shiftKey)");
  assert.ok(ctrl > 0 && ctrl < plain, 'Ctrl+Enter 的分支在普通回车前面');
  const branch = src.slice(ctrl, plain);
  assert.match(branch, /if \(!this\.running\) \{\s*this\.submit\(\);\s*return;/);
  assert.match(branch, /this\.submit\(\)\.then\(\(sent\) => this\.on\.interject\(!!sent\)\)/);
});
