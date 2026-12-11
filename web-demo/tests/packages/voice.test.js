// 语音（软件包 voice，W-1128）的纯逻辑：总线上能不能用、降采样、打 wav、静下来算说完、切句、出错码。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ready, downsample, wav, loudness, Silence, sentences, errorKey, errorReason, micErrorKey, insertAt, RATE, interrupted, playSentence, stopRun, chimeTones, chimeLength, chimeOn, CHIME } from '../../packages/voice/model.js';

test('总线上 stt、tts 有人提供、ready 才算能用，不认包名', () => {
  const names = [
    { name: 'stt', kind: 'provides', package: 'voice-input', ready: true },
    { name: 'tts', kind: 'provides', package: 'say', ready: false },
    { name: 'stt.engine', kind: 'plugs', package: 'x', ready: true },
  ];
  assert.equal(ready(names, 'stt'), true);
  assert.equal(ready(names, 'tts'), false, '没配好的不画');
  assert.equal(ready([{ name: 'stt', kind: 'provides', package: 'other', ready: true }], 'stt'), true, '别家提供的也认');
  assert.equal(ready(names, 'stt.engine'), false, 'plugs 不算');
  assert.equal(ready(null, 'stt'), false);
});

test('降到 16 kHz：48 kHz 三个一组取平均，同采样率原样', () => {
  const s = new Float32Array([0.3, 0.3, 0.3, -0.6, -0.6, -0.6]);
  assert.deepEqual([...downsample(s, 48000)].map((x) => +x.toFixed(3)), [0.3, -0.6]);
  assert.equal(downsample(s, RATE), s);
  assert.equal(downsample(new Float32Array(441), 44100).length, 160);
});

test('wav：RIFF 头写 16 kHz、单声道、16 位，样本照小端写、超出的削掉', () => {
  const bytes = wav(new Float32Array([0, 1, -1, 2]));
  const v = new DataView(bytes.buffer);
  const tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(tag(36), 'data');
  assert.equal(v.getUint16(20, true), 1, 'PCM');
  assert.equal(v.getUint16(22, true), 1, '单声道');
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 8);
  assert.equal(bytes.length, 52);
  assert.deepEqual([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true)), [0, 32767, -32768, 32767]);
});

test('静下来：开过口以后连着安静够久才算说完，还没开口的不算', () => {
  const s = new Silence({ threshold: 0.1, quiet: 1000 });
  assert.equal(s.feed(0, 5000), false, '没开口');
  assert.equal(s.feed(0.5, 100), false);
  assert.equal(s.feed(0.01, 600), false);
  assert.equal(s.feed(0.3, 100), false, '又说了：重新数');
  assert.equal(s.feed(0.01, 600), false);
  assert.equal(s.feed(0.01, 400), true);
  assert.ok(Math.abs(loudness(new Float32Array([0.5, -0.5])) - 0.5) < 1e-9);
});

test('切句：行内代码跳过，不念反引号里的内容（W-1215）', () => {
  const said = sentences('先运行 `cargo build --release` 编译，再看结果。');
  assert.ok(said.every((x) => !x.includes('`') && !x.includes('cargo')), JSON.stringify(said));
  assert.deepEqual(sentences('把 `a.b` 改成 `c` 就好了。'), ['把 改成 就好了。']);
  assert.deepEqual(sentences('只有 `code`'), ['只有']);
  assert.deepEqual(sentences('`x`'), []);
  // 双反引号包着单反引号的整体跳过；围起来的代码块照旧整块交出去
  assert.deepEqual(sentences('用 ``a ` b`` 试试这个写法吧。'), ['用 试试这个写法吧。']);
  assert.deepEqual(sentences('图：\n```js\nlet a = `x`;\n```\n看吧。'), ['图：', '```js\nlet a = `x`;\n```', '看吧。']);
});

