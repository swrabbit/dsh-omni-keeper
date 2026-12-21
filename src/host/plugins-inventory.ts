/**
 * 宿主侧插件清单：读取已装插件、作用域分组、名称本地化。
 */
import type {
  LocalizedText,
  PluginInventory,
  PluginInventoryItem,
  PluginPresetInfo,
  PluginScope,
} from '../types/plugin.js';
import fs from 'node:fs';
import path from 'node:path';
import { BUILTIN_TITLES_ZH, CJK_TEXT } from './constants.js';
import { asRecord } from './state.js';
import { readDisabledPatches } from './patch.js';
import { profileDir } from './paths.js';

/* ------------------------------------------------------------- 插件清单 */

/** 清单缓存，有效期内直接复用；启用/卸载等写操作后由调用方把 `at` 置 0 失效。 */
export const inventoryCache: { at: number; value: PluginInventory | null } = { at: 0, value: null };

/** 清单缓存有效期，30 秒。 */
export const INVENTORY_TTL = 30_000;

/** 一个预设的摘要（清单里供筛选/标注用）。 */
export interface PluginPresetSummary {
  id: string;
  name: string;
  default: boolean;
  broken: boolean;
}

/** 带作用域与预设归属的清单行，由 `readPluginScopes` 产出。 */
export interface ScopedPluginItem extends PluginInventoryItem {
  scopes: PluginScope[];
  presets: PluginPresetInfo[];
}

/** 作用域接口的返回值。 */
export interface PluginScopesResult {
  supported: boolean;
  presets: PluginPresetSummary[];
  items: ScopedPluginItem[];
  warning?: string;
}

/** 后缀匹配用的索引行：归一化名 → 中文标题与英文标题。 */
export interface SuffixRow {
  norm: string;
  zh: string;
  en: string | null;
}

/** 宿主 `pluginManager` 的最小形状。 */
interface PluginManagerLike {
  listPlugins(): Promise<unknown>;
  listBundles?(): Promise<unknown>;
}

/** bundle 行合并后的一行元信息。 */
interface PluginInfoRow {
  version: string | null;
  official: boolean;
  availability: string | null;
  removable: boolean;
  source: string | null;
  bundle: string | null;
  title: LocalizedText | null;
  titleEn: string | null;
  titleZh: string | null;
  description: LocalizedText | null;
  icon: string | null;
}

/** 预设组合里的一行。 */
interface PresetRow {
  preset: PluginPresetSummary;
  entryId: string | null;
  moduleName: string;
  enabled: boolean | 'conditional';
  condition: string | null;
  fiberState: string | null;
}

/** 一个插件的引擎声明读取结果：`range` 为声明值，`unreadable` 表示连包清单都没读到。 */
export interface EngineRangeInfo {
  range: string | null;
  unreadable: boolean;
}

/**
 * 包名候选：清单里的 moduleName 有时带入口后缀（`@scope/pkg/dsh`、`pkg/entry`），
 * 直接拼路径会落到入口目录上，所以按「整串 → 前两段 → 第一段」依次试。
 */
function engineNameCandidates(name: string): string[] {
  const segments = name.split('/').filter(Boolean);
  const candidates = [name];
  if (segments.length > 2) candidates.push(segments.slice(0, 2).join('/'));
  if (segments.length > 1 && !name.startsWith('@')) candidates.push(segments[0] ?? name);
  return candidates.filter((value, index) => value && candidates.indexOf(value) === index);
}

/**
 * 按包名回读 profile 里已装包的 package.json，取 `engines.dsh`。
 * 宿主清单接口只给版本、来源这些字段，引擎声明只能从包自己的清单里拿。
 */
export function readEngineRange(moduleName: unknown, version?: unknown): EngineRangeInfo {
  const name = typeof moduleName === 'string' ? moduleName.trim() : '';
  // 内置包随 DSH 安装、不落在 profile 里，读了也只会报缺失，直接跳过。
  if (!name || name.startsWith('@deepseek-ai/')) return { range: null, unreadable: false };
  const expected = typeof version === 'string' ? version.trim() : '';
  let readable = false;
  for (const candidate of engineNameCandidates(name)) {
    const file = path.join(profileDir(), 'node_modules', ...candidate.split('/'), 'package.json');
    try {
      const meta = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        name?: unknown;
        version?: unknown;
        engines?: { dsh?: unknown };
      };
      // 同名包可能装着别的版本，版本对不上就继续看下一个候选。
      if (expected && typeof meta.version === 'string' && meta.version !== expected) continue;
      readable = true;
      const declared = meta.engines && typeof meta.engines.dsh === 'string' ? meta.engines.dsh.trim() : '';
      return { range: declared || null, unreadable: false };
    } catch {
      // 这个候选下没有包清单，换下一个。
    }
  }
  // 一个候选都没读到文件，才算「读不到」。
  return { range: null, unreadable: !readable };
}

