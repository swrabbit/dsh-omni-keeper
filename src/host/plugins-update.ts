/**
 * 宿主侧插件更新：查 npm 最新版、算更新计划、执行更新与进度。
 */
import { inventoryCache, readPluginInventory, scopeCache } from './plugins-inventory.js';
import {
  UPDATE_CHECK_BUDGET_MS,
  UPDATE_CHECK_CONCURRENCY,
  UPDATE_CHECK_RETRY_DELAY_MS,
  UPDATE_CHECK_TIMEOUT_MS,
} from './constants.js';
import { fetchLatestVersion, isRetriableFailure, registrySources } from './registry.js';
import { debugLine } from './notify-queue.js';
import { asRecord } from './state.js';
import type { PluginInventory } from '../types/plugin.js';

/**
 * 单个包的终态：可更新、已最新、未查到。
 *
 * `updateAvailable` 只能表达前两者，查询失败时会退化成 `false`——正是这个退化让界面
 * 把「没查到」说成「已是最新」。所以另给一个显式状态，界面按它分别处理。
 */
export type UpdateCheckState = 'outdated' | 'current' | 'unavailable';

/** 单个包的更新检查结果：当前版本、最新版本与是否可更新。 */
export interface UpdateCheckItem {
  entryId: string | null;
  moduleName: string;
  current: string;
  latest: string | null;
  updateAvailable: boolean;
  state: UpdateCheckState;
  error?: string;
}

/** 一次「检查更新」的聚合结果。 */
export interface UpdateCheckResult {
  supported: boolean;
  checkedAt: number;
  items: UpdateCheckItem[];
}

/** 检查结果的内存缓存（10 分钟）。 */
export interface UpdateCheckCache {
  at: number;
  value: UpdateCheckResult | null;
}

/** 宿主 `listVersions` 给的一条版本记录。 */
export interface VersionEntry {
  version: string;
  incompatible?: boolean;
  reason?: string;
  problem?: string;
  message?: string;
}

/** `listVersions` 的返回。`status` 不是 `listed` 时用 `problem` / `reason` 说明原因。 */
export interface PluginManagerVersions {
  status?: string;
  problem?: string;
  reason?: string;
  versions?: VersionEntry[];
}

/** 因不兼容而被挡下的最新版本。 */
export interface IncompatibleVersion {
  version: string;
  reason: string;
}

/** 宿主插件管理服务的最小读面。所述 `registries` 只用于展示，老版本 DSH 没有它。 */
export interface PluginManagerService {
  listBundles(): Promise<unknown>;
  listVersions(name: string): Promise<PluginManagerVersions | null | undefined>;
  updateBundle(name: string, version: string, options?: { requestId: string }): Promise<unknown>;
  registries?(): Promise<unknown>;
}

/** 宿主当前安装源的只读快照；`resolved` 是更新时真正会用的那个源。 */
export interface PluginRegistries {
  registry: string | null;
  fallbackRegistries: string[];
  resolved: string | null;
}

/** 一次可执行的更新计划。 */
export interface UpdatePlan {
  name: string;
  from: string;
  to: string;
  hmr: boolean;
  versions: string[];
}

/** 进度表里的一行。 */
export interface UpdateProgressEntry {
  step: string;
  startedAt: number;
  updatedAt: number;
}

/** 给客户端轮询的进度。 */
export interface UpdateProgress extends UpdateProgressEntry {
  requestId: string;
}

/** 更新失败的报错体。 */
export interface UpdateError {
  message: string;
  code: unknown;
}

/** 更新成功。 */
export interface UpdateResultOk extends UpdatePlan {
  ok: true;
  installed: string | null;
  result: unknown;
}

/** 更新失败（含计划本身失败）。 */
export interface UpdateResultFail extends UpdatePlan {
  ok: false;
  installed?: string | null;
  result?: unknown;
  error: UpdateError;
}

