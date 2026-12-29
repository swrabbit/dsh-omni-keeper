import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/*
 * 客户端源码已按模块拆到 src/client 下，功能实现不再集中在根 client.js 里，
 * 所以测试改读构建产物 dist/client.js（esbuild 不压缩、保留函数名）。
 */
const clientBundle = path.join(root, 'dist', 'client.js');
if (!fs.existsSync(clientBundle)) throw new Error('缺少 dist/client.js，先跑 npm run build');
const clientSrc = fs.readFileSync(clientBundle, 'utf8');

/*
 * 宿主侧源码已拆成 src/ 下的 TS；测试仍按「抠声明 + new Function」的方式做隔离，
 * 所以改为读构建产物 dist 里的纯 JS 文本（去类型、可执行），并剥掉 ESM 语法。
 * 需要先跑 npm run build —— package.json 的 test 脚本已串上。
 */
const hostParts = [
  'shared/constants.js',
  'shared/defaults.js',
  'host/constants.js',
  'host/paths.js',
  'host/patch.js',
  'host/state.js',
  'host/workspace.js',
  'host/sessions-read.js',
  'host/session-text-cache.js',
  'host/sessions-write.js',
  'host/export.js',
  'host/search.js',
  'host/notify-queue.js',
  'host/notify-watchers.js',
  'host/notify-sound.js',
  'host/power.js',
  'host/plugins-inventory.js',
  'host/plugins-update.js',
  'host/plugins-actions.js',
  'host/translate.js',
  'host/backup.js',
  'host/api.js',
  'host/index.js',
];
const hostSrc = hostParts
  .map((rel) => {
    const file = path.join(root, 'dist', rel);
    if (!fs.existsSync(file)) throw new Error(`缺少构建产物 ${rel}，先跑 npm run build`);
    return fs.readFileSync(file, 'utf8');
  })
  .join('\n')
  .replace(/^export\s*\{[\s\S]*?\};$/gm, '')
  .replace(/^import\s[^\n]*;$/gm, '')
  .replace(/^export\s+/gm, '');

function extractConst(source, name) {
  /* 模块化成 TS 源码后，esbuild 打出的顶层声明可能是 var，这里三种声明关键字都认。 */
  const start = ['const', 'let', 'var']
    .map((kw) => source.indexOf(`${kw} ${name} =`))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];
  if (start === undefined) throw new Error(`missing const ${name}`);
  const end = source.indexOf(';', start);
  if (end < 0) throw new Error(`unterminated const ${name}`);
  return source.slice(start, end + 1);
}

