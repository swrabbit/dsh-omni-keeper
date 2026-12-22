/**
 * 自动整理预览对话框：候选列表、逐项勾选、范围摘要与执行。
 */
import { fmtBytes, fmtWhen, workspaceName } from '../core/format.js';
import { React } from '../core/react.js';
import { AlertIcon, CheckCircleIcon, CloseIcon } from '../ui/icons.js';
import { Switch } from '../ui/primitives.js';
import type { AutoCleanAction, AutoCleanSettings } from '../../types/state.js';
import type { AutoCleanCandidate, AutoCleanReason, AutoCleanScopeStats } from './auto-clean-policy.js';

/** 工作区下拉项（`bootstrap.workspaces` 的子集）。 */
export interface AutoCleanWorkspace {
  id: string;
  label: string;
}

/** 执行结果里的一条失败。 */
export interface AutoCleanFailure {
  title?: string;
  sessionId?: string;
  message?: string;
}

/** 自动整理执行结果（`autoCleanRun` 的返回）。 */
export interface AutoCleanResult {
  done: number;
  errors: AutoCleanFailure[];
}

/** 自动整理对话框入参：草稿设置、候选与勾选集合由外层持有，对话框只负责展示与回调。 */
export interface AutoCleanDialogProps {
  t: (key: string) => string;
  draft: AutoCleanSettings;
  workspaces: AutoCleanWorkspace[];
  scope?: AutoCleanScopeStats;
  candidates: AutoCleanCandidate[];
  selected: Set<string>;
  blankCount: number;
  busy: boolean;
  result: AutoCleanResult | null;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onPatch: (patch: Partial<AutoCleanSettings>) => void;
  onRun: () => void;
  onClose: () => void;
  onCleanBlank: () => void;
}

