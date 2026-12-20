/**
 * 宿主侧备份：tar 打包解包，备份创建、预览、恢复与补装插件。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pickLocalized, readPluginInventory } from './plugins-inventory.js';
import { BACKUP_FORMAT } from './constants.js';
import { backupDir, detectHostVersion, trashRoot } from './paths.js';
import { readTrash, sanitizeTrashId, trashDirOf } from './sessions-write.js';
import { asRecord, errorCode, fail, readState, writeState } from './state.js';
import { PLUGIN_VERSION } from '../shared/constants.js';
import type { PluginInventoryItem } from '../types/plugin.js';

/** 备份目录里的一个文件（按 mtime 倒序给界面）。 */
export interface BackupFileMeta {
  name: string;
  size: number;
  mtime: number;
}

/** tar 里的一个成员。 */
export interface TarEntry {
  name: string;
  data: Buffer;
  mtime?: number;
}

/** 备份清单：写在归档根的 `manifest.json`，恢复前用它判格式与内容。 */
export interface BackupManifest {
  format: number;
  createdAt: number;
  pluginVersion: string;
  dshVersion: string;
  contents: {
    settings: boolean;
    trash: { count: number; size: number };
    notifications: { count: number };
    plugins: { count: number };
  };
}

/** 读出来的归档：文件、成员、按名索引的数据与清单。 */
export interface BackupArchive {
  file: string;
  entries: TarEntry[];
  map: Map<string, Buffer>;
  manifest: BackupManifest;
}

/** 备份里记录的第三方插件一行。 */
export interface BackupPluginRow {
  name: string;
  version: string;
  enabled: boolean;
  titleZh?: string;
  titleEn?: string;
}

/** 恢复预览里的插件状态：备份里的行 + 当前是否已装/版本/启用。 */
export interface BackupPluginStatus extends BackupPluginRow {
  installed: boolean;
  currentVersion: string;
  currentEnabled: boolean;
}

/** 备份预览：目录、回收站体量、可补装插件与最近一次备份。 */
export interface BackupPreview {
  backupDir: string;
  trash: { count: number; size: number };
  plugins: BackupPluginRow[];
  lastBackup: BackupFileMeta | null;
}

/** 创建备份的返回。 */
export interface BackupCreateResult {
  ok: true;
  name: string;
  path: string;
  size: number;
  manifest: BackupManifest;
  plugins: BackupPluginRow[];
  trash: { count: number; size: number };
}

/** 归档检查的返回（恢复前给用户看）。 */
export interface BackupInspectResult {
  name: string;
  source: string;
  size: number;
  manifest: BackupManifest;
  plugins: BackupPluginStatus[];
  notificationCount: number;
  entryCount: number;
}

/** 恢复过程的逐条报错。 */
export interface BackupRestoreError {
  id: string;
  message: string;
}

/** 恢复结果：做了什么、跳过什么、哪些插件还需补装。 */
export interface BackupRestoreResult {
  ok: true;
  manifest: BackupManifest;
  settings: boolean;
  trash: { added: number; skipped: number; overwritten: number; renamed: number };
  notifications: unknown[];
  plugins: BackupPluginStatus[];
  errors: BackupRestoreError[];
}