/**
* 不引入依赖比较两个 semver 字符串。预发布版本排在同版本正式版之前，
* 按段逐一比较。
*/
export function compareVersionStrings(a: unknown, b: unknown): number {
  const parsed = (value: unknown): { core: number[]; pre: string[] } => {
    const clean = String(value || '').trim().replace(/^v/i, '').split('+')[0] ?? '';
    const dash = clean.indexOf('-');
    const core = (dash === -1 ? clean : clean.slice(0, dash)).split('.');
    const pre = dash === -1 ? [] : clean.slice(dash + 1).split('.');
    return { core: core.map((part) => Number.parseInt(part, 10) || 0), pre };
  };
  const left = parsed(a);
  const right = parsed(b);
  const count = Math.max(left.core.length, right.core.length);
  for (let i = 0; i < count; i += 1) {
    const x = left.core[i] || 0;
    const y = right.core[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0;
  if (left.pre.length === 0) return 1;
  if (right.pre.length === 0) return -1;
  const preCount = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < preCount; i += 1) {
    const x = left.pre[i];
    const y = right.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      const dx = Number.parseInt(x, 10);
      const dy = Number.parseInt(y, 10);
      if (dx !== dy) return dx > dy ? 1 : -1;
    } else if (nx !== ny) {
      return nx ? -1 : 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

/** 查一个包的最新版本；源选择、连接复用与降级都交给 registry 层。 */
export async function fetchLatestPackageVersion(name: string, timeoutMs: number): Promise<string | null> {
  const lookup = await fetchLatestVersion(name, timeoutMs);
  return lookup.version;
}

/** 更新检查结果缓存，有效期内复用；安装或更新成功后由调用方把 `at` 置 0 失效。 */
export const updateCheckCache: UpdateCheckCache = { at: 0, value: null };

/** 更新检查缓存 10 分钟：查 npm registry 是网络请求，不能每次开面板都打一轮。 */
export const UPDATE_CHECK_TTL = 10 * 60 * 1000;

/** 非 npm 来源：这些 `source` 去 registry 查注定失败，直接不列入候选。 */
const NON_REGISTRY_SOURCE = /^(link:|file:|workspace:|portal:|patch:|git\+|github:|https?:|\.\.?[\\/]|[a-z]:[\\/])/i;

/** 正在进行的一轮全量检查：静默检查与手动检查共用，避免同时打两遍 registry。 */
let inFlightCheck: Promise<UpdateCheckResult> | null = null;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === 'function') timer.unref();
  });

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** 一个包的一次查询结果。 */
interface PackageLookup {
  latest: string | null;
  error?: string;
}

/**
 * 一个条目名对应的 registry 包名。
 * bundle 内部导出的子模块（如 `billion-context/dsh-compaction-gate`）在 registry 上没有
 * 独立包，查它只会拿到 405/404，所以统一归到顶层包。
 */
export function registryPackageName(moduleName: string): string {
  const parts = moduleName.split('/');
  if (moduleName.startsWith('@')) return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : moduleName;
  return parts[0] ?? moduleName;
}

/**
 * 在宿主的 bundle 列表里找插件。大多数插件行写的就是包名，精确命中即可；
 * 一个包挂多个入口时插件行是「包名/入口」（如 `@scope/pkg/dsh`），而 bundle 名只到包名，
 * 精确匹配会落空，所以再按去掉入口的包名找一次。
 */
function findBundle(bundles: unknown, name: string): Record<string, unknown> | null {
  const list = Array.isArray(bundles) ? (bundles as unknown[]) : [];
  const exact = list.find((bundle) => asRecord(bundle).name === name);
  if (exact) return asRecord(exact);
  const pkg = registryPackageName(name);
  if (!pkg || pkg === name) return null;
  const matched = list.find((bundle) => asRecord(bundle).name === pkg);
  return matched ? asRecord(matched) : null;
}