/** 自动整理对话框：展示扫描范围与候选列表，可逐条或全选、改阈值与动作，另给空会话一键清理与执行结果。 */
export function AutoCleanDialog(props: AutoCleanDialogProps) {
  const {
    t,
    draft,
    workspaces,
    candidates,
    selected,
    blankCount,
    busy,
    result,
    onToggle,
    onToggleAll,
    onPatch,
    onRun,
    onClose,
    onCleanBlank,
  } = props;
  const cancelRef = React.useRef(null);
  React.useEffect(() => {
    if (cancelRef.current && typeof cancelRef.current.focus === 'function') cancelRef.current.focus();
  }, []);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose, busy]);

  const selectedCount = candidates.filter((item: AutoCleanCandidate) => selected.has(item.id)).length;
  const selectedSize = candidates.reduce(
    (sum: number, item: AutoCleanCandidate) => (selected.has(item.id) ? sum + (Number(item.sizeBytes) || 0) : sum),
    0,
  );
  const allSelected = candidates.length > 0 && candidates.every((item: AutoCleanCandidate) => selected.has(item.id));
  const [excludeOpen, setExcludeOpen] = React.useState(true);
  const excludedCount = draft.excludedWorkspaces.length;
  const excludedNames = workspaces
    .filter((workspace: AutoCleanWorkspace) => draft.excludedWorkspaces.includes(workspace.id))
    .map((workspace: AutoCleanWorkspace) => workspace.label);
  const setAllExcluded = (value: boolean) => {
    onPatch({ excludedWorkspaces: value ? workspaces.map((workspace: AutoCleanWorkspace) => workspace.id) : [] });
  };

  const [summaryTip, setSummaryTip] = React.useState(null);
  const summaryTipTimerRef = React.useRef(0);
  const summaryRef = React.useRef(null);
  const clearSummaryTip = () => {
    if (summaryTipTimerRef.current) {
      clearTimeout(summaryTipTimerRef.current);
      summaryTipTimerRef.current = 0;
    }
    setSummaryTip(null);
  };
  const showSummaryTipSoon = () => {
    if (summaryTipTimerRef.current) clearTimeout(summaryTipTimerRef.current);
    summaryTipTimerRef.current = setTimeout(() => {
      const el = summaryRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(360, window.innerWidth - 24);
      const center = rect.left + rect.width / 2;
      const centered = center - width / 2;
      const left = Math.max(12, Math.min(centered, window.innerWidth - width - 12));
      const tailLeft = Math.max(14, Math.min(center - left, width - 14));
      const below = rect.top < 220;
      setSummaryTip({ left, top: below ? rect.bottom + 8 : rect.top - 8, below, width, tailLeft });
    }, 260);
  };
  React.useEffect(() => {
    if (!draft.enabled) clearSummaryTip();
  }, [draft.enabled]);
  React.useEffect(() => {
    if (!summaryTip) return undefined;
    const hide = () => clearSummaryTip();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [summaryTip]);
  React.useEffect(() => () => {
    if (summaryTipTimerRef.current) clearTimeout(summaryTipTimerRef.current);
  }, []);

  const rowLabel = (title: unknown, hint: unknown, strong?: unknown) =>
    React.createElement(
      'span',
      { className: 'ss-acrowlabel' + (strong ? ' ss-acrowlabel-strong' : '') },
      title,
      hint ? React.createElement('small', null, hint) : null,
    );
  const numInput = (value: number, onChange: (next: number) => void, max?: number, step?: number) => {
    const safeMax = typeof max === 'number' && Number.isFinite(max) ? max : 3650;
    const safeStep = typeof step === 'number' && Number.isFinite(step) ? step : 1;
    const bump = (delta: number) => {
      const next = (Number(value) || 0) + delta;
      onChange(Math.max(0, Math.min(safeMax, next)));
    };
    return React.createElement(
      'span',
      { className: 'ss-acnumwrap' },
      React.createElement('input', {
        className: 'ss-acnuminput',
        type: 'number',
        min: 0,
        max: safeMax,
        step: safeStep,
        value: Number.isFinite(value) ? value : 0,
        disabled: !draft.enabled,
        onChange: (event: { target: { value: string } }) => onChange(event.target.value === '' ? 0 : Number(event.target.value)),
      }),
      React.createElement(
        'span',
        { className: 'ss-acarrows' },
        React.createElement('button', {
          type: 'button',
          tabIndex: -1,
          className: 'ss-acarrow ss-acarrowup',
          'aria-label': t('autoCleanIncrease'),
          disabled: !draft.enabled,
          onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
          onClick: () => bump(safeStep),
        }),
        React.createElement('button', {
          type: 'button',
          tabIndex: -1,
          className: 'ss-acarrow ss-acarrowdown',
          'aria-label': t('autoCleanDecrease'),
          disabled: !draft.enabled,
          onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
          onClick: () => bump(-safeStep),
        }),
      ),
    );
  };
  const reasonNode = (reason: AutoCleanReason) => {
    let text = t('autoCleanReasonBlank');
    // 两条原因都标「超过的阈值」而不是会话自身的实际值：实际体积/天数在左侧 meta 行已经显示，
    // 这里再写一遍既重复又容易读成「比其他大 29.4 MB」。
    if (reason.kind === 'idle') text = t('autoCleanReasonIdle').replace('{n}', String(draft.idleDays));
    if (reason.kind === 'size') text = t('autoCleanReasonSize').replace('{size}', `${draft.sizeMb} ${t('autoCleanSizeUnit')}`);
    return React.createElement('span', { className: 'ss-acreason', key: reason.kind }, text);
  };
  const actionRadio = (id: AutoCleanAction, label: unknown) =>
    React.createElement(
      'label',
      { className: 'ss-radio', key: id },
      React.createElement('input', {
        type: 'radio',
        name: 'auto-clean-action',
        checked: draft.action === id,
        disabled: !draft.enabled,
        onChange: () => onPatch({ action: id }),
      }),
      label,
    );

  const workspaceChecks = workspaces.map((workspace: AutoCleanWorkspace) =>
    React.createElement(
      'label',
      { className: 'ss-acheck', key: workspace.id },
      React.createElement('input', {
        type: 'checkbox',
        checked: draft.excludedWorkspaces.includes(workspace.id),
        disabled: !draft.enabled,
        onChange: (event: { target: { checked: boolean } }) => {
          const set = new Set(draft.excludedWorkspaces);
          if (event.target.checked) set.add(workspace.id);
          else set.delete(workspace.id);
          onPatch({ excludedWorkspaces: [...set] });
        },
      }),
      workspace.label,
    ),
  );

  const ruleCell = (title: unknown, hint: unknown, control: unknown) =>
    React.createElement(
      'div',
      { className: 'ss-ac-rule' },
      React.createElement(
        'div',
        { className: 'ss-ac-rule-row' },
        React.createElement(
          'div',
          { className: 'ss-ac-ruletext' },
          React.createElement('div', { className: 'ss-ac-rulelbl' }, title),
          hint ? React.createElement('div', { className: 'ss-ac-rulehint' }, hint) : null,
        ),
        React.createElement('div', { className: 'ss-ac-rulectl' }, control),
      ),
    );

  const rules = React.createElement(
    'section',
    { className: 'ss-autocleancard ss-autocleancardrules' + (draft.enabled ? '' : ' is-off') },
    React.createElement(
      'div',
      { className: 'ss-ac-master' },
      React.createElement('span', { className: 'ss-ac-masterlabel' }, t('autoCleanMaster')),
      React.createElement(Switch, {
        checked: draft.enabled,
        label: t('autoCleanMaster'),
        onChange: (value: boolean) => onPatch({ enabled: value }),
      }),
    ),
    React.createElement(
      'div',
      { className: 'ss-ac-masterhint', 'aria-live': 'polite' },
      draft.enabled ? t('autoCleanHintOn') : t('autoCleanHintOff'),
    ),
    React.createElement('div', { className: 'ss-ac-divider', 'aria-hidden': true }),
    React.createElement(
      'div',
      { className: 'ss-ac-rulegrid', 'aria-disabled': draft.enabled ? undefined : true },
      ruleCell(
        t('autoCleanIdleLabel'),
        t('autoCleanIdleHint'),
        React.createElement(
          'span',
          { className: 'ss-acnum' },
          numInput(draft.idleDays, (value: number) => onPatch({ idleDays: value }), 3650, 1),
          React.createElement('span', { className: 'ss-acnumunit' }, t('autoCleanDaysUnit')),
        ),
      ),
      ruleCell(
        t('autoCleanBlankLabel'),
        t('autoCleanBlankHint'),
        React.createElement(Switch, {
          checked: draft.includeBlank,
          label: t('autoCleanBlankLabel'),
          disabled: !draft.enabled,
          onChange: (value: boolean) => onPatch({ includeBlank: value }),
        }),
      ),
      ruleCell(
        t('autoCleanSizeLabel'),
        t('autoCleanSizeHint'),
        React.createElement(
          'span',
          { className: 'ss-acnum' },
          numInput(draft.sizeMb, (value: number) => onPatch({ sizeMb: value }), 102400, 10),
          React.createElement('span', { className: 'ss-acnumunit' }, t('autoCleanSizeUnit')),
        ),
      ),
      ruleCell(
        t('autoCleanActionLabel'),
        null,
        React.createElement(
          'div',
          { className: 'ss-radios ss-radios-inline', role: 'radiogroup', 'aria-label': t('autoCleanActionLabel') },
          actionRadio('archive', t('autoCleanArchive')),
          actionRadio('trash', t('autoCleanTrash')),
        ),
      ),
      React.createElement(
        'div',
        { className: 'ss-ac-rule ss-ac-rulespan' },
        React.createElement(
          'div',
          { className: 'ss-ac-rule-row' },
          React.createElement(
            'div',
            { className: 'ss-ac-exclheadtext' },
            React.createElement('div', { className: 'ss-ac-rulelbl' }, t('autoCleanExcludeLabel')),
            React.createElement(
              'div',
              { className: 'ss-ac-rulehint' },
              t('autoCleanExcludeCount')
                .replace('{n}', String(excludedCount))
                .replace('{total}', String(workspaces.length)),
            ),
          ),
          React.createElement(
            'div',
            { className: 'ss-ac-rule-actions' },
            excludeOpen
              ? React.createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'ss-ac-linkbtn',
                    disabled: !draft.enabled,
                    onClick: () => setAllExcluded(excludedCount < workspaces.length),
                  },
                  excludedCount >= workspaces.length && workspaces.length > 0
                    ? t('autoCleanClear')
                    : t('autoCleanSelectAll'),
                )
              : null,
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'ss-btn tiny quiet',
                disabled: !draft.enabled,
                onClick: () => setExcludeOpen((value: boolean) => !value),
              },
              excludeOpen ? t('autoCleanCollapse') : t('autoCleanExpand'),
            ),
          ),
        ),
        workspaces.length > 0
          ? React.createElement(
              'div',
              { className: 'ss-ac-exclwrap' + (excludeOpen ? ' is-open' : '') },
              React.createElement(
                'div',
                { className: 'ss-ac-exclinner' },
                React.createElement(
                  'div',
                  { className: 'ss-ac-excllist' },
                  React.createElement('div', { className: 'ss-acchecks' }, workspaceChecks),
                ),
              ),
            )
          : null,
      ),
    ),
  );

  const conditionParts = [];
  if (draft.idleDays > 0) conditionParts.push(t('autoCleanCondIdle').replace('{n}', String(draft.idleDays)));
  if (draft.sizeMb > 0) conditionParts.push(t('autoCleanCondSize').replace('{n}', String(draft.sizeMb)));
  if (draft.includeBlank) conditionParts.push(t('autoCleanCondBlank'));
  const conditionsText =
    conditionParts.length > 0 ? conditionParts.join(t('autoCleanListSeparator')) : t('autoCleanCondNone');
  const actionText = t(draft.action === 'archive' ? 'autoCleanArchive' : 'autoCleanTrash');
  const excludeAllText =
    excludedCount > 0 ? excludedNames.join(t('autoCleanListSeparator')) : t('autoCleanExcludeNone');
  const excludeText =
    excludedCount > 3
      ? `${excludedNames.slice(0, 3).join(t('autoCleanListSeparator'))} ${t('autoCleanExcludeMore')
          .replace('{n}', String(excludedCount))
          .replace('{rest}', String(excludedCount - 3))}`
      : excludeAllText;
  const ruleSummaryText = t('autoCleanRuleSummary')
    .replace('{conditions}', conditionsText)
    .replace('{action}', actionText)
    .replace('{exclude}', excludeAllText);
  const summarySegments = t('autoCleanRuleSummary').split(/\{(?:conditions|action|exclude)\}/);
  const summaryLabel = (text: unknown) =>
    text ? React.createElement('span', { className: 'ss-ac-rslabel' }, text) : null;
  const summaryValue = (text: unknown) =>
    React.createElement('span', { className: 'ss-ac-rsval' }, text);
  const ruleSummary = React.createElement(
    'div',
    {
      className: 'ss-ac-rule-summary' + (draft.enabled ? '' : ' is-off'),
      ref: summaryRef,
      tabIndex: draft.enabled ? 0 : -1,
      'aria-label': ruleSummaryText,
      onMouseEnter: draft.enabled ? showSummaryTipSoon : undefined,
      onMouseLeave: draft.enabled ? clearSummaryTip : undefined,
      onFocus: draft.enabled ? showSummaryTipSoon : undefined,
      onBlur: draft.enabled ? clearSummaryTip : undefined,
    },
    summaryLabel(summarySegments[0]),
    summaryValue(conditionsText),
    summaryLabel(summarySegments[1]),
    summaryValue(actionText),
    summaryLabel(summarySegments[2]),
    summaryValue(excludeText),
    summaryLabel(summarySegments[3]),
  );
  const summaryTipRows = [
    { label: t('autoCleanTipConditions'), value: conditionsText },
    { label: t('autoCleanTipAction'), value: actionText },
    { label: t('autoCleanTipExclude'), value: excludeAllText },
  ];
  const summaryTipNode = summaryTip
    ? React.createElement(
        'div',
        {
          className: 'ss-ac-summarytip' + (summaryTip.below ? ' below' : ''),
          role: 'tooltip',
          style: {
            left: summaryTip.left,
            top: summaryTip.top,
            width: summaryTip.width,
            transform: summaryTip.below ? 'none' : 'translateY(-100%)',
          },
        },
        summaryTipRows.map((row) =>
          React.createElement(
            'div',
            { className: 'ss-ac-tiprow', key: row.label },
            React.createElement('span', { className: 'ss-ac-tiplane' }, row.label),
            React.createElement('span', { className: 'ss-ac-tipvalue' }, row.value),
          ),
        ),
        React.createElement('span', {
          className: 'ss-ac-summarytip-tail',
          style: { left: summaryTip.tailLeft },
        }),
      )
    : null;

  const candidatesSize = candidates.reduce((sum: number, item: AutoCleanCandidate) => sum + (Number(item.sizeBytes) || 0), 0);
  const scope = props.scope || { scanned: 0, running: 0, archived: 0, pinned: 0, current: 0, workspace: 0 };
  const excludedParts = [];
  if (scope.running > 0) excludedParts.push(t('autoCleanExcludeRunning').replace('{n}', String(scope.running)));
  if (scope.archived > 0) excludedParts.push(t('autoCleanExcludeArchived').replace('{n}', String(scope.archived)));
  if (scope.pinned > 0) excludedParts.push(t('autoCleanExcludePinned').replace('{n}', String(scope.pinned)));
  if (scope.current > 0) excludedParts.push(t('autoCleanExcludeCurrent').replace('{n}', String(scope.current)));
  const scannedText = t('autoCleanScanned').replace('{n}', String(Number(scope.scanned) || 0));
  const idleText = draft.idleDays > 0 ? `${draft.idleDays} ${t('autoCleanDaysUnit')}` : '—';
  const sizeText = draft.sizeMb > 0 ? `${draft.sizeMb} ${t('autoCleanSizeUnit')}` : '—';
  const blankText = draft.includeBlank ? t('autoCleanBlankIncluded') : t('autoCleanBlankExcluded');
  const emptyHint = t('autoCleanEmptyHint')
    .replace('{days}', idleText)
    .replace('{size}', sizeText)
    .replace('{blank}', blankText);

  const emptyNode = React.createElement(
    'div',
    { className: 'ss-ac-empty' },
    React.createElement(
      'span',
      { className: 'ss-ac-emptyicon' },
      React.createElement(
        'svg',
        {
          width: 22,
          height: 22,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        React.createElement('path', { d: 'M4 13.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.5' }),
        React.createElement('path', { d: 'M4 13.5 6.5 5A2 2 0 0 1 8.4 3.5h7.2A2 2 0 0 1 17.5 5L20 13.5' }),
        React.createElement('path', { d: 'M4 13.5h4l1.5 2.5h5L16 13.5h4' }),
      ),
    ),
    React.createElement('span', { className: 'ss-ac-emptytitle' }, t('autoCleanEmptyTitle')),
    React.createElement('span', { className: 'ss-ac-emptyhint' }, emptyHint),
    React.createElement(
      'div',
      { className: 'ss-ac-emptyaction' },
      blankCount > 0 && draft.enabled
        ? React.createElement(
            'button',
            { type: 'button', className: 'ss-btn tiny quiet ss-ac-emptylink', onClick: onCleanBlank },
            `${t('autoCleanOnlyBlank')}（${blankCount}）`,
          )
        : null,
    ),
  );

  const listItems = candidates.map((item: AutoCleanCandidate) =>
    React.createElement(
      draft.enabled ? 'label' : 'div',
      { className: 'ss-acitem', key: item.id },
      draft.enabled
        ? React.createElement('input', {
            type: 'checkbox',
            checked: selected.has(item.id),
            onChange: () => onToggle(item.id),
          })
        : null,
      React.createElement(
        'span',
        { className: 'ss-acitemmain' },
        React.createElement('span', { className: 'ss-acitemtitle' }, item.title || item.id),
        React.createElement(
          'span',
          { className: 'ss-acitemmeta' },
          React.createElement('span', null, workspaceName(t, item.workspaceLabel, item.workspaceTitle)),
          React.createElement('span', null, fmtBytes(Number(item.sizeBytes) || 0)),
          React.createElement('span', null, fmtWhen(item.updatedAt)),
        ),
      ),
      React.createElement('span', { className: 'ss-acreasons' }, item.reasons.map(reasonNode)),
    ),
  );

  const preview = React.createElement(
    'section',
    { className: 'ss-autocleancard ss-autocleancardpreview' + (draft.enabled ? '' : ' is-off') },
    React.createElement(
      'div',
      { className: 'ss-ac-cardhead' },
      React.createElement('span', { className: 'ss-ac-cardtitle' }, t('autoCleanPreview')),
      React.createElement(
        'span',
        { className: 'ss-ac-summary' },
        `${scannedText} · ${t('autoCleanHit').replace('{n}', String(candidates.length))} · ${fmtBytes(candidatesSize)}`,
      ),
    ),
    excludedParts.length > 0
      ? React.createElement(
          'div',
          { className: 'ss-ac-excluded' },
          t('autoCleanExcludeLine').replace('{items}', excludedParts.join(' / ')),
        )
      : null,
    candidates.length > 0 && draft.enabled
      ? React.createElement(
          'div',
          { className: 'ss-ac-toolbar' },
          React.createElement(
            'button',
            { type: 'button', className: 'ss-btn quiet', onClick: onToggleAll },
            allSelected ? t('autoCleanClear') : t('autoCleanSelectAll'),
          ),
          blankCount > 0
            ? React.createElement(
                'button',
                { type: 'button', className: 'ss-btn quiet', onClick: onCleanBlank },
                `${t('autoCleanOnlyBlank')}（${blankCount}）`,
              )
            : null,
        )
      : null,
    candidates.length > 0
      ? React.createElement(
          React.Fragment,
          null,
          React.createElement('div', { className: 'ss-aclist' }, listItems),
        )
      : emptyNode,
    !draft.enabled && candidates.length > 0
      ? React.createElement('div', { className: 'ss-ac-offhint' }, t('autoCleanOffHint'))
      : null,
  );

  const resultHasErrors = !!(result && result.errors.length > 0);
  const resultNode = result
    ? React.createElement(
        'div',
        { className: 'ss-acresult' },
        React.createElement(
          'div',
          { className: 'ss-acresulthead' },
          React.createElement(
            'span',
            { className: 'ss-acresulticon', 'data-tone': resultHasErrors ? 'error' : 'success' },
            resultHasErrors
              ? React.createElement(AlertIcon, { size: 18 })
              : React.createElement(CheckCircleIcon, { size: 18 }),
          ),
          React.createElement(
            'div',
            null,
            React.createElement('div', { className: 'ss-acresulttitle' }, t('autoCleanResultTitle')),
            React.createElement(
              'div',
              { className: 'ss-acresultline' },
              t('autoCleanResultDone').replace('{n}', String(result.done)),
            ),
          ),
        ),
        resultHasErrors
          ? React.createElement(
              'div',
              { className: 'ss-acresulterrors' },
              React.createElement(
                'div',
                { className: 'ss-acresulterrline' },
                t('autoCleanResultFailed').replace('{n}', String(result.errors.length)),
              ),
              React.createElement(
                'ul',
                null,
                result.errors.slice(0, 8).map((error: AutoCleanFailure, index: number) =>
                  React.createElement(
                    'li',
                    { key: index },
                    `${error.title || error.sessionId || ''}${error.message ? '：' + error.message : ''}`,
                  ),
                ),
              ),
              result.errors.length > 8
                ? React.createElement(
                    'div',
                    { className: 'ss-acresultmore' },
                    t('autoCleanResultMore').replace('{n}', String(result.errors.length - 8)),
                  )
                : null,
            )
          : null,
      )
    : null;

  const foot = result
    ? React.createElement(
        'div',
        { className: 'ss-modalfoot' },
        React.createElement(
          'button',
          { type: 'button', className: 'ss-btn primary', onClick: onClose },
          t('autoCleanResultClose'),
        ),
      )
    : React.createElement(
        'div',
        { className: 'ss-modalfoot' },
        React.createElement(
          'div',
          { className: 'ss-ac-footleft' },
          draft.enabled
            ? React.createElement(
                'span',
                { className: 'ss-acfootinfo' },
                selectedCount > 0
                  ? t('autoCleanSelected')
                      .replace('{n}', String(selectedCount))
                      .replace('{size}', fmtBytes(selectedSize))
                  : '',
              )
            : React.createElement('span', { className: 'ss-acfootinfo' }, t('autoCleanOffInfo')),
        ),
        draft.enabled
          ? React.createElement(
              React.Fragment,
              null,
              React.createElement(
                'button',
                { type: 'button', className: 'ss-btn', onClick: onClose, ref: cancelRef, disabled: busy },
                t('cancel'),
              ),
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-btn primary',
                  disabled: busy || selectedCount === 0,
                  onClick: onRun,
                },
                busy ? t('autoCleanRunning') : t('autoCleanRun'),
              ),
            )
          : React.createElement(
              'button',
              { type: 'button', className: 'ss-btn', onClick: onClose, ref: cancelRef, disabled: busy },
              t('close'),
            ),
      );

  return React.createElement(
    'div',
    {
      className: 'ss-overlay ss-overlay-inpanel',
      role: 'presentation',
      onMouseDown: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget && !busy) onClose();
      },
    },
    React.createElement(
      'div',
      {
        className: 'ss-modal ss-autocleanmodal' + (result ? ' is-result' : ''),
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('autoCleanTitle'),
      },
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'ss-modalclose',
          onClick: onClose,
          disabled: busy,
          'aria-label': t('close'),
        },
        React.createElement(CloseIcon),
      ),
      React.createElement('h3', null, t('autoCleanTitle')),
      summaryTipNode,
      React.createElement(
        'div',
        { className: 'ss-autocleanbody' },
        resultNode || React.createElement(React.Fragment, null, rules, ruleSummary, preview),
      ),
      foot,
    ),
  );
}
