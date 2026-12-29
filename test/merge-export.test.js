import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMergeExport } from './helpers.js';

const { mergeExportBodies } = loadMergeExport();

test('merge export joins markdown with separators', () => {
  assert.equal(
    mergeExportBodies(['# A\n\ntext a', '# B\n\ntext b'], 'md'),
    '# A\n\ntext a\n\n---\n\n# B\n\ntext b',
  );
});

test('merge export joins plain text with a divider', () => {
  assert.equal(
    mergeExportBodies(['A', 'B'], 'txt'),
    `A\n\n${'='.repeat(64)}\n\nB`,
  );
});

test('merge export joins jsonl lines', () => {
  assert.equal(mergeExportBodies(['{"a":1}\n{"a":2}', '{"b":3}'], 'jsonl'), '{"a":1}\n{"a":2}\n{"b":3}');
});

test('merge export wraps HTML sessions in one self-contained document', () => {
  const htmlA = '<!doctype html>\n<html lang="zh-CN">\n<head>\n<style>x{}</style>\n</head>\n<body>\n<main>\n  <h1>A</h1>\n  <p class="meta">meta a</p>\n  <div class="text">aaa</div>\n</main>\n</body>\n</html>\n';
  const htmlB = '<!doctype html>\n<html lang="zh-CN">\n<head>\n<style>x{}</style>\n</head>\n<body>\n<main>\n  <h1>B</h1>\n  <p class="meta">meta b</p>\n  <div class="text">bbb</div>\n</main>\n</body>\n</html>\n';
  const out = mergeExportBodies([htmlA, htmlB], 'html');
  assert.match(out, /^<!doctype html>/);
  assert.match(out, /color-scheme/);
  assert.match(out, /aaa/);
  assert.match(out, /bbb/);
  assert.match(out, /meta a/);
  assert.match(out, /meta b/);
  assert.match(out, /<hr class="session-divider" \/>/);
  assert.equal((out.match(/<body>/g) || []).length, 1);
  assert.equal((out.match(/<main>/g) || []).length, 1);
});

test('merge export ignores empty bodies and defaults to markdown', () => {
  assert.equal(mergeExportBodies([], 'md'), '');
  assert.equal(mergeExportBodies([null, '', 'x'], 'md'), 'x');
  assert.equal(mergeExportBodies(['x'], 'zstd'), 'x');
});

test('merge export adds a table of contents and anchors when labels are provided', () => {
  const out = mergeExportBodies(['# A\n\ntext a', '# B\n\ntext b'], 'md', ['A', 'B']);
  assert.match(out, /^# 合并导出（2 个会话）/);
  assert.match(out, /- \[A\]\(#dsh-omni-keeper-session-1\)/);
  assert.match(out, /- \[B\]\(#dsh-omni-keeper-session-2\)/);
  assert.match(out, /<h1 id="dsh-omni-keeper-session-1">A<\/h1>/);
  assert.match(out, /<h1 id="dsh-omni-keeper-session-2">B<\/h1>/);
});