/** 备份时间戳 `YYYY-MM-DD_HHmmss`，只用于拼文件名。 */
export function backupStamp(date: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** 标准备份文件名：`dsh-omni-keeper-backup-<时间戳>.tar.gz`；旧前缀仍被兼容接受。 */
export function backupFileName(date: Date = new Date()): string {
  return `dsh-omni-keeper-backup-${backupStamp(date)}.tar.gz`;
}

/** 把备份文件名拼成备份目录下的绝对路径；名字不合规则报错，顺带挡掉路径穿越。 */
export function backupPathOf(name: unknown): string {
  // 名字里不允许点号，避免 `..` 造成路径穿越；旧前缀 `dsh-keeper-backup-` 一并接受。
  if (typeof name !== 'string' || !/^(?:dsh-omni-keeper|dsh-keeper)-backup-[A-Za-z0-9_-]+\.tar\.gz$/.test(name)) {
    throw fail('BAD_BACKUP_NAME', 'Invalid backup file name');
  }
  return path.join(backupDir(), name);
}

/** 列备份目录里的 `.tar.gz` 文件，带体积与 mtime，按时间倒序（最近的在最前）。 */
export function listBackupFiles(): BackupFileMeta[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(backupDir());
  } catch {
    return [];
  }
  const files: BackupFileMeta[] = [];
  for (const name of names) {
    if (!name.endsWith('.tar.gz')) continue;
    try {
      const stat = fs.statSync(path.join(backupDir(), name));
      if (stat.isFile()) files.push({ name, size: stat.size, mtime: Math.round(stat.mtimeMs) });
    } catch {
      /* 跳过读不出的条目 */
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  return files;
}

/** 删除一个备份文件：解析后必须仍落在备份目录内才删；文件不存在报 `BACKUP_NOT_FOUND`。 */
export function backupDelete(payload: unknown): { ok: true; name: string } {
  const name = typeof asRecord(payload).name === 'string' ? (asRecord(payload).name as string).trim() : '';
  const file = backupPathOf(name);
  const root = path.resolve(backupDir());
  const resolved = path.resolve(file);
  if (resolved !== path.join(root, name)) throw fail('BAD_BACKUP_NAME', 'Invalid backup file name');
  try {
    fs.unlinkSync(resolved);
  } catch (error) {
    if (errorCode(error, '') === 'ENOENT') throw fail('BACKUP_NOT_FOUND', 'Backup file not found');
    throw error;
  }
  return { ok: true, name };
}

/**
 * 导入外部备份：base64 解码后校验 gzip 魔数与 64 MB 上限，名字不合规就按时间戳重命名，
 * 撞名则追加序号，避免覆盖已有备份。
 */
export async function backupImport(ctx: DshHostCtx, payload: unknown): Promise<{ ok: true; name: string; size: number }> {
  const body = asRecord(payload);
  const rawName = typeof body.name === 'string' ? path.basename(body.name.trim()) : '';
  const data = typeof body.data === 'string' ? body.data : '';
  if (!data) throw fail('BAD_BACKUP_DATA', 'Empty backup data');
  const buffer = Buffer.from(data, 'base64');
  if (buffer.length < 2 || buffer[0] !== 0x1f || buffer[1] !== 0x8b) throw fail('BAD_BACKUP_DATA', 'Not a gzip backup');
  if (buffer.length > 64 * 1024 * 1024) throw fail('BACKUP_TOO_LARGE', 'Backup file is too large');
  let name = rawName;
  if (!/^(?:dsh-omni-keeper|dsh-keeper)-backup-[A-Za-z0-9_.-]+\.tar\.gz$/.test(name)) name = `dsh-omni-keeper-backup-import-${backupStamp()}.tar.gz`;
  fs.mkdirSync(backupDir(), { recursive: true });
  let file = path.join(backupDir(), name);
  let suffix = 1;
  while (fs.existsSync(file)) {
    name = name.replace(/\.tar\.gz$/, `-${suffix}.tar.gz`);
    file = path.join(backupDir(), name);
    suffix += 1;
  }
  fs.writeFileSync(file, buffer);
  return { ok: true, name, size: buffer.length };
}

/** 转成 tar 头的八进制字段：定宽、左补零、以 NUL 收尾。 */
export function tarOctal(value: number, width: number): string {
  return `${Math.max(0, Math.floor(value)).toString(8).padStart(width - 1, '0')}\0`;
}

/**
 * 构造 512 字节的 ustar 头：名字超过 100 字节时按最后一个 `/` 拆进 prefix 字段，
 * 拆完仍超长就报错；校验和按整块字节求和写入。
 */
export function tarHeader(name: string, size: number, mtime: number, type = '0'): Buffer {
  const header = Buffer.alloc(512);
  let prefix = '';
  if (Buffer.byteLength(name, 'utf8') > 100) {
    const cut = name.lastIndexOf('/', 100);
    if (cut <= 0) throw fail('BACKUP_PATH_TOO_LONG', `Backup path is too long: ${name}`);
    prefix = name.slice(0, cut);
    name = name.slice(cut + 1);
    if (Buffer.byteLength(prefix, 'utf8') > 155 || Buffer.byteLength(name, 'utf8') > 100) {
      throw fail('BACKUP_PATH_TOO_LONG', `Backup path is too long: ${name}`);
    }
  }
  header.write(name, 0, 100, 'utf8');
  header.write(tarOctal(0o644, 8), 100, 8, 'ascii');
  header.write(tarOctal(0, 8), 108, 8, 'ascii');
  header.write(tarOctal(0, 8), 116, 8, 'ascii');
  header.write(tarOctal(size, 12), 124, 12, 'ascii');
  header.write(tarOctal(mtime, 12), 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefix) header.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

/** 把若干条目打成 tar：每段数据按 512 字节补齐，结尾两个全零块。 */
export function tarPack(entries: TarEntry[]): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const data = entry.data;
    chunks.push(tarHeader(entry.name, data.length, Math.floor((entry.mtime ?? Date.now()) / 1000)));
    chunks.push(data);
    const padding = (512 - (data.length % 512)) % 512;
    if (padding > 0) chunks.push(Buffer.alloc(padding));
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}

/** 解析 tar：只取普通文件（类型 0），遇到全零块或长度异常即停止。 */
export function tarUnpack(buffer: Buffer): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0+$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0+$/, '');
    const name = prefix ? `${prefix}/${rawName}` : rawName;
    const sizeText = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = sizeText ? parseInt(sizeText, 8) : 0;
    const type = String.fromCharCode(header[156] || 0x30);
    offset += 512;
    if (!Number.isFinite(size) || size < 0) break;
    if (type === '0' || type === '\0' || type === ' ') {
      entries.push({ name, data: buffer.subarray(offset, offset + size) });
    }
    offset += Math.ceil(size / 512) * 512;
  }
  return entries;
}