/** 按包名聚合候选：同一个包暴露多个入口时只查一次。 */
function collectCandidates(inventory: PluginInventory, only: string[]): Map<string, string> {
  const wanted = only.length > 0 ? new Set(only) : null;
  const candidates = new Map<string, string>();
  for (const item of inventory.items) {
    if (!item) continue;
    const moduleName = typeof item.moduleName === 'string' ? item.moduleName : '';
    const version = typeof item.version === 'string' ? item.version : '';
    if (!moduleName || !version) continue;
    const pkg = registryPackageName(moduleName);
    if (wanted && !wanted.has(moduleName) && !wanted.has(pkg)) continue;
    if (candidates.has(pkg)) continue;
    if (item.official === true) continue;
    if (/^@deepseek-ai\//i.test(moduleName)) continue;
    if (item.readOnlyReason === 'management-required' || item.readOnlyReason === 'preset-managed') continue;
    const source = typeof item.source === 'string' ? item.source : '';
    if (NON_REGISTRY_SOURCE.test(source)) continue;
    candidates.set(pkg, version);
  }
  return candidates;
}

/**
 * 查一批包：并发 6、单包 3 秒、整批 8 秒预算，网络类失败重试一次。
 * 超预算的包直接记「未查到」，不让一个慢包拖住整张表。
 */
async function lookupPackages(names: string[]): Promise<Map<string, PackageLookup>> {
  const lookups = new Map<string, PackageLookup>();
  const deadline = Date.now() + UPDATE_CHECK_BUDGET_MS;
  const budgetOf = (): number => Math.max(400, Math.min(UPDATE_CHECK_TIMEOUT_MS, deadline - Date.now()));
  const usable = (): boolean => deadline - Date.now() > UPDATE_CHECK_RETRY_DELAY_MS + 400;
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < names.length) {
      const index = cursor;
      cursor += 1;
      const name = names[index];
      if (!name) continue;
      if (Date.now() >= deadline) {
        lookups.set(name, { latest: null, error: '检查超时' });
        continue;
      }
      try {
        const found = await fetchLatestVersion(name, budgetOf());
        lookups.set(name, { latest: found.version });
        continue;
      } catch (error) {
        if (!isRetriableFailure(error) || !usable()) {
          lookups.set(name, { latest: null, error: messageOf(error) });
          continue;
        }
        await sleep(UPDATE_CHECK_RETRY_DELAY_MS);
        try {
          const retried = await fetchLatestVersion(name, budgetOf());
          lookups.set(name, { latest: retried.version });
        } catch (retryError) {
          lookups.set(name, { latest: null, error: messageOf(retryError) });
        }
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(UPDATE_CHECK_CONCURRENCY, names.length) }, worker));
  return lookups;
}

/** 真正干活的一轮检查：读清单、查版本、组装三态结果并打点。 */
async function runUpdateCheck(ctx: DshHostCtx, only: string[]): Promise<UpdateCheckResult> {
  const startedAt = Date.now();
  const inventory = await readPluginInventory(ctx);
  const inventoryMs = Date.now() - startedAt;
  const candidates = collectCandidates(inventory, only);
  const names = [...candidates.keys()];
  const lookups = await lookupPackages(names);

  const items: UpdateCheckItem[] = [];
  for (const item of inventory.items) {
    if (!item) continue;
    const moduleName = typeof item.moduleName === 'string' ? item.moduleName : '';
    const pkg = registryPackageName(moduleName);
    if (!candidates.has(pkg)) continue;
    const current =
      typeof item.version === 'string' && item.version ? item.version : (candidates.get(pkg) ?? '');
    if (!current) continue;
    const found = lookups.get(pkg);
    const latest = found?.latest ?? null;
    const outdated = Boolean(latest) && compareVersionStrings(latest, current) > 0;
    items.push({
      entryId: item.entryId,
      moduleName,
      current,
      latest,
      updateAvailable: outdated,
      state: found?.error ? 'unavailable' : outdated ? 'outdated' : 'current',
      ...(found?.error ? { error: found.error } : {}),
    });
  }

  const value: UpdateCheckResult = {
    supported: inventory.supported !== false,
    checkedAt: Date.now(),
    items,
  };
  const failedEntries = items.filter((entry) => entry.state === 'unavailable');
  const failed = failedEntries.length;
  debugLine(ctx, 'update-check', {
    candidates: names.length,
    rows: items.length,
    found: items.length - failed,
    failed,
    failedNames: failedEntries.map((entry) => `${entry.moduleName}: ${entry.error ?? '未知原因'}`),
    inventoryMs,
    totalMs: value.checkedAt - startedAt,
    sources: registrySources(),
  });
  if (only.length === 0) {
    updateCheckCache.at = value.checkedAt;
    updateCheckCache.value = value;
  }
  return value;
}

