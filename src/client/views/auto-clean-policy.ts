/**
 * 自动整理策略：动作枚举、设置归一化、候选筛选与范围摘要。
 */
import { asRecord } from '../core/format.js';
import type { AutoCleanAction, AutoCleanSettings } from '../../types/state.js';

/** 可选的整理动作：归档或移入回收站。 */
export const AUTO_CLEAN_ACTIONS: AutoCleanAction[] = ['archive', 'trash'];

/** 候选命中原因：闲置天数、体积、空会话。 */
export type AutoCleanReason =
  | { kind: 'idle'; days: number }
  | { kind: 'size'; sizeBytes: number }
  | { kind: 'blank' };

/** 一条待整理候选。 */
export interface AutoCleanCandidate {
  id: string;
  title: string;
  sizeBytes: number;
  updatedAt: number;
  workspaceId: string;
  workspaceLabel: string;
  /** 旧数据兼容：早期候选行带的是 `workspaceTitle`。 */
  workspaceTitle?: string;
  reasons: AutoCleanReason[];
}

/** 扫描范围统计：按「运行中 → 已归档 → 置顶 → 当前 → 工作区排除」优先级归一类。 */
export interface AutoCleanScopeStats {
  scanned: number;
  running: number;
  archived: number;
  pinned: number;
  current: number;
  workspace: number;
}

/** 会话行里本策略用到的字段（数据来自 bridge 的 bootstrap）。 */
export interface AutoCleanSessionLike {
  id?: string;
  title?: string;
  sizeBytes?: number;
  updatedAt?: number;
  workspaceId?: string;
  workspaceTitle?: string;
  running?: boolean;
  archived?: boolean;
  pinned?: boolean;
  blank?: boolean;
}

/** 归一化设置：数字夹进各自区间，动作非 trash 一律按归档，排除项去空去重。 */
export function normalizeAutoCleanSettings(value: unknown): AutoCleanSettings {
  const raw = asRecord(value);
  const clampInt = (input: unknown, min: number, max: number, fallback: number): number => {
    const number = Number(input);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.round(number)));
  };
  const excluded: unknown[] = Array.isArray(raw.excludedWorkspaces) ? raw.excludedWorkspaces : [];
  return {
    enabled: raw.enabled === true,
    idleDays: clampInt(raw.idleDays, 0, 3650, 30),
    sizeMb: clampInt(raw.sizeMb, 0, 102400, 50),
    includeBlank: raw.includeBlank === true,
    // 只有 'trash' 会切到直接删，其它任何值（含历史脏值）都按归档处理。
    action: raw.action === 'trash' ? 'trash' : 'archive',
    excludedWorkspaces: [
      ...new Set(
        excluded.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 200),
      ),
    ],
  };
}

/** 挑出命中闲置、体积或空会话的候选：先排除运行中、已归档、置顶、当前会话与排除工作区，结果按体积降序。 */
export function buildAutoCleanCandidates(
  sessions: unknown,
  activeSessionId: unknown,
  draft?: Partial<AutoCleanSettings> | null,
  now = Date.now(),
): AutoCleanCandidate[] {
  const mode: AutoCleanAction = draft && draft.action === 'trash' ? 'trash' : 'archive';
  const excluded = draft && Array.isArray(draft.excludedWorkspaces) ? draft.excludedWorkspaces : [];
  const idleDays = draft ? Number(draft.idleDays) || 0 : 0;
  const sizeMb = draft ? Number(draft.sizeMb) || 0 : 0;
  const includeBlank = !!(draft && draft.includeBlank);
  const out: AutoCleanCandidate[] = [];
  const list = (Array.isArray(sessions) ? sessions : []) as AutoCleanSessionLike[];
  for (const session of list) {
    if (!session || !session.id) continue;
    if (session.running || session.archived) continue;
    if (session.pinned) continue;
    if (activeSessionId && session.id === activeSessionId) continue;
    if (session.workspaceId && excluded.includes(session.workspaceId)) continue;
    const reasons: AutoCleanReason[] = [];
    const updatedAt = Number(session.updatedAt) || 0;
    if (
      mode === 'archive' &&
      !session.blank &&
      idleDays > 0 &&
      updatedAt > 0 &&
      now - updatedAt >= idleDays * 86400000
    ) {
      reasons.push({ kind: 'idle', days: idleDays });
    }
    const sizeBytes = Number(session.sizeBytes) || 0;
    if (sizeMb > 0 && sizeBytes >= sizeMb * 1024 * 1024) {
      reasons.push({ kind: 'size', sizeBytes });
    }
    if (includeBlank && session.blank) reasons.push({ kind: 'blank' });
    if (reasons.length === 0) continue;
    out.push({
      id: session.id,
      title: session.title || '',
      sizeBytes,
      updatedAt,
      workspaceId: session.workspaceId || '',
      workspaceLabel: session.workspaceTitle || session.workspaceId || '',
      reasons,
    });
  }
  out.sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
  return out;
}

/** 统计扫描范围，按「运行中 → 已归档 → 置顶 → 当前 → 工作区排除」取第一条命中的口径计数。 */
export function summarizeAutoCleanScope(
  sessions: unknown,
  activeSessionId: unknown,
  draft?: Partial<AutoCleanSettings> | null,
): AutoCleanScopeStats {
  const excluded = new Set<unknown>(
    draft && Array.isArray(draft.excludedWorkspaces) ? draft.excludedWorkspaces : [],
  );
  const stats: AutoCleanScopeStats = { scanned: 0, running: 0, archived: 0, pinned: 0, current: 0, workspace: 0 };
  const list = (Array.isArray(sessions) ? sessions : []) as AutoCleanSessionLike[];
  for (const session of list) {
    if (!session || !session.id) continue;
    stats.scanned += 1;
    if (session.running) stats.running += 1;
    else if (session.archived) stats.archived += 1;
    else if (session.pinned) stats.pinned += 1;
    else if (activeSessionId && session.id === activeSessionId) stats.current += 1;
    else if (session.workspaceId && excluded.has(session.workspaceId)) stats.workspace += 1;
  }
  return stats;
}
