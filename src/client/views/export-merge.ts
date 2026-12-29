/**
 * 合并导出：把多个会话的导出内容拼成一个文件（保留各自标题分隔）。
 *
 * `bodies` / `labels` 来自 bridge 的导出结果，按不可信数组处理；`format` 只认
 * `jsonl` / `txt` / `html` 三种，其它值走 Markdown 分支。
 */
import { HTML_EXPORT_STYLE } from '../../shared/constants.js';

export function mergeExportBodies(bodies: unknown, format: unknown, labels: unknown): string {
  const values = (Array.isArray(bodies) ? bodies : [])
    .map((item: unknown) => String(item == null ? '' : item))
    .filter((item) => item !== '');
  if (values.length === 0) return '';
  if (format === 'jsonl') return values.join('\n');
  if (format === 'txt') return values.join('\n\n' + '='.repeat(64) + '\n\n');
  if (format === 'html') {
    // 剥掉各会话各自的 doctype/head/body/main 外壳，只保留标题、元信息与消息正文，再统一包一个自包含 HTML 骨架。
    const inner = values
      .map((item) => item
        .replace(/^<!doctype[\s\S]*?<body[^>]*>/i, '')
        .replace(/^\s*<main[^>]*>/i, '')
        .replace(/<\/main>\s*<\/body>[\s\S]*$/i, '')
        .replace(/<\/body>[\s\S]*$/i, '')
        .trim())
      .join('\n<hr class="session-divider" />\n');
    return [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>合并导出</title>',
      `<style>${HTML_EXPORT_STYLE}</style>`,
      '</head>',
      '<body>',
      `<main>${inner}</main>`,
      '</body>',
      '</html>',
    ].join('\n');
  }
  const names = Array.isArray(labels) ? labels.slice(0, values.length) : [];
  if (names.length === values.length && names.length > 0) {
    const toc = [`# 合并导出（${names.length} 个会话）`, '', '## 目录', ''];
    for (let index = 0; index < names.length; index += 1) {
      const label = String(names[index] == null ? '' : names[index]).replace(/[\[\]]/g, '').trim() || `会话 ${index + 1}`;
      toc.push(`- [${label}](#dsh-omni-keeper-session-${index + 1})`);
    }
    toc.push('', '---', '');
    const anchored = values.map((item, index) => {
      const id = `dsh-omni-keeper-session-${index + 1}`;
      const html = item.replace(/^#\s+(.+)$/m, (match, title) => `<h1 id="${id}">${title}</h1>`);
      return html === item ? `<a id="${id}"></a>\n\n${item}` : html;
    });
    return `${toc.join('\n')}\n\n${anchored.join('\n\n---\n\n')}`.trimEnd() + '\n';
  }
  return values.join('\n\n---\n\n');
}