function extractFunction(source, name) {
  let start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  if (source.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced function ${name}`);
}

export function loadHostAutoClean() {
  const code = [
    extractConst(hostSrc, 'AUTO_CLEAN_ACTIONS'),
    /* P7-1 起 normalizeAutoCleanSettings 依赖 defaults 里的私有 asRecord，抠函数时要一并带上。 */
    extractFunction(hostSrc, 'asRecord'),
    extractFunction(hostSrc, 'normalizeAutoCleanSettings'),
  ].join('\n');
  return new Function(`${code}\nreturn { normalizeAutoCleanSettings };`)();
}

export function loadClientAutoClean() {
  /* P7-9 起客户端 normalizeAutoCleanSettings 直接按 'trash' 判定，AUTO_CLEAN_ACTIONS 不再被引用、产物里会被摇掉。 */
  const code = [
    /* P7-9 起客户端 policy 也用 core/format 的 asRecord 收窄入参。 */
    extractFunction(clientSrc, 'asRecord'),
    extractFunction(clientSrc, 'normalizeAutoCleanSettings'),
    extractFunction(clientSrc, 'buildAutoCleanCandidates'),
  ].join('\n');
  return new Function(
    `${code}\nreturn { normalizeAutoCleanSettings, buildAutoCleanCandidates };`,
  )();
}

export function loadSessionStats() {
  const code = [
    extractFunction(clientSrc, 'asRecord'),
    extractFunction(clientSrc, 'computeSessionStats'),
  ].join('\n');
  return new Function(`${code}\nreturn { computeSessionStats };`)();
}

export function loadMergeExport() {
  /* HTML_EXPORT_STYLE 是含 CSS 分号的长字符串，抠常量会被第一个分号截断；
     这里只验证合并拼接逻辑，样式值用 stub 注入即可，真实样式由单会话导出侧保证。 */
  const code = [
    'const HTML_EXPORT_STYLE = "color-scheme stub";',
    extractFunction(clientSrc, 'mergeExportBodies'),
  ].join('\n');
  return new Function(`${code}\nreturn { mergeExportBodies };`)();
}

export function loadWorkspaceName() {
  const code = extractFunction(clientSrc, 'workspaceName');
  return new Function(`${code}\nreturn workspaceName;`)();
}

export function loadSearchSessions() {
  const code = [
    extractConst(hostSrc, 'SEARCH_MAX_RESULTS'),
    extractConst(hostSrc, 'SEARCH_PER_SESSION'),
    extractConst(hostSrc, 'SEARCH_BUDGET_MS'),
    extractConst(hostSrc, 'SEARCH_CONCURRENCY'),
    extractFunction(hostSrc, 'fail'),
    extractFunction(hostSrc, 'asRecord'),
    extractFunction(hostSrc, 'assertSessionId'),
    extractFunction(hostSrc, 'contentTextOf'),
    extractFunction(hostSrc, 'messageText'),
    extractFunction(hostSrc, 'readEventsViaPersistence'),
    /* P9 起搜索改走会话正文索引缓存，抠函数时要把缓存模块的状态与实现一并带上。 */
    extractConst(hostSrc, 'MAX_CACHED_SESSIONS'),
    extractConst(hostSrc, 'MAX_CACHED_CHARS'),
    extractConst(hostSrc, 'textIndexCache'),
    extractConst(hostSrc, 'textIndexPending'),
    extractConst(hostSrc, 'textIndexChars'),
    extractFunction(hostSrc, 'buildSessionTextIndex'),
    extractFunction(hostSrc, 'snapshotKey'),
    extractFunction(hostSrc, 'storeTextIndex'),
    extractFunction(hostSrc, 'readSessionTextIndex'),
    extractFunction(hostSrc, 'searchSessions'),
  ].join('\n');
  return new Function(`${code}\nreturn { searchSessions };`)();
}

export function loadNotify() {
  const names = [
    'readNotifyLog',
    'publishNotifyLog',
    'notifyRetentionCutoff',
    'pruneNotifyLogEntries',
    'sweepNotifyLog',
    'appendNotifyLog',
    'markNotifyLogRead',
  ];
  const code = [
    extractConst(clientSrc, 'NOTIFY_LOG_KEY'),
    extractConst(clientSrc, 'NOTIFY_LOG_LIMIT'),
    /* P7-6 起 notify-policy 里改用 asRecord 收窄记录条目。 */
    extractFunction(clientSrc, 'asRecord'),
    ...names.map((name) => extractFunction(clientSrc, name)),
  ].join('\n');

  const storage = new Map();
  const events = [];
  const fakeWindow = {
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
    dispatchEvent: (event) => events.push(event),
  };
  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    }
  }

  const factory = new Function(
    'window',
    'CustomEvent',
    `${code}\nreturn { NOTIFY_LOG_KEY, NOTIFY_LOG_LIMIT, readNotifyLog, publishNotifyLog, pruneNotifyLogEntries, sweepNotifyLog, appendNotifyLog, markNotifyLogRead };`,
  );
  return Object.assign(factory(fakeWindow, FakeCustomEvent), { storage, events });
}

export function loadBackup(dataDirPath) {
  const code = [
    extractConst(hostSrc, 'BACKUP_FORMAT'),
    extractFunction(hostSrc, 'fail'),
    /* P7-2d 起 backup 里改用 asRecord 收窄 payload。 */
    extractFunction(hostSrc, 'asRecord'),
    extractFunction(hostSrc, 'backupStamp'),
    extractFunction(hostSrc, 'backupFileName'),
    extractFunction(hostSrc, 'backupDir'),
    extractFunction(hostSrc, 'backupPathOf'),
    extractFunction(hostSrc, 'backupImport'),
    extractFunction(hostSrc, 'tarOctal'),
    extractFunction(hostSrc, 'tarHeader'),
    extractFunction(hostSrc, 'tarPack'),
    extractFunction(hostSrc, 'tarUnpack'),
    extractFunction(hostSrc, 'backupFileOf'),
    extractFunction(hostSrc, 'archiveEntryOf'),
    extractFunction(hostSrc, 'readBackupArchive'),
    extractFunction(hostSrc, 'isBackupPlugin'),
    extractFunction(hostSrc, 'inventoryItemsOf'),
  ].join('\n');
  const factory = new Function(
    'fs',
    'path',
    'zlib',
    'dataDir',
    `${code}\nreturn { BACKUP_FORMAT, backupDir, backupFileName, backupPathOf, backupImport, tarPack, tarUnpack, readBackupArchive, isBackupPlugin, inventoryItemsOf };`,
  );
  return factory(fs, path, zlib, () => dataDirPath);
}

export function loadBackupRestore() {
  /* P7-2d 起 backupRestore 走 asRecord 收窄，并把取归档成员、插件状态判定抽成同文件私有函数。 */
  const code = [
    extractFunction(hostSrc, 'asRecord'),
    extractFunction(hostSrc, 'archiveEntryOf'),
    extractFunction(hostSrc, 'pluginStatusOf'),
    extractFunction(hostSrc, 'backupRestore'),
  ].join('\n');
  const calls = { archive: null, writes: [], trashDir: '', pluginReads: 0 };
  const factory = new Function(
    'fs', 'path', 'readBackupArchive', 'writeState', 'trashRoot', 'sanitizeTrashId', 'fail', 'readPluginInventory', 'inventoryItemsOf',
    `${code}\nreturn backupRestore;`,
  );
  const fn = factory(
    fs,
    path,
    () => calls.archive,
    (state) => { calls.writes.push(state); },
    () => calls.trashDir,
    (id) => id,
    (codeName, message) => { const error = new Error(message || codeName); error.code = codeName; return error; },
    async () => { calls.pluginReads += 1; return { items: [] }; },
    (inventory) => inventory.items || [],
  );
  return { fn, calls };
}

export function loadKeepAwake() {
  /* 防休眠只测纯逻辑：模式判定与三平台命令构造，进程启停交给真机验证。 */
  const code = [
    extractConst(hostSrc, 'WIN_EXECUTION_FLAGS'),
    extractFunction(hostSrc, 'decideKeepAwake'),
    extractFunction(hostSrc, 'buildKeepAwakeCommand'),
  ].join('\n');
  return new Function(`${code}\nreturn { decideKeepAwake, buildKeepAwakeCommand };`)();
}

export function loadCompareVersions() {
  const code = extractFunction(hostSrc, 'compareVersionStrings');
  return new Function(`${code}\nreturn compareVersionStrings;`)();
}

export function loadRegistryPackageName() {
  const code = extractFunction(hostSrc, 'registryPackageName');
  return new Function(`${code}\nreturn registryPackageName;`)();
}

export function loadPluginUpdatePlan() {
  const code = [
    extractFunction(hostSrc, 'compareVersionStrings'),
    /* P7-2e 起版本列表先用 asRecord 收窄再筛。 */
    extractFunction(hostSrc, 'asRecord'),
    extractFunction(hostSrc, 'latestCompatibleVersion'),
  ].join('\n');
  return new Function(`${code}\nreturn { compareVersionStrings, latestCompatibleVersion };`)();
}

export function loadSelfEntryGuard() {
  /* 自保护判定：客户端禁用按钮与宿主写接口共用这一个函数，冒号派生漏判会导致能把自己禁用。 */
  const code = [
    extractConst(hostSrc, 'SELF_IDS'),
    extractConst(hostSrc, 'SELF_BUNDLES'),
    extractFunction(hostSrc, 'isOwnEntryId'),
  ].join('\n');
  return new Function(`${code}\nreturn isOwnEntryId;`)();
}