/**
 * 定位要读的备份文件：给了路径就校验后缀、存在性、必须是文件且不超过 200 MB；
 * 没给路径则按名字取内置备份目录里的文件。
 */
export function backupFileOf(payload: unknown): string {
  const body = asRecord(payload);
  const raw = typeof body.path === 'string' ? body.path.trim() : '';
  if (raw) {
    const file = path.resolve(raw);
    if (!/\.tar\.gz$/i.test(file)) throw fail('BAD_BACKUP_PATH', 'Invalid backup file path');
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      throw fail('BAD_BACKUP_PATH', 'Backup file not found');
    }
    if (!stat.isFile()) throw fail('BAD_BACKUP_PATH', 'Backup path is not a file');
    if (stat.size > 200 * 1024 * 1024) throw fail('BAD_BACKUP_PATH', 'Backup file is too large');
    return file;
  }
  return backupPathOf(body.name);
}

/** 读一个下方加载器已确认存在的成员。 */
function archiveEntryOf(map: Map<string, Buffer>, name: string): Buffer {
  const data = map.get(name);
  if (data === undefined) throw fail('BAD_BACKUP', `Backup entry is missing: ${name}`);
  return data;
}

/** 读备份：gunzip 后解 tar，取出 `manifest.json` 并校验格式，返回文件、条目、索引与清单。 */
export function readBackupArchive(payload: unknown): BackupArchive {
  const file = backupFileOf(payload);
  const compressed = fs.readFileSync(file);
  const buffer = zlib.gunzipSync(compressed);
  const entries = tarUnpack(buffer);
  const map = new Map(entries.map((entry): [string, Buffer] => [entry.name, entry.data]));
  const parsed = JSON.parse(archiveEntryOf(map, 'manifest.json').toString('utf8')) as unknown;
  const manifestRow = asRecord(parsed);
  if (!parsed || typeof parsed !== 'object' || manifestRow.format !== BACKUP_FORMAT) {
    throw fail('BAD_BACKUP', 'Backup manifest is missing or unsupported');
  }
  return { file, entries, map, manifest: parsed as BackupManifest };
}

/** 递归列出目录下的文件，给出相对路径、体积与 mtime，供打包和恢复共用。 */
export function walkTrashFiles(root: string, relative = ''): Array<{ rel: string; size: number; mtime: number }> {
  const out: Array<{ rel: string; size: number; mtime: number }> = [];
  const dir = relative ? path.join(root, relative) : root;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const rel = relative ? `${relative}/${name}` : name;
    const full = path.join(root, rel);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) out.push(...walkTrashFiles(root, rel));
    else if (stat.isFile()) out.push({ rel, size: stat.size, mtime: Math.round(stat.mtimeMs) });
  }
  return out;
}