function asPluginManager(value: unknown): PluginManagerLike | null {
  if (!value || typeof (value as { listPlugins?: unknown }).listPlugins !== 'function') return null;
  return value as PluginManagerLike;
}

function asPresetsService(value: unknown): DshAgentPresets | null {
  if (!value || typeof (value as { compositionInventory?: unknown }).compositionInventory !== 'function') return null;
  return value as DshAgentPresets;
}

/** 归一化模块名：转小写并去掉非字母数字，只用于名称后缀匹配。 */
export function normalizeModuleName(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** `@deepseek-ai/cordis-plugin-timer` → `timer`；`@deepseek-ai/dsh-llm` → `llm`。 */
export function shortModuleName(value: unknown): string {
  let name = String(value ?? '').trim();
  if (!name) return '';
  if (name.startsWith('@')) {
    const slash = name.indexOf('/');
    if (slash !== -1) name = name.slice(slash + 1);
  }
  return name.replace(/^cordis-plugin-/, '').replace(/^dsh-/, '');
}

/** 取本地化标题：`language` 只是调用方的偏好，缺省时按默认顺序取。 */
export function pickLocalized(value: unknown, language?: string | null): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value !== 'object') return null;
  const table = value as Record<string, unknown>;
  const pick = (key: string | null | undefined): string | null => {
    if (!key) return null;
    const text = table[key];
    return typeof text === 'string' && text !== '' ? text : null;
  };
  if (language) {
    const base = String(language).split('-')[0] ?? '';
    const direct = pick(language) ?? pick(base) ?? pick(base.toLowerCase());
    if (direct) return direct;
  }
  return (
    pick('en') ??
    Object.values(table).find((entry): entry is string => typeof entry === 'string' && entry !== '') ??
    null
  );
}

/** 从本地化标题里取中文：先看常见中文键，再退到第一个含中日韩文字的条目。 */
export function pickChinese(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return CJK_TEXT.test(value) ? value : null;
  if (typeof value !== 'object') return null;
  const table = value as Record<string, unknown>;
  for (const key of ['zh', 'zh-CN', 'zh-Hans', 'zh-Hant', 'zh-TW']) {
    const text = table[key];
    if (typeof text === 'string' && text !== '') return text;
  }
  const first = Object.values(table).find(
    (entry): entry is string => typeof entry === 'string' && entry !== '' && CJK_TEXT.test(entry),
  );
  return typeof first === 'string' ? first : null;
}

/** 查内置插件的中文标题表，兼容原样、全小写与带 `cordis:` 前缀三种写法。 */
export function builtinTitleZh(moduleName: unknown): string | null {
  if (typeof moduleName !== 'string' || moduleName === '') return null;
  return (
    BUILTIN_TITLES_ZH[moduleName] ??
    BUILTIN_TITLES_ZH[moduleName.toLowerCase()] ??
    (moduleName.startsWith('cordis:')
      ? BUILTIN_TITLES_ZH['cordis:' + moduleName.slice('cordis:'.length)]
      : null) ??
    null
  );
}

/** 按名称后缀反查唯一的中文标题：候选多于一个、一个都没有或后缀短于 3 字符时返回 null。 */
export function uniqueSuffixTitle(index: SuffixRow[], key: string): { zh: string; en: string | null } | null {
  if (!key || key.length < 3) return null;
  const matches = new Map<string, string | null>();
  for (const row of index) {
    if (!row.zh || row.norm === key) continue;
    if (!row.norm.endsWith(key) && !key.endsWith(row.norm)) continue;
    if (!matches.has(row.zh)) matches.set(row.zh, row.en ?? null);
  }
  if (matches.size !== 1) return null;
  const first = [...matches.entries()][0];
  if (!first) return null;
  const [zh, en] = first;
  return { zh, en };
}

