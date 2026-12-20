import test from 'node:test';
import assert from 'node:assert/strict';
import { loadKeepAwake } from './helpers.js';

const keepAwake = loadKeepAwake();

test('always wins regardless of busy state', () => {
  const settings = { dialogue: false, always: true };
  assert.equal(keepAwake.decideKeepAwake(settings, false), 'always');
  assert.equal(keepAwake.decideKeepAwake(settings, true), 'always');
});

test('dialogue only blocks while a task is running', () => {
  const settings = { dialogue: true, always: false };
  assert.equal(keepAwake.decideKeepAwake(settings, true), 'dialogue');
  assert.equal(keepAwake.decideKeepAwake(settings, false), null);
});

test('both switches off never blocks', () => {
  assert.equal(keepAwake.decideKeepAwake({ dialogue: false, always: false }, true), null);
});

test('windows command keeps the system awake through SetThreadExecutionState', () => {
  const spec = keepAwake.buildKeepAwakeCommand('win32', 4321);
  assert.equal(spec.command, 'powershell.exe');
  const script = spec.args[spec.args.length - 1];
  assert.match(script, /SetThreadExecutionState/);
  /* 0x80000001 是 ES_CONTINUOUS | ES_SYSTEM_REQUIRED，只挡睡眠、不挡关屏。 */
  assert.ok(script.includes('2147483649'));
  assert.match(script, /Get-Process -Id 4321/);
});

test('macos command waits for the parent process', () => {
  const spec = keepAwake.buildKeepAwakeCommand('darwin', 4321);
  assert.equal(spec.command, '/usr/bin/caffeinate');
  assert.deepEqual(spec.args, ['-i', '-w', '4321']);
});

test('linux command blocks idle and sleep', () => {
  const spec = keepAwake.buildKeepAwakeCommand('linux', 4321);
  assert.equal(spec.command, 'systemd-inhibit');
  assert.ok(spec.args.includes('--what=idle:sleep'));
  assert.ok(spec.args.includes('--mode=block'));
});

test('unsupported platforms return null instead of guessing', () => {
  assert.equal(keepAwake.buildKeepAwakeCommand('freebsd', 1), null);
});