/** 判断插件是否进备份清单：排除官方、不可卸载、本地来源与 `@deepseek-ai/` 前缀的包。 */
export function isBackupPlugin(item: PluginInventoryItem): item is PluginInventoryItem & { moduleName: string } {
  if (!item || typeof item.moduleName !== 'string' || !item.moduleName) return false;
  if (item.official === true || item.removable === false) return false;
  if (item.source === 'local') return false;
  if (item.moduleName.startsWith('@deepseek-ai/')) return false;
  return true;
}

/** 从清单或 `{ items }` 形状里取插件数组，形状不对时返回空数组。 */
export function inventoryItemsOf(value: unknown): PluginInventoryItem[] {
  if (Array.isArray(value)) return value as PluginInventoryItem[];
  const row = asRecord(value);
  return Array.isArray(row.items) ? (row.items as PluginInventoryItem[]) : [];
}

/** 备份面板的预览数据：回收站条目数与总体积、可备份插件清单、最近一次备份。 */
export async function backupPreview(ctx: DshHostCtx): Promise<BackupPreview> {
  const trash = readTrash();
  const inventory = await readPluginInventory(ctx);
  const plugins: BackupPluginRow[] = inventoryItemsOf(inventory).filter(isBackupPlugin).map((item) => ({
    name: item.moduleName,
    version: typeof item.version === 'string' ? item.version : '',
    enabled: item.enabled === true,
  }));
  fs.mkdirSync(backupDir(), { recursive: true });
  const backups = listBackupFiles();
  return {
    backupDir: backupDir(),
    trash: { count: trash.length, size: trash.reduce((sum, entry) => sum + (Number(entry.sizeBytes) || 0), 0) },
    plugins,
    lastBackup: backups[0] ?? null,
  };
}

/**
 * 打包备份：默认收回收站，按开关附带设置、插件清单与最近 500 条通知，
 * 写成 tar.gz 后返回文件名、体积与清单。
 */