/**
* 读取宿主插件清单，并与 profile 的 bundle 行做连接，让插件页能在每个条目
* 旁显示版本、来源和加载状态。只读：这里不改任何启用状态。
*/
export async function readPluginInventory(ctx: DshHostCtx): Promise<PluginInventory> {
  const now = Date.now();
  if (inventoryCache.value && now - inventoryCache.at < INVENTORY_TTL) return inventoryCache.value;
  const manager = typeof ctx.get === 'function' ? asPluginManager(ctx.get('pluginManager')) : null;
  if (!manager) {
    const unsupported: PluginInventory = { supported: false, reason: 'manager-missing', items: [] };
    inventoryCache.at = now;
    inventoryCache.value = unsupported;
    return unsupported;
  }
  let plugins: unknown = [];
  let bundles: unknown = [];
  let failure: string | null = null;
  try {
    plugins = await manager.listPlugins();
  } catch (error) {
    plugins = [];
    failure = error instanceof Error ? error.message : String(error);
  }
  try {
    const listBundles = manager.listBundles;
    if (typeof listBundles === 'function') bundles = await listBundles.call(manager);
  } catch (error) {
    bundles = [];
    if (!failure) failure = error instanceof Error ? error.message : String(error);
  }
  const byModule = new Map<string, PluginInfoRow>();
  const rowsByRowId = new Map<string, { info: PluginInfoRow; moduleName: string }>();
  const suffixIndex: SuffixRow[] = [];
  for (const bundleRaw of Array.isArray(bundles) ? bundles : []) {
    const bundle = asRecord(bundleRaw);
    const meta = asRecord(bundle.meta);
    const rows = Array.isArray(bundle.rows) ? bundle.rows : [];
    const bundleZh = pickChinese(meta.title);
    const bundleNorm = normalizeModuleName(bundle.name);
    if (bundleZh && bundleNorm) suffixIndex.push({ norm: bundleNorm, zh: bundleZh, en: pickLocalized(meta.title) });
    for (const rowRaw of rows) {
      const row = asRecord(rowRaw);
      const rowMeta = asRecord(row.meta);
      const key = normalizeModuleName(row.moduleName);
      if (!key) continue;
      const shortKey = normalizeModuleName(shortModuleName(row.moduleName));
      const titleValue = rowMeta.title ?? meta.title ?? null;
      const descriptionValue = rowMeta.description ?? meta.description ?? null;
      const zhTitle = pickChinese(titleValue) ?? bundleZh;
      const info: PluginInfoRow = {
        version: typeof bundle.version === 'string' ? bundle.version : null,
        official: bundle.official === true,
        availability: typeof bundle.availability === 'string' ? bundle.availability : null,
        removable: bundle.removable === true,
        source: typeof bundle.source === 'string' ? bundle.source : null,
        bundle: typeof bundle.name === 'string' ? bundle.name : null,
        // 宿主原样透传的多语言表，按契约收窄；运行时值不变。
        title: titleValue as LocalizedText | null,
        titleEn: pickLocalized(titleValue),
        titleZh: zhTitle,
        description: descriptionValue as LocalizedText | null,
        icon:
          typeof rowMeta.icon === 'string' ? rowMeta.icon : typeof meta.icon === 'string' ? meta.icon : null,
      };
      byModule.set(key, info);
      if (shortKey && shortKey !== key && !byModule.has(shortKey)) byModule.set(shortKey, info);
      if (typeof row.rowId === 'string' && row.rowId) {
        rowsByRowId.set(row.rowId, {
          info,
          moduleName: typeof row.moduleName === 'string' ? row.moduleName : '',
        });
      }
      if (zhTitle) {
        suffixIndex.push({ norm: key, zh: zhTitle, en: pickLocalized(titleValue) });
        if (shortKey && shortKey !== key) {
          suffixIndex.push({ norm: shortKey, zh: zhTitle, en: pickLocalized(titleValue) });
        }
      }
    }
  }
  const items: PluginInventoryItem[] = (Array.isArray(plugins) ? plugins : []).map(
    (entryRaw): PluginInventoryItem => {
      const entry = asRecord(entryRaw);
      const key = normalizeModuleName(entry.moduleName);
      const shortName = shortModuleName(entry.moduleName) || String(entry.moduleName ?? '');
      const shortKey = normalizeModuleName(shortName);
      const info = byModule.get(key) ?? (shortKey ? byModule.get(shortKey) : null) ?? null;
      const suffixTitle = uniqueSuffixTitle(suffixIndex, key) ?? uniqueSuffixTitle(suffixIndex, shortKey);
      const zhTitle =
        info?.titleZh ??
        builtinTitleZh(shortName) ??
        builtinTitleZh(entry.moduleName) ??
        suffixTitle?.zh ??
        null;
      return {
        entryId: typeof entry.entryId === 'string' ? entry.entryId : null,
        moduleName: typeof entry.moduleName === 'string' ? entry.moduleName : null,
        shortName,
        key,
        enabled: entry.enabled === true,
        fiberPhase: typeof entry.fiberPhase === 'string' ? entry.fiberPhase : null,
        readOnlyReason: typeof entry.readOnlyReason === 'string' ? entry.readOnlyReason : null,
        patchId: typeof entry.patchId === 'string' ? entry.patchId : null,
        version: info?.version ?? null,
        official: info?.official ?? null,
        availability: info?.availability ?? null,
        removable: info?.removable ?? null,
        source: info?.source ?? null,
        bundle: info?.bundle ?? null,
        title: info?.title ?? suffixTitle?.en ?? zhTitle ?? null,
        titleZh: zhTitle,
        description: info?.description ?? null,
        icon: info?.icon ?? null,
      };
    },
  );
  const presentIds = new Set(
    items.map((item) => normalizeModuleName(item.entryId)).filter((key): key is string => Boolean(key)),
  );
  const presentModules = new Set(
    items.map((item) => normalizeModuleName(item.moduleName)).filter((key): key is string => Boolean(key)),
  );
  const ghosts: PluginInventoryItem[] = [];
  for (const patch of readDisabledPatches()) {
    const idKey = normalizeModuleName(patch.id);
    if (!idKey || presentIds.has(idKey)) continue;
    const matched = rowsByRowId.get(patch.id);
    const moduleName = patch.name || matched?.moduleName || patch.id;
    const key = normalizeModuleName(moduleName);
    if (!key || presentModules.has(key)) continue;
    const shortName = shortModuleName(moduleName) || String(moduleName);
    const shortKey = normalizeModuleName(shortName);
    const info = matched?.info ?? byModule.get(key) ?? (shortKey ? byModule.get(shortKey) : null) ?? null;
    const suffixTitle = uniqueSuffixTitle(suffixIndex, key) ?? uniqueSuffixTitle(suffixIndex, shortKey);
    const zhTitle =
      info?.titleZh ??
      builtinTitleZh(shortName) ??
      builtinTitleZh(moduleName) ??
      suffixTitle?.zh ??
      null;
    ghosts.push({
      entryId: patch.id,
      moduleName,
      shortName,
      key,
      enabled: false,
      fiberPhase: null,
      readOnlyReason: null,
      patchId: patch.id,
      disabledByProfile: true,
      version: info?.version ?? null,
      official: info?.official ?? null,
      availability: info?.availability ?? null,
      removable: info?.removable ?? null,
      source: info?.source ?? null,
      bundle: info?.bundle ?? null,
      title: info?.title ?? suffixTitle?.en ?? zhTitle ?? null,
      titleZh: zhTitle,
      description: info?.description ?? null,
      icon: info?.icon ?? null,
    });
  }
  // 引擎声明由本插件回读包清单补上；宿主清单接口没有这个字段。
  const allItems = items.concat(ghosts).map((item) => {
    const engine = readEngineRange(item.moduleName, item.version);
    return { ...item, engineRange: engine.range, engineUnreadable: engine.unreadable };
  });
  const value: PluginInventory = failure
    ? { supported: true, items: allItems, warning: failure }
    : { supported: true, items: allItems };
  inventoryCache.at = now;
  inventoryCache.value = value;
  return value;
}