/**
 * 向 npm 查询 profile 里每个 npm 管理的第三方插件的最新发布版本。
 * 只读且手动触发：不做任何安装或更新。
 *
 * `only` 给单项重试用：只查指定包，且不写共享缓存。
 */
export async function checkPluginUpdates(
  ctx: DshHostCtx,
  options?: { only?: string[] },
): Promise<UpdateCheckResult> {
  const only = (options?.only ?? [])
    .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
    .map((name) => name.trim());
  if (only.length > 0) return runUpdateCheck(ctx, only);
  const cached = updateCheckCache.value;
  if (cached && Date.now() - updateCheckCache.at < UPDATE_CHECK_TTL) return cached;
  if (inFlightCheck) return inFlightCheck;
  const task = runUpdateCheck(ctx, only);
  inFlightCheck = task;
  try {
    return await task;
  } finally {
    inFlightCheck = null;
  }
}

/** 宿主能安装的版本中最高的 semver；listVersions 可能含不兼容的预发布版。 */
export function latestCompatibleVersion(versions: unknown): string {
  if (!Array.isArray(versions)) return '';
  const list = (versions as unknown[])
    .filter((entry): entry is VersionEntry => {
      const row = asRecord(entry);
      return typeof row.version === 'string' && Boolean(row.version) && row.incompatible !== true;
    })
    .map((entry) => entry.version);
  list.sort((a, b) => compareVersionStrings(b, a));
  return list[0] || '';
}

/** 找出版本列表里比当前更高、却被宿主判为不兼容的最新一版，用来解释「为什么升不上去」。 */
export function newestIncompatibleVersion(versions: unknown, currentVersion: string): IncompatibleVersion | null {
  if (!Array.isArray(versions)) return null;
  const blocked = (versions as unknown[])
    .filter((entry) => asRecord(entry).incompatible === true && typeof asRecord(entry).version === 'string')
    .filter((entry) => compareVersionStrings(asRecord(entry).version, currentVersion) > 0)
    .sort((a, b) => compareVersionStrings(asRecord(b).version, asRecord(a).version))[0];
  if (!blocked) return null;
  const row = asRecord(blocked);
  const version = typeof row.version === 'string' ? row.version : '';
  const reason = [row.reason, row.problem, row.message].find(
    (value) => typeof value === 'string' && value.trim(),
  );
  return {
    version,
    reason: typeof reason === 'string' ? reason.trim() : '',
  };
}

/** 取宿主的 pluginManager，并确认列包、列版本、更新三项能力齐全；缺一项直接报错。 */
export function pluginManagerService(ctx: DshHostCtx): PluginManagerService {
  const pm = asRecord(typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined);
  if (typeof pm.listBundles !== 'function' || typeof pm.listVersions !== 'function' || typeof pm.updateBundle !== 'function') {
    throw new Error('当前 DSH 未提供插件管理服务');
  }
  return pm as unknown as PluginManagerService;
}

/**
 * 读宿主当前的安装源，只用于界面提示：官方源在国内更新一个包要一两分钟，
 * 界面上给出「可以切镜像」的指引比让用户干等有用。宿主没暴露这个读面时返回 null，
 * 调用方按「不知道源」处理，不显示任何针对性提示。
 */