export async function backupCreate(ctx: DshHostCtx, payload: unknown): Promise<BackupCreateResult> {
  const body = asRecord(payload);
  const includeTrash = body.trash !== false;
  const includeNotifications = body.notifications === true;
  const includePlugins = body.plugins === true;
  const notifications: unknown[] = Array.isArray(body.notificationLog)
    ? (body.notificationLog as unknown[]).filter((item) => item && typeof item === 'object').slice(0, 500)
    : [];
  const state = readState();
  const inventory = await readPluginInventory(ctx);
  const plugins: BackupPluginRow[] = includePlugins ? inventoryItemsOf(inventory).filter(isBackupPlugin).map((item) => ({
    name: item.moduleName,
    version: typeof item.version === 'string' ? item.version : '',
    enabled: item.enabled === true,
    titleZh: typeof item.titleZh === 'string' ? item.titleZh : '',
    titleEn: pickLocalized(item.title) || '',
  })) : [];
  const trash = includeTrash ? readTrash() : [];
  const entries: TarEntry[] = [];
  const trashFiles: Array<{ rel: string; size: number; mtime: number }> = [];
  let trashBytes = 0;
  if (includeTrash) {
    for (const entry of trash) {
      const dir = trashDirOf(entry.trashId);
      for (const file of walkTrashFiles(dir)) {
        trashFiles.push(file);
        trashBytes += file.size;
        entries.push({
          name: `trash/${entry.trashId}/${file.rel}`,
          data: fs.readFileSync(path.join(dir, file.rel)),
          mtime: file.mtime,
        });
      }
    }
  }
  const now = Date.now();
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: now,
    pluginVersion: PLUGIN_VERSION,
    dshVersion: detectHostVersion(),
    contents: {
      settings: true,
      trash: { count: trash.length, size: trashBytes },
      notifications: { count: includeNotifications ? notifications.length : 0 },
      plugins: { count: plugins.length },
    },
  };
  entries.unshift({ name: 'manifest.json', data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'), mtime: now });
  entries.splice(1, 0, { name: 'state.json', data: Buffer.from(`${JSON.stringify(state, null, 2)}\n`, 'utf8'), mtime: now });
  if (includeNotifications) entries.push({ name: 'notifications.json', data: Buffer.from(JSON.stringify(notifications), 'utf8'), mtime: now });
  if (includePlugins) entries.push({ name: 'plugins.json', data: Buffer.from(JSON.stringify(plugins), 'utf8'), mtime: now });
  fs.mkdirSync(backupDir(), { recursive: true });
  const requestedName = typeof body.name === 'string' ? body.name.trim() : '';
  const name = /^(?:dsh-omni-keeper|dsh-keeper)-backup-[A-Za-z0-9_.-]+\.tar\.gz$/.test(String(requestedName)) ? String(requestedName) : backupFileName(new Date(now));
  const dir = typeof body.dir === 'string' && body.dir.trim() ? path.resolve(body.dir.trim()) : backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  const gz = zlib.gzipSync(tarPack(entries), { level: 9 });
  fs.writeFileSync(file, gz);
  return { ok: true, name, path: file, size: gz.length, manifest, plugins, trash: manifest.contents.trash };
}

/** 备份里的插件行 + 当前安装状态（inspect 与 restore 共用同一段判定）。 */
function pluginStatusOf(item: unknown, installed: Map<string, PluginInventoryItem>): BackupPluginStatus {
  const row = asRecord(item);
  const name = typeof row.name === 'string' ? row.name : '';
  const current = installed.get(name);
  return {
    name,
    version: typeof row.version === 'string' ? row.version : '',
    enabled: row.enabled === true,
    titleZh: typeof row.titleZh === 'string' ? row.titleZh : '',
    titleEn: typeof row.titleEn === 'string' ? row.titleEn : '',
    installed: Boolean(current),
    currentVersion: current && typeof current.version === 'string' ? current.version : '',
    currentEnabled: current?.enabled === true,
  };
}

/** 只读检查备份：给出清单、条目数与每个插件在当前环境的安装状态，不写入任何数据。 */
export async function backupInspect(ctx: DshHostCtx, payload: unknown): Promise<BackupInspectResult> {
  const archive = readBackupArchive(payload);
  const { entries, map, manifest } = archive;
  const plugins = JSON.parse(archiveEntryOf(map, 'plugins.json').toString('utf8')) as unknown;
  const notifications = JSON.parse(
    map.get('notifications.json')?.toString('utf8') ?? '[]',
  ) as unknown;
  const inventory = await readPluginInventory(ctx);
  const installed = new Map<string, PluginInventoryItem>(
    inventoryItemsOf(inventory).map((item): [string, PluginInventoryItem] => [item.moduleName ?? '', item]),
  );
  const list: unknown[] = Array.isArray(plugins) ? plugins : [];
  return {
    name: path.basename(archive.file),
    source: archive.file,
    size: fs.statSync(archive.file).size,
    manifest,
    plugins: list.map((item) => pluginStatusOf(item, installed)),
    notificationCount: Array.isArray(notifications) ? notifications.length : 0,
    entryCount: entries.length,
  };
}

/**
 * 恢复备份：按 `step` 分段执行设置、回收站、通知与插件，默认全部执行。
 * 回收站撞上同名条目时按 skip / rename / overwrite 处理，越界路径一律跳过并记错误。
 */
export async function backupRestore(ctx: DshHostCtx, payload: unknown): Promise<BackupRestoreResult> {
  const body = asRecord(payload);
  const { map, manifest } = readBackupArchive(payload);
  const state = JSON.parse(map.get('state.json')?.toString('utf8') ?? 'null') as unknown;
  const notifications = JSON.parse(map.get('notifications.json')?.toString('utf8') ?? '[]') as unknown;
  const plugins = JSON.parse(map.get('plugins.json')?.toString('utf8') ?? '[]') as unknown;
  const conflict = body.conflict === 'overwrite' || body.conflict === 'rename' ? body.conflict : 'skip';
  const result: BackupRestoreResult = {
    ok: true,
    manifest,
    settings: false,
    trash: { added: 0, skipped: 0, overwritten: 0, renamed: 0 },
    notifications: [],
    plugins: [],
    errors: [],
  };
  const step = typeof body.step === 'string' ? body.step : '';
  const want = (name: string): boolean => !step || step === name;
  if (want('settings') && body.settings !== false) {
    if (!state || typeof state !== 'object') throw fail('BAD_BACKUP', 'Backup state is missing');
    writeState(state as Parameters<typeof writeState>[0]);
    result.settings = true;
  }
  if (want('trash') && body.trash !== false) {
    const groups = new Map<string, Array<{ rel: string; entry: string }>>();
    for (const entry of map.keys()) {
      if (!entry.startsWith('trash/')) continue;
      const rest = entry.slice('trash/'.length);
      const slash = rest.indexOf('/');
      if (slash <= 0) continue;
      const id = rest.slice(0, slash);
      const files = groups.get(id);
      if (!files) {
        groups.set(id, [{ rel: rest.slice(slash + 1), entry }]);
      } else {
        files.push({ rel: rest.slice(slash + 1), entry });
      }
    }
    for (const [id, files] of groups) {
      let trashId: string;
      try {
        trashId = sanitizeTrashId(id);
      } catch {
        result.errors.push({ id, message: 'invalid trash id' });
        continue;
      }
      let target = path.join(trashRoot(), trashId);
      const exists = fs.existsSync(target);
      if (exists && conflict === 'skip') {
        result.trash.skipped += 1;
        continue;
      }
      if (exists && conflict === 'rename') {
        let suffix = 1;
        let candidate = `${trashId}-restored`;
        while (fs.existsSync(path.join(trashRoot(), candidate))) {
          suffix += 1;
          candidate = `${trashId}-restored-${suffix}`;
        }
        trashId = candidate;
        target = path.join(trashRoot(), trashId);
        result.trash.renamed += 1;
      } else if (exists && conflict === 'overwrite') {
        fs.rmSync(target, { recursive: true, force: true });
        result.trash.overwritten += 1;
      } else {
        result.trash.added += 1;
      }
      fs.mkdirSync(target, { recursive: true });
      for (const file of files) {
        const dest = path.resolve(target, file.rel);
        if (!dest.startsWith(path.resolve(target) + path.sep)) {
          result.errors.push({ id: trashId, message: `invalid path ${file.rel}` });
          continue;
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, archiveEntryOf(map, file.entry));
      }
    }
  }
  if (want('notifications') && body.notifications !== false) {
    result.notifications = Array.isArray(notifications) ? notifications : [];
  }
  if (want('plugins') && body.plugins !== false) {
    const list: unknown[] = Array.isArray(plugins) ? plugins : [];
    const inventory = await readPluginInventory(ctx);
    const installed = new Map<string, PluginInventoryItem>(
      inventoryItemsOf(inventory).map((item): [string, PluginInventoryItem] => [item.moduleName ?? '', item]),
    );
    result.plugins = list.map((item) => pluginStatusOf(item, installed));
  }
  return result;
}

/** 恢复流程里补装插件：校验包名后按 `name@version` 安装，返回成功与否和底层结果。 */
export async function installPluginForRestore(
  ctx: DshHostCtx,
  payload: unknown,
): Promise<{ ok: boolean; spec: string; result: unknown }> {
  const body = asRecord(payload);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const version = typeof body.version === 'string' ? body.version.trim() : '';
  if (!name || !/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name)) throw fail('BAD_PLUGIN_NAME', 'Invalid plugin package name');
  const manager = asRecord(typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined);
  const installBundle = manager.installBundle;
  if (typeof installBundle !== 'function') throw fail('PLUGIN_MANAGER_UNAVAILABLE', '正在运行的 DSH 没有提供插件安装服务');
  const spec = version ? `${name}@${version}` : name;
  const result = (await (installBundle as (spec: string, options: { enabled: boolean }) => Promise<unknown>).call(
    manager,
    spec,
    { enabled: body.enabled !== false },
  ));
  const application = asRecord(result).application;
  const failed = application === 'failed' || application === 'cancelled';
  return { ok: !failed, spec, result };
}