test('切句：照句末标点、换行切，短的并进下一句，长的照逗号再切', () => {
  assert.deepEqual(sentences('好的。今天下午三点开会，记得带电脑。明天见！'), ['好的。今天下午三点开会，记得带电脑。', '明天见！']);
  assert.deepEqual(sentences('First sentence here. Second one is here.\nThird line'), ['First sentence here.', 'Second one is here.', 'Third line']);
  assert.deepEqual(sentences('   \n  '), []);
  // 代码块整块一段，不切开、不和前后的并
  assert.deepEqual(sentences('下面是图：\n```svg\n<svg>。</svg>\n```\n图在上面，看看吧。'), ['下面是图：', '```svg\n<svg>。</svg>\n```', '图在上面，看看吧。']);
  const long = sentences(`${'一二三四五，'.repeat(20)}。`, { max: 30 });
  assert.ok(long.length > 1 && long.every((x) => x.length <= 30), JSON.stringify(long));
});

test('引擎出错、余额不足照识别、朗读分开说（核心 VL-1 的 quota）；三种语言都有', () => {
  const failed = { reason: 'method_failed', data: { code: 'engine_failed' } };
  const quota = { reason: 'method_failed', data: { code: 'quota' } };
  assert.equal(errorKey(failed, 'stt'), 'engine_failed_stt');
  assert.equal(errorKey(failed, 'tts'), 'engine_failed_tts');
  assert.equal(errorKey(quota, 'stt'), 'quota_stt');
  assert.equal(errorKey(quota, 'tts'), 'quota_tts');
  assert.equal(errorKey({ reason: 'method_failed', data: { code: 'mic_busy' } }, 'stt'), 'mic_busy', '不分两边的照旧');
  const manifest = JSON.parse(readFileSync(new URL('../../packages/voice/manifest.json', import.meta.url), 'utf8'));
  for (const lang of ['zh', 'en', 'ja']) {
    const errors = manifest.text[lang].errors;
    for (const k of ['engine_failed_stt', 'engine_failed_tts', 'quota_stt', 'quota_tts']) assert.ok(errors[k], `${lang} ${k}`);
    assert.notEqual(errors.engine_failed_stt, errors.engine_failed_tts, `${lang} 朗读的不再写成识别的`);
  }
  assert.equal(manifest.text.zh.errors.quota_tts, '朗读的余额不足');
  assert.equal(manifest.text.zh.errors.quota_stt, '识别的余额不足');
});

test('出错码：提供方的在 data.code，总线的在 reason；不认得的交 null 照原话说', () => {
  assert.equal(errorKey({ reason: 'method_failed', data: { code: 'mic_busy' } }), 'mic_busy');
  // 语音包 VO-26：整段数字静音（麦克风静音、系统默认输入没声音）照字表说
  assert.equal(errorKey({ reason: 'method_failed', data: { code: 'silent_audio' } }), 'silent_audio');
  assert.equal(errorKey({ reason: 'no_provider', data: { name: 'stt' } }), 'no_provider');
  assert.equal(errorKey({ reason: 'method_failed', data: { code: 'weird' } }), null);
  assert.equal(errorKey(new Error('x')), null);
  assert.equal(micErrorKey({ name: 'NotAllowedError' }), 'mic_denied');
  assert.equal(micErrorKey({ name: 'NotFoundError' }), 'no_microphone');
  assert.equal(micErrorKey({ name: 'InsecureContextError' }), 'mic_insecure', '不是 HTTPS 的地址（手机上用局域网 http 打开）');
  assert.equal(micErrorKey({ name: 'NotReadableError' }), 'mic_busy');
  assert.equal(micErrorKey({ name: 'TypeError' }), null);
});

test('认出的字插在光标那里、换掉选着的', () => {
  assert.deepEqual(insertAt('帮我看', 2, 2, '一下'), { value: '帮我一下看', caret: 4 });
  assert.deepEqual(insertAt('abc', 1, 2, 'X'), { value: 'aXc', caret: 2 });
});