export async function readPluginRegistries(ctx: DshHostCtx): Promise<PluginRegistries | null> {
  const pm = asRecord(typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined);
  if (typeof pm.registries !== 'function') return null;
  try {
    const raw = asRecord(await (pm.registries as () => Promise<unknown>)());
    const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
    const fallback = Array.isArray(raw.fallbackRegistries)
      ? raw.fallbackRegistries.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      : [];
    const value: PluginRegistries = { registry: textOf(raw.registry), fallbackRegistries: fallback, resolved: textOf(raw.resolved) };
    debugLine(ctx, 'plugin-registries', value);
    return value;
  } catch (error) {
    debugLine(ctx, 'plugin-registries-failed', { message: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

/**
 * 预演一次更新，不写任何东西：校验包名存在、来源必须是 npm / registry、官方插件不放行，
 * 再按版本列表算出最高兼容版本，并附上最近 8 个可用版本供界面展示。
 */
export async function planPluginUpdate(ctx: DshHostCtx, payload: unknown): Promise<UpdatePlan> {
  const body = asRecord(payload);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) throw new Error('缺少插件包名');
  const pm = pluginManagerService(ctx);
  // 先列包：客户端传的是插件行的模块名，一个包挂多个入口时会带 `/dsh` 这类后缀，
  // 而列版本和更新都得用宿主认的包名，所以这一步不能再和 listVersions 并行。
  const bundles = await pm.listBundles();
  const target = findBundle(bundles, name);
  if (!target) throw new Error('未找到该插件');
  if (target.official === true) throw new Error('官方插件不能在这里更新');
  if (target.update !== 'registry') throw new Error('该插件不是从 npm 安装，无法在这里更新');
  const bundleName = typeof target.name === 'string' && target.name ? target.name : name;
  const versionsResult = await pm.listVersions(bundleName).then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!versionsResult.ok) throw versionsResult.error;
  const list = versionsResult.value;
  if (!list || list.status !== 'listed') {
    const problem = typeof list?.problem === 'string' && list.problem ? list.problem : '';
    const reason = typeof list?.reason === 'string' && list.reason ? list.reason : '';
    throw new Error(problem || reason || '无法获取可用版本');
  }
  const currentVersion = typeof target.version === 'string' ? target.version : '';
  const to = latestCompatibleVersion(list.versions);
  if (!to) {
    const blocked = newestIncompatibleVersion(list.versions, currentVersion);
    throw new Error(
      blocked
        ? `最新版本 v${blocked.version} 与当前 DSH 不兼容${blocked.reason ? `：${blocked.reason}` : ''}`
        : '没有兼容的更新版本',
    );
  }
  if (compareVersionStrings(to, currentVersion) <= 0) {
    const blocked = newestIncompatibleVersion(list.versions, currentVersion);
    if (blocked) {
      throw new Error(`最新版本 v${blocked.version} 与当前 DSH 不兼容${blocked.reason ? `：${blocked.reason}` : ''}`);
    }
    throw new Error(`当前已是最新的兼容版本 v${currentVersion}`);
  }
  return {
    // 用宿主认的包名，后续 updateBundle 与回读校验都按这个名字走。
    name: bundleName,
    from: currentVersion,
    to,
    hmr: typeof ctx.get === 'function' && Boolean(ctx.get('hmr')),
    versions: (list.versions || [])
      .filter((entry) => Boolean(entry) && typeof entry.version === 'string' && Boolean(entry.version) && entry.incompatible !== true)
      .map((entry) => entry.version)
      .slice(0, 8),
  };
}

/**
 * 客户端手里已经有目标版本时的轻量计划：只做本地校验（包存在、非官方、来源是 registry、
 * 目标版本高于当前），跳过 `listVersions` 这一次 registry 往返——确认弹窗已经算过一次，
 * 再查一遍只是让更新白等一个网络来回。任何一项不过就返回 null，由调用方回退到完整校验。
 * 目标版本是否存在、是否与当前 DSH 兼容，仍由宿主 `updateBundle` 自己把关。
 */
async function planWithKnownTarget(
  ctx: DshHostCtx,
  payload: unknown,
  to: string,
): Promise<UpdatePlan | null> {
  const body = asRecord(payload);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || !/^\d+(\.\d+)*([-+].*)?$/.test(to)) return null;
  const pm = pluginManagerService(ctx);
  const bundles = await pm.listBundles();
  const target = findBundle(bundles, name);
  if (!target) return null;
  if (target.official === true) throw new Error('官方插件不能在这里更新');
  if (target.update !== 'registry') throw new Error('该插件不是从 npm 安装，无法在这里更新');
  const bundleName = typeof target.name === 'string' && target.name ? target.name : name;
  const currentVersion = typeof target.version === 'string' ? target.version : '';
  if (compareVersionStrings(to, currentVersion) <= 0) return null;
  return {
    name: bundleName,
    from: currentVersion,
    to,
    hmr: typeof ctx.get === 'function' && Boolean(ctx.get('hmr')),
    versions: [],
  };
}

/** 更新进度表：`requestId → 当前步骤`，供前端轮询；完成后延迟 5 秒自动清理。 */
export const pendingUpdateProgress = new Map<string, UpdateProgressEntry>();

/** 查某个 requestId 的更新进度；id 非法、空串或已被清理时返回 null。 */
export function updateProgressOf(requestId: unknown): UpdateProgress | null {
  if (typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 80) return null;
  const entry = pendingUpdateProgress.get(requestId);
  if (!entry) return null;
  return { requestId, step: entry.step, startedAt: entry.startedAt, updatedAt: entry.updatedAt };
}

/**
 * 执行更新：先拿更新计划（客户端已带目标版本时只做本地校验），再调 `updateBundle`，
 * 完成后回读已装版本核对。版本与预期不符即视为失败，带上已装版本与底层结果便于排查；
 * 成功时同时失效三处缓存。
 */
export async function updatePlugin(ctx: DshHostCtx, payload: unknown): Promise<UpdateResultOk | UpdateResultFail> {
  const startedAt = Date.now();
  const body = asRecord(payload);
  const wantedTo = typeof body.to === 'string' ? body.to.trim() : '';
  // 确认弹窗里已经算过一次完整计划；带着目标版本进来时省掉那次 registry 往返。
  const plan =
    (wantedTo ? await planWithKnownTarget(ctx, payload, wantedTo) : null) ??
    (await planPluginUpdate(ctx, payload));
  const planMs = Date.now() - startedAt;
  const pm = pluginManagerService(ctx);
  const requestId =
    typeof body.requestId === 'string' && body.requestId.length > 0 && body.requestId.length <= 80
      ? body.requestId
      : '';
  // 进度只写内存表，客户端每 500ms 轮一次。三个阶段对应界面上的
  // 「检查版本 → 正在更新 → 更新完成」，开始时间沿用第一次写入的值，秒数不会归零。
  const markProgress = (step: string): void => {
    if (!requestId) return;
    const previous = pendingUpdateProgress.get(requestId);
    pendingUpdateProgress.set(requestId, {
      step,
      startedAt: previous ? previous.startedAt : Date.now(),
      updatedAt: Date.now(),
    });
  };
  markProgress('checking');
  let result: unknown = null;
  const installStartedAt = Date.now();
  // 计划算完即进入安装阶段；宿主没有更细的安装回调，这一步一直持续到 updateBundle 返回。
  markProgress('installing');
  try {
    result = await pm.updateBundle(plan.name, plan.to, requestId ? { requestId } : undefined);
  } catch (error) {
    markProgress('failed');
    debugLine(ctx, 'plugin-update-failed', {
      name: plan.name,
      from: plan.from,
      to: plan.to,
      phase: 'install',
      planMs,
      installMs: Date.now() - installStartedAt,
      totalMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      ...plan,
      error: {
        message: error instanceof Error ? error.message : String(error),
        code: asRecord(error).code ?? null,
      },
    };
  } finally {
    if (requestId) {
      const timer = setTimeout(() => pendingUpdateProgress.delete(requestId), 5000);
      if (typeof timer.unref === 'function') timer.unref();
    }
  }
  const installMs = Date.now() - installStartedAt;
  let installed = '';
  const verifyStartedAt = Date.now();
  try {
    const bundles = await pm.listBundles();
    const found = findBundle(bundles, plan.name);
    const version = found ? found.version : undefined;
    installed = typeof version === 'string' ? version : '';
  } catch {
    /* 尽力而为 */
  }
  const verifyMs = Date.now() - verifyStartedAt;
  inventoryCache.at = 0;
  scopeCache.at = 0;
  updateCheckCache.at = 0;
  if (installed !== plan.to) {
    debugLine(ctx, 'plugin-update-failed', {
      name: plan.name,
      from: plan.from,
      to: plan.to,
      installed,
      phase: 'verify',
      planMs,
      installMs,
      verifyMs,
      totalMs: Date.now() - startedAt,
      result,
    });
    markProgress('failed');
    return {
      ok: false,
      ...plan,
      installed: installed || null,
      result,
      error: {
        message: updateFailureMessage(plan, installed, result),
        code: asRecord(result).code ?? null,
      },
    };
  }
  debugLine(ctx, 'plugin-update', {
    name: plan.name,
    from: plan.from,
    to: plan.to,
    installed,
    planMs,
    installMs,
    verifyMs,
    totalMs: Date.now() - startedAt,
  });
  markProgress('done');
  return {
    ok: true,
    ...plan,
    installed: installed || null,
    result,
  };
}

/** 拼失败原因：把结果里各处的错误文案去重后串成一句，总长控制在 240 字内。 */
export function updateFailureMessage(plan: UpdatePlan, installed: string, result: unknown): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === 'string') {
      const text = value.trim();
      if (text && !seen.has(text) && parts.join('；').length < 240) {
        seen.add(text);
        parts.push(text);
      }
      return;
    }
    if (Array.isArray(value)) {
      (value as unknown[]).slice(0, 5).forEach(add);
      return;
    }
    if (value && typeof value === 'object') {
      const row = asRecord(value);
      if (Array.isArray(row.incompatible)) {
        const rows = (row.incompatible as unknown[])
          .slice(0, 4)
          .map((entry) => {
            if (!entry || typeof entry !== 'object') return typeof entry === 'string' ? entry : '';
            const item = asRecord(entry);
            const bits = [item.name, item.version ? `v${String(item.version)}` : '', item.reason || item.requires || item.range || item.current, item.problem]
              .filter((part) => typeof part === 'string' && part.trim());
            return bits.length ? bits.join(' ') : JSON.stringify(entry).slice(0, 120);
          })
          .filter(Boolean);
        const text = rows.length ? `与当前 DSH 不兼容：${rows.join('；')}` : '';
        if (text && !seen.has(text)) {
          seen.add(text);
          parts.push(text);
        }
      }
      for (const key of ['reason', 'problem', 'message', 'detail', 'details', 'errors', 'reasons', 'error', 'check', 'engines', 'diagnostics', 'issues', 'cause', 'refusal', 'warnings', 'result']) {
        if (Object.prototype.hasOwnProperty.call(row, key)) add(row[key]);
      }
    }
  };
  add(result);
  if (parts.length === 0 && result && typeof result === 'object') {
    try {
      const raw = JSON.stringify(result);
      if (raw && raw !== '{}') parts.push(`服务返回 ${raw.slice(0, 240)}`);
    } catch {
      /* ignore */
    }
  }
  const current = installed ? `当前 v${installed}` : '未检测到新版本';
  const detail = parts.length ? '：' + parts.join('；') : '';
  return `未能安装到 v${plan.to}（${current}）${detail}`;
}