/**
* 把每条清单行拆到它所在的组装面：宿主 Loader 挂载的算全局，Agent 预设
* 声明的算会话级，同一个模块也可能两者皆是（基础组装挂载的很多工具，预设
* 也会声明）。只读：预设行由预设自己管理，本插件不碰。
*/
export const scopeCache: { at: number; value: PluginScopesResult | null } = { at: 0, value: null };

/** 作用域结果的缓存有效期，同样 30 秒。 */
export const SCOPE_TTL = 30_000;

/** 把清单行按组合平面拆成全局 / 预设作用域；宿主没有 `agentPresets` 服务时全部按全局返回。 */
export async function readPluginScopes(ctx: DshHostCtx): Promise<PluginScopesResult> {
  const now = Date.now();
  if (scopeCache.value && now - scopeCache.at < SCOPE_TTL) return scopeCache.value;
  const inventory = await readPluginInventory(ctx);
  const items: ScopedPluginItem[] = (Array.isArray(inventory.items) ? inventory.items : []).map((item) => ({
    ...item,
    scopes: ['global'] as PluginScope[],
    presets: [] as PluginPresetInfo[],
  }));
  const presetsService = typeof ctx.get === 'function' ? asPresetsService(ctx.get('agentPresets')) : null;
  const supported = Boolean(presetsService);
  let warning: string | null = typeof inventory.warning === 'string' ? inventory.warning : null;
  const presets: PluginPresetSummary[] = [];
  const presetRows: PresetRow[] = [];
  if (presetsService) {
    const loadCompositions = presetsService.compositionInventory;
    const loadRegistry = presetsService.list;
    let compositions: unknown = [];
    let registry: unknown = [];
    try {
      compositions = typeof loadCompositions === 'function' ? await loadCompositions.call(presetsService) : [];
    } catch (error) {
      warning = warning ?? (error instanceof Error ? error.message : String(error));
      compositions = [];
    }
    try {
      registry = typeof loadRegistry === 'function' ? await loadRegistry.call(presetsService) : [];
    } catch {
      registry = [];
    }
    const registryNames = new Map<string, string>();
    for (const rowRaw of Array.isArray(registry) ? registry : []) {
      const row = asRecord(rowRaw);
      if (typeof row.id !== 'string') continue;
      registryNames.set(row.id, typeof row.name === 'string' && row.name ? row.name : row.id);
    }
    for (const compositionRaw of Array.isArray(compositions) ? compositions : []) {
      const composition = asRecord(compositionRaw);
      const id = typeof composition.id === 'string' ? composition.id : null;
      if (!id) continue;
      const name =
        typeof composition.name === 'string' && composition.name ? composition.name : (registryNames.get(id) ?? id);
      const preset: PluginPresetSummary = {
        id,
        name,
        default: composition.isDefault === true,
        broken: composition.broken === true,
      };
      presets.push(preset);
      for (const rowRaw of Array.isArray(composition.rows) ? composition.rows : []) {
        const row = asRecord(rowRaw);
        const moduleName = typeof row.moduleName === 'string' ? row.moduleName : '';
        if (!moduleName) continue;
        presetRows.push({
          preset,
          entryId: typeof row.entryId === 'string' ? row.entryId : null,
          moduleName,
          enabled: row.enabled === true ? true : row.enabled === 'conditional' ? 'conditional' : false,
          condition: typeof row.condition === 'string' ? row.condition : null,
          fiberState: typeof row.fiberState === 'string' ? row.fiberState : null,
        });
      }
    }
  }
  const byKey = new Map<string, ScopedPluginItem>();
  for (const item of items) {
    if (item.key) byKey.set(item.key, item);
    const shortKey = normalizeModuleName(item.shortName);
    if (shortKey && !byKey.has(shortKey)) byKey.set(shortKey, item);
  }
  const presetInfo = (row: PresetRow): PluginPresetInfo => ({
    id: row.preset.id,
    name: row.preset.name,
    default: row.preset.default === true,
    enabled: row.enabled,
    condition: row.condition,
  });
  const seenModules = new Set<string>();
  for (const row of presetRows) {
    const key = normalizeModuleName(row.moduleName);
    if (!key) continue;
    const target = byKey.get(key) ?? byKey.get(normalizeModuleName(shortModuleName(row.moduleName)));
    if (!target) continue;
    if (!target.presets.some((preset) => preset.id === row.preset.id)) {
      target.presets.push(presetInfo(row));
    }
    if (target.scopes.indexOf('session') === -1) target.scopes.push('session');
    seenModules.add(key);
  }
  // 仅出现在预设里的行（如 `persona`）：合成清单条目，让列表能给它打标签、
  // 做筛选，标记为只读且不可卸载。
  const synthetic = new Map<string, ScopedPluginItem>();
  for (const row of presetRows) {
    const key = normalizeModuleName(row.moduleName);
    if (!key || seenModules.has(key)) continue;
    if (byKey.has(key) || byKey.has(normalizeModuleName(shortModuleName(row.moduleName)))) continue;
    let item = synthetic.get(key);
    if (!item) {
      item = {
        entryId: row.entryId,
        moduleName: row.moduleName,
        shortName: shortModuleName(row.moduleName) || row.moduleName,
        key,
        enabled: true,
        fiberPhase: row.fiberState ?? null,
        readOnlyReason: 'preset-managed',
        patchId: null,
        version: null,
        official: null,
        availability: null,
        removable: false,
        source: null,
        bundle: null,
        title: row.moduleName,
        titleZh: null,
        description: null,
        icon: null,
        scopes: ['session'] as PluginScope[],
        presets: [],
      };
      synthetic.set(key, item);
    }
    if (!item.presets.some((preset) => preset.id === row.preset.id)) {
      item.presets.push(presetInfo(row));
    }
    if (typeof row.entryId === 'string' && row.entryId && !item.entryId) item.entryId = row.entryId;
    seenModules.add(key);
  }
  const value: PluginScopesResult = {
    supported,
    presets,
    items: [...items, ...synthetic.values()],
    ...(warning ? { warning } : {}),
  };
  scopeCache.at = now;
  scopeCache.value = value;
  return value;
}