test('麦克风挂在发送左边（composer.send_side），不在左边那一排（2026-11-10 项目主人，W-1139）', async () => {
  const { readFile } = await import('node:fs/promises');
  const index = await readFile(new URL('../../packages/voice/index.js', import.meta.url), 'utf8');
  assert.match(index, /slots\.mount\('composer\.send_side', \{ id: 'voice-mic'/);
  assert.doesNotMatch(index, /slots\.mount\('composer\.bar', \{ id: 'voice-mic'/);
  const composer = await readFile(new URL('../../src/ui/composer.js', import.meta.url), 'utf8');
  assert.match(composer, /this\.sendSide, this\.sendButton\)/, '发送按钮左边挨着');
});

// 发版前 check 29（2026-11-11 项目主人）：朗读时冒出「语音出错：The fetching process for the media resource was aborted by the user agent
// at the user's request」——浏览器的 AbortError（还没放起来就被停、被换掉），原来当出错说给人。
const abort = () => Object.assign(new Error("The fetching process for the media resource was aborted by the user agent at the user's request"), { name: 'AbortError' });
/** 假的播放器：`plays` 照 `play()` 的先后一个个来（同一个元素再放也往下取），'end' 放完、'abort' 被打断、'abort-playing' 拒成
 * AbortError 却照样在放（火狐上见过，随后放完）、'bad' 音频坏了、'never' 一直放着、别的错原样抛 */
const player = (plays) => {
  let made = 0;
  let played = 0;
  const all = [];
  const make = () => {
    made++;
    const audio = { onended: null, onerror: null, paused: true, pauses: 0, pause: () => { audio.pauses++; audio.paused = true; }, play: () => {
      const how = plays[played++];
      if (how === 'end') { queueMicrotask(() => audio.onended()); return Promise.resolve(); }
      if (how === 'bad') { queueMicrotask(() => audio.onerror()); return Promise.resolve(); }
      if (how === 'never') { audio.paused = false; return new Promise(() => {}); }
      if (how === 'abort-playing') { audio.paused = false; setTimeout(() => audio.onended?.(), 5); return Promise.reject(abort()); }
      return Promise.reject(how === 'abort' ? abort() : how);
    } };
    all.push(audio);
    return audio;
  };
  return { make, made: () => made, played: () => played, all };
};
const run = () => ({ audio: null, audios: [], stopped: false, cancel: null });
const broken = () => new Error('这一句放不出来');

test('朗读被打断（AbortError）不算出错：在同一个播放器上再放一次，放得出来就照常放完', async () => {
  assert.equal(interrupted(abort()), true);
  assert.equal(interrupted(new Error('x')), false);
  const p = player(['abort', 'end']);
  await playSentence(run(), p.make, broken);
  assert.deepEqual([p.made(), p.played()], [1, 2], '同一个元素再放，不另造（另造的话两个会同时响）');
});

test('抛了 AbortError 却照样在放的：等它放完，不重放（火狐每句两遍、像回音，2026-11-13 主人 1113 初验第 5 条）', async () => {
  const p = player(['abort-playing', 'end']);
  await playSentence(run(), p.make, broken);
  assert.deepEqual([p.made(), p.played()], [1, 1], '只放了一遍');
});

test('朗读连着被打断：跳过这一句，不抛出错', async () => {
  const p = player(['abort', 'abort', 'end']);
  await playSentence(run(), p.make, broken);
  assert.deepEqual([p.made(), p.played()], [1, 2], '只再放一次');
});

test('停下一轮：这一轮造过的播放器全停、等着的那一句交回（第二下点朗读是停，前面的不再叠着响）', async () => {
  const p = player(['end', 'never']);
  const r = run();
  await playSentence(r, p.make, broken);
  const second = playSentence(r, p.make, broken);
  stopRun(r);
  await second;
  assert.equal(r.stopped, true);
  assert.deepEqual(p.all.map((a) => a.pauses), [1, 1], '两句的播放器都停了');
});

test('人点了停：放着的那一句当场交回，随后浏览器抛的 AbortError 不再放、不出错', async () => {
  const p = player(['never']);
  const r = run();
  const done = playSentence(r, p.make, broken);
  r.stopped = true;
  r.cancel();
  await done;
  // 停的那一刻 play() 还没放起来：抛 AbortError，照停了的算
  const q = player(['abort', 'end']);
  const stopped = { ...run(), stopped: true };
  await playSentence(stopped, q.make, broken);
  assert.equal(q.made(), 1, '停了的不再放');
});

test('音频坏了、别的错照旧抛：这一句放不出来', async () => {
  await assert.rejects(playSentence(run(), player(['bad']).make, broken), /放不出来/);
  const denied = Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
  await assert.rejects(playSentence(run(), player([denied]).make, broken), /not allowed/);
});

test('语音输入的提示音（todolist 第 62 条，同语音包）：开始 880→1320、结束倒过来，隔 20 毫秒；设置没写的当开着', () => {
  assert.deepEqual(chimeTones('start'), [{ freq: 880, at: 0, ms: 110 }, { freq: 1320, at: 130, ms: 150 }]);
  assert.deepEqual(chimeTones('stop'), [{ freq: 1320, at: 0, ms: 150 }, { freq: 880, at: 170, ms: 110 }]);
  assert.equal(chimeLength('start'), 280, '开始那一声放完再开麦');
  assert.deepEqual(CHIME, { gain: 0.3, fade_ms: 10, gap_ms: 20 });
  assert.equal(chimeOn({ items: { 'voice-input.chime': { value: false } } }), false);
  assert.equal(chimeOn({ items: { 'voice-input.chime': { value: true } } }), true);
  assert.equal(chimeOn({ items: {} }), true, '语音包旧、没这一项的当开着');
  assert.equal(chimeOn(null), true);
});

test('stt.transcribe 回 speech: false（语音包 VO-33）：说「没听到说话」带上麦克风名字；认出字的照插；别的照旧「没听清」（W-1208，主人 22）', async () => {
  const { heardOf } = await import('../../packages/voice/model.js');
  assert.deepEqual(heardOf({ clear: false, text: '', speech: false }, 'fifine Microphone'), { say: 'no_speech', device: 'fifine Microphone' });
  assert.deepEqual(heardOf({ clear: false, text: '', speech: false }, ''), { say: 'no_speech', device: null }, '浏览器不给名字');
  assert.deepEqual(heardOf({ clear: false, text: '' }, 'fifine'), { say: 'unclear' }, '旧语音包没有 speech');
  assert.deepEqual(heardOf({ clear: true, text: ' 你好 ', speech: true }, 'x'), { text: '你好' });
  assert.deepEqual(heardOf(null, 'x'), { say: 'unclear' });
});

test('录音记下浏览器给的麦克风名字（假的 getUserMedia，不开真麦克风）', async () => {
  const { Recorder } = await import('../../packages/voice/recorder.js');
  const had = { navigator: globalThis.navigator, AudioContext: globalThis.AudioContext };
  const track = { label: 'LCS USB Audio', stop() {} };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => stream } }, configurable: true });
  // 没有音频：开到连麦那一步就停（只看名字记下没有）
  globalThis.AudioContext = /** @type {any} */ (class { constructor() { throw new Error('no audio here'); } });
  try {
    const r = new Recorder({ threshold: 0.01, quiet: 1000, maxMs: 1000, onEnd: () => {} });
    assert.equal(r.device, '');
    await assert.rejects(() => r.start(), /no audio here/);
    assert.equal(r.device, 'LCS USB Audio');
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: had.navigator, configurable: true });
    globalThis.AudioContext = had.AudioContext;
  }
});

test('「语音出错：…」的原因先照 data.message（引擎的原话），没有的照核心顶层那一句（2026-11-21 主人验收：终端写成了「方法执行失败。」，ACC-1121-#5）', async () => {
  assert.equal(errorReason({ message: '方法执行失败。', reason: 'method_failed', data: { code: 'model_missing', message: 'whisper 模型文件不在' } }), 'whisper 模型文件不在');
  assert.equal(errorReason({ message: '方法执行失败。', reason: 'method_failed', data: { code: 'x' } }), '方法执行失败。');
  assert.equal(errorReason({ message: '方法执行失败。', data: { message: '' } }), '方法执行失败。');
  assert.equal(errorReason(new Error('boom')), 'boom');
  assert.equal(errorReason('plain'), 'plain');
  const { readFile } = await import('node:fs/promises');
  const index = await readFile(new URL('../../packages/voice/index.js', import.meta.url), 'utf8');
  assert.match(index, /errors\.other', \{ reason: errorReason\(err\) \}/, '总线、核心拒的那一处照它取');
});
