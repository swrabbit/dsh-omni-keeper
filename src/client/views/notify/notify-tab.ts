/**
 * 通知标签页（原先在 client.js 的 MainPanel 里，是一个内嵌渲染函数）。
 *
 * 只搬结构与交互，状态和动作仍由主面板持有，通过 props 传入。
 */
import { asRecord, fmtWhen, workspaceName } from '../../core/format.js';
import { React } from '../../core/react.js';
import { writeUiPrefs } from '../../state/prefs.js';
import type { Bootstrap, BootstrapWorkspace } from '../../../types/api-types.js';
import type { KeepAwakeSettings, NotifySettings, SoundKind } from '../../../types/state.js';
import { BannerIcon, BellIcon, BellOffIcon, ChevronDownIcon, ExternalLinkIcon, FolderOffIcon, MoonIcon, NoteIcon, PlayIcon, ResetIcon, SpeakerIcon, UploadIcon, iconLabel } from '../../ui/icons.js';
import { Collapse, Switch } from '../../ui/primitives.js';
import { Tip } from '../../ui/tip.js';
import { clearNotifyLog, markNotifyLogRead, notifySettingsAreDefault, notifyUnreadCount, readNotifyLog, sweepNotifyLog, type NotifyLogRow } from '../../views/notify/notify-policy.js';

/** 提交通知中心一条记录。 */
type NotifyRow = NotifyLogRow;

/** input/change 事件里用到的那点字段（React 事件由核心层透传，这里只取下需要的）。 */
interface NotifyValueEvent {
  target: { value: string };
}

interface NotifyCheckEvent {
  target: { checked: boolean };
}

interface NotifyFileEvent {
  target: { files: FileList | null };
}

/** 通知管理页入参：设置、历史、声音与授权状态都由外层持有，页内只做展示与回调。 */
export interface NotifyTabProps {
  boot: Bootstrap | null;
  clearNotifySound(group: SoundKind): void;
  grantNotifications(event?: unknown): void;
  handleNotifyScroll(event?: unknown): void;
  notifyActionsRef: unknown;
  notifyBusy: boolean;
  notifyCollapsed: boolean;
  notifyFileRef: unknown;
  notifyHelpAnchorRef: unknown;
  notifyHelpOpen: boolean;
  notifyHint: { key: string; text: string } | null;
  notifyLog: NotifyRow[];
  notifyLogRef: unknown;
  notifyPermission: string;
  notifySettings: NotifySettings;
  notifyShown: number;
  /** 防休眠的两个独立开关，存在设置里而不是通知配置里。 */
  keepAwake: KeepAwakeSettings;
  updateKeepAwake(patch: Partial<KeepAwakeSettings>): void;
  openSessionSafe(sessionId: unknown): void;
  pendingSoundGroupRef: { current: SoundKind };
  pickNotifySound(group: SoundKind): void;
  previewNotifySound(kind: string): void;
  recheckNotifications(): void;
  resetNotify(): void;
  sendTestNotification(event?: unknown): void;
  setConfirm(value: Record<string, unknown> | null): void;
  setNotifyCollapsed(next: boolean): void;
  setNotifyHelpOpen(value: boolean | ((open: boolean) => boolean)): void;
  setNotifyLog(list: NotifyRow[]): void;
  setNotifyVisible(count: number): void;
  t: (key: string) => string;
  updateNotify(patch: Record<string, unknown>): void;
  uploadNotifySound(group: SoundKind, file: File | undefined): void;
}

/** 工作区显示名：宿主快照里标题字段随版本变过，取到哪个用哪个；默认工作区按界面语言本地化。 */
function notifyWorkspaceLabel(t: (key: string) => string, workspace: BootstrapWorkspace): string {
  const row = asRecord(workspace);
  return workspaceName(t, row.title || row.name, row.id || '');
}

/** 通知管理页：上方是开关与授权、提示音与音量、免打扰、按工作区静音几张卡片，底部是带已读与清空操作的历史列表。 */
export function NotifyTab(props: NotifyTabProps) {
  const {
    boot,
    clearNotifySound,
    grantNotifications,
    handleNotifyScroll,
    keepAwake,
    notifyActionsRef,
    notifyBusy,
    notifyCollapsed,
    notifyFileRef,
    notifyHelpAnchorRef,
    notifyHelpOpen,
    notifyHint,
    notifyLog,
    notifyLogRef,
    notifyPermission,
    notifySettings,
    notifyShown,
    openSessionSafe,
    pendingSoundGroupRef,
    pickNotifySound,
    previewNotifySound,
    recheckNotifications,
    resetNotify,
    sendTestNotification,
    setConfirm,
    setNotifyCollapsed,
    setNotifyHelpOpen,
    setNotifyLog,
    setNotifyVisible,
    t,
    updateKeepAwake,
    updateNotify,
    uploadNotifySound,
  } = props;
  const permission = notifyPermission;
  const permissionLabel =
    permission === 'granted'
      ? t('notifyStatusGranted')
      : permission === 'denied'
        ? t('notifyStatusDenied')
        : permission === 'unsupported'
          ? t('notifyStatusUnsupported')
          : t('notifyStatusDefault');
  const permissionText =
    permission === 'granted'
      ? t('notifyStatusGrantedText')
      : permission === 'denied'
        ? t('notifyStatusDeniedText')
        : permission === 'unsupported'
          ? t('notifyStatusUnsupportedText')
          : t('notifyStatusDefaultText');
  const soundOn = notifySettings.sound !== 'none';
  // 「提醒事件」卡片已移除：任务状态事件一律提醒，
  // 现在只剩「有没有任一通道（横幅 / 声音）开着」。
  // 页脚重置作用于整页，至少有一项与默认值不同时才可点。
  // 防休眠存在独立的 keepAwake 里，也要计入「是否回到默认」，
  // 否则关掉开关后按钮一直是禁用的。两个开关默认都开。
  const notifyDefaults =
    notifySettingsAreDefault(notifySettings) && keepAwake.dialogue === true && keepAwake.always === true;
  const quiet = notifySettings.quiet || { enabled: false, start: '22:00', end: '08:00' };
  const row = (label: unknown, hint: unknown, control: unknown, style?: Record<string, unknown>) =>
    React.createElement(
      'div',
      { className: 'ss-field', style },
      React.createElement(
        'div',
        { className: 'ss-fieldlabel' },
        label,
        hint ? React.createElement('small', null, hint) : null,
      ),
      control,
    );
  const toggle = (key: string, label: unknown, hint: unknown, locked: unknown, checkedOverride: unknown) =>
    row(
      label,
      hint,
      React.createElement(Switch, {
        checked:
          typeof checkedOverride === 'boolean' ? checkedOverride : asRecord(notifySettings)[key] === true,
        label,
        disabled: notifyBusy || locked === true,
        title: hint,
        onChange: (value: boolean) => updateNotify({ [key]: value }),
      }),
    );
  // 与 `toggle` 相同，只是提示只作为可见文字、开关不带悬浮说明
  // （用于解释本身已经足够清楚的行）。
  const togglePlain = (key: string, label: unknown, hint: unknown, locked: unknown, checkedOverride: unknown) =>
    row(
      label,
      hint,
      React.createElement(Switch, {
        checked:
          typeof checkedOverride === 'boolean' ? checkedOverride : asRecord(notifySettings)[key] === true,
        label,
        disabled: notifyBusy || locked === true,
        onChange: (value: boolean) => updateNotify({ [key]: value }),
      }),
    );
  // 与 `toggle` 相同，但把说明作为可见文字显示而不是悬浮提示
  // （用于行内已有自己描述的情况）。总开关要传自己的 onChange，
  // 因为它聚合两个通道。
  const toggleText = (key: string, label: unknown, hint: unknown, onChange?: (value: boolean) => void) =>
    row(
      label,
      hint,
      React.createElement(Switch, {
        checked: asRecord(notifySettings)[key] === true,
        label,
        disabled: notifyBusy,
        onChange: onChange || ((value: boolean) => updateNotify({ [key]: value })),
      }),
    );
  // 通道开关竖排在「提醒方式」行右端：文字在各自开关左侧，
  // 两个开关右对齐成一组。
  const channelSwitch = (
    checked: boolean,
    label: unknown,
    hint: unknown,
    onChange: (value: boolean) => void,
    icon: unknown,
  ) =>
    React.createElement(
      'div',
      { className: 'ss-channel' },
      React.createElement('span', { className: 'ss-channellabel' }, icon || null, label),
      React.createElement(Switch, {
        checked,
        label,
        title: hint,
        disabled: notifyBusy,
        onChange,
      }),
    );
  // 总开关是两个通道的聚合：关掉它清空两者，打开它恢复上一次非空组合，
  // 最后一个通道关掉也会把它带关（normalize 负责维持这个不变式）。
  const setMaster = (on: boolean) => {
    if (!on) {
      updateNotify({ enabled: false, system: false, sound: 'none' });
      return;
    }
    const last = notifySettings.lastChannels;
    updateNotify({ enabled: true, system: last.banner, sound: last.sound ? 'system' : 'none' });
  };
  const setChannel = (field: 'banner' | 'sound', value: boolean) => {
    const banner = field === 'banner' ? value : notifySettings.system;
    const soundOn = field === 'sound' ? value : notifySettings.sound !== 'none';
    const anyOn = banner || soundOn;
    updateNotify({
      system: banner,
      sound: soundOn ? 'system' : 'none',
      enabled: anyOn,
      lastChannels: anyOn ? { banner, sound: soundOn } : notifySettings.lastChannels,
    });
  };
  // 音量输入框的上下箭头与滑块共用同一套 0–100 取整口径。
  const stepVolume = (delta: number) => {
    const current = Number(notifySettings.volume);
    const base = Number.isFinite(current) ? current : 100;
    updateNotify({ volume: Math.max(0, Math.min(100, Math.round(base + delta))) });
  };
  const bannerChannel = channelSwitch(
    notifySettings.system,
    t('notifyChannelBanner'),
    t('notifySystemHint'),
    (value: boolean) => setChannel('banner', value),
    React.createElement(BannerIcon),
  );
  const soundChannel = channelSwitch(
    notifySettings.sound !== 'none',
    t('notifyChannelSound'),
    t('notifySoundHint'),
    (value: boolean) => setChannel('sound', value),
    React.createElement(SpeakerIcon),
  );
  const soundRow = (group: SoundKind, label: unknown) => {
    const entry = notifySettings.sounds[group] || { name: '' };
    const subtitle = entry.name ? entry.name : t('notifySoundDefault');
    return React.createElement(
      'div',
      { className: 'ss-soundrow', key: `${group}-${label}` },
      React.createElement('span', { className: 'ss-soundicon' }, React.createElement(NoteIcon, { size: 14 })),
      React.createElement(
        'div',
        { className: 'ss-soundmain' },
        React.createElement('div', { className: 'ss-soundlabel' }, label),
        React.createElement('div', { className: 'ss-soundsub' }, subtitle),
      ),
      React.createElement(
        'div',
        { className: 'ss-soundactions' },
        React.createElement(
          Tip,
          { text: t('notifySoundPlay') },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-iconbtn ss-soundbtn',
              onClick: () => previewNotifySound(group === 'interrupt' ? 'error' : 'done'),
              disabled: notifyBusy,
            },
            React.createElement(PlayIcon, { size: 15 }),
          ),
        ),
        React.createElement(
          Tip,
          { text: t('notifySoundPick') },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'ss-iconbtn ss-soundbtn',
              onClick: () => pickNotifySound(group),
              disabled: notifyBusy,
            },
            React.createElement(UploadIcon, { size: 15 }),
          ),
        ),
        entry.name
          ? React.createElement(
              Tip,
              { text: t('notifySoundClear') },
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-iconbtn ss-soundbtn',
                  onClick: () => clearNotifySound(group),
                  disabled: notifyBusy,
                },
                React.createElement(ResetIcon, { size: 15 }),
              ),
            )
          : null,
      ),
    );
  };
  return React.createElement(
    'div',
    null,
    React.createElement('div', { className: 'ss-hint ss-notifyintro' }, t('notifySubtitle')),
    React.createElement(
      'div',
      { className: 'ss-card ss-notifycard' + (notifyCollapsed ? ' ss-notifycard-collapsed' : '') },
      React.createElement(
        'h4',
        null,
        t('notifyCenter'),
        notifyUnreadCount(notifyLog) > 0
          ? React.createElement(
              'span',
              { className: 'ss-notifycount' },
              ' · ',
              t('notifyUnreadN').split('{n}')[0],
              React.createElement('b', null, String(notifyUnreadCount(notifyLog))),
              t('notifyUnreadN').split('{n}')[1],
            )
          : null,
        notifyCollapsed && notifyLog.length > 0
          ? React.createElement(
              'span',
              { className: 'ss-notifycollapsedcount' },
              t('notifyCollapsedCount').replace('{n}', String(notifyLog.length)),
            )
          : null,
        notifyCollapsed || notifyLog.length > 0
          ? React.createElement(
              'button',
              {
                type: 'button',
                className: 'ss-notifytoggle',
                'aria-expanded': !notifyCollapsed,
                onClick: () => {
                  const next = !notifyCollapsed;
                  setNotifyCollapsed(next);
                  writeUiPrefs({ notifyCollapsed: next });
                },
              },
              React.createElement(ChevronDownIcon, {
                size: 12,
                className: 'ss-notifychevron' + (notifyCollapsed ? '' : ' open'),
              }),
              React.createElement('span', null, notifyCollapsed ? t('notifyExpand') : t('notifyCollapse')),
            )
          : null,
      ),
      React.createElement(
        'div',
        { className: 'ss-notifybody' },
        React.createElement(
          'div',
          { className: 'ss-notifybodyinner' },
          React.createElement('div', { className: 'ss-hint' }, t('notifyCenterHint')),
      row(
        t('notifyRecordLabel'),
        t('notifyRecordHint'),
        React.createElement(Switch, {
          checked: notifySettings.recordEnabled !== false,
          label: t('notifyRecordLabel'),
          disabled: notifyBusy,
          onChange: (value: boolean) => updateNotify({ recordEnabled: value }),
        }),
      ),
      React.createElement(
        'div',
        { className: 'ss-field ss-fieldstack' },
        React.createElement(
          'div',
          { className: 'ss-fieldlabel' },
          t('notifyRetentionLabel'),
          React.createElement('small', null, t('notifyRetentionHint')),
          React.createElement(
            'div',
            {
              className: 'ss-radios ss-radios-inline',
              role: 'radiogroup',
              'aria-label': t('notifyRetentionLabel'),
            },
            [
              { days: 7, label: t('notifyRetention7') },
              { days: 30, label: t('notifyRetention30') },
              { days: 90, label: t('notifyRetention90') },
              { days: 0, label: t('notifyRetentionForever') },
            ].map((option) =>
              React.createElement(
                'label',
                { className: 'ss-radio', key: option.days },
                React.createElement('input', {
                  type: 'radio',
                  name: 'ss-notify-retention',
                  checked: Number(notifySettings.historyDays) === option.days,
                  disabled: notifyBusy,
                  onChange: () => {
                    updateNotify({ historyDays: option.days });
                    sweepNotifyLog(option.days);
                    setNotifyLog(readNotifyLog());
                  },
                }),
                option.label,
              ),
            ),
          ),
        ),
      ),
      notifyLog.length === 0
        ? React.createElement(
            'div',
            { className: 'ss-hint ss-notifylogempty' },
            t(notifySettings.recordEnabled === false ? 'notifyRecordOffEmpty' : 'notifyCenterEmpty'),
          )
        : React.createElement(
            'div',
            { className: 'ss-notifywrap' },
            React.createElement(
              'div',
              { className: 'ss-notifylog', ref: notifyLogRef, onScroll: handleNotifyScroll },
              notifyLog.slice(0, notifyShown).map((item) =>
              React.createElement(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  className: 'ss-notifylogrow' + (item.read === true ? '' : ' unread'),
                  onClick: () => {
                    markNotifyLogRead([item.id]);
                    setNotifyLog(readNotifyLog());
                    if (item.sessionId) openSessionSafe(item.sessionId);
                  },
                },
                React.createElement(
                  'span',
                  { className: 'ss-notifylogkind' },
                  item.kind === 'done'
                    ? t('notifyDone')
                    : item.kind === 'cleanup'
                      ? t('notifyCleanup')
                      : item.kind === 'ask'
                        ? t('notifyAsk')
                        : t('notifyInterrupt'),
                ),
                React.createElement(
                  'span',
                  { className: 'ss-notifylogbody' },
                  React.createElement(
                    'span',
                    { className: 'ss-notifylogtitle' },
                    item.title || item.sessionId || '',
                  ),
                  item.workspace
                    ? React.createElement('span', { className: 'ss-notifylogws' }, workspaceName(t, item.workspace))
                    : null,
                  item.summary ? React.createElement('span', { className: 'ss-notifylogsum' }, item.summary) : null,
                ),
                item.muted ? React.createElement('span', { className: 'ss-badge ss-notifylogmuted' }, t('notifyMutedTag')) : null,
                React.createElement('span', { className: 'ss-notifylogtime' }, fmtWhen(item.at)),
              ),
            ),
          ),
          notifyHint
            ? React.createElement(
                'div',
                {
                  key: notifyHint.key,
                  className: 'ss-notifyhint',
                  role: 'status',
                  'aria-live': 'polite',
                },
                notifyHint.text,
              )
            : null,
        ),
      React.createElement(
        'div',
        { className: 'ss-notifyactions', ref: notifyActionsRef },
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-btn quiet',
            disabled: notifyLog.length === 0,
            onClick: () => {
              markNotifyLogRead();
              setNotifyLog(readNotifyLog());
            },
          },
          t('notifyMarkAllRead'),
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'ss-btn quiet',
            disabled: notifyLog.length === 0,
            onClick: () => {
              setConfirm({
                title: t('confirmClearNotifyTitle'),
                icon: BellIcon,
                body: t('confirmClearNotifyBody'),
                confirmLabel: t('confirmClearNotifyAction'),
                onConfirm: () => {
                  setConfirm(null);
                  clearNotifyLog();
                  setNotifyVisible(30);
                  setNotifyLog(readNotifyLog());
                },
              });
            },
          },
          t('notifyClearHistory'),
        ),
        notifyLog.length > 0
          ? React.createElement(
              'span',
              { className: 'ss-notifytotal' },
              t('notifyTotalN').replace('{n}', String(notifyLog.length)),
              notifyShown < notifyLog.length && !notifyCollapsed
                ? ' · ' + t('notifyShowingRecentN').replace('{n}', String(notifyShown))
                : '',
            )
          : null,
      ),
      ),
      ),
    ),
    React.createElement(
      'div',
      { className: 'ss-card ss-notifycard' },
      React.createElement('h4', null, t('notifyDesktopTitle')),
      React.createElement(
        'div',
        {
          className: 'ss-permstrip' + (notifySettings.enabled ? '' : ' off'),
          role: 'status',
        },
        React.createElement('span', { className: `ss-dot ss-permdot ${permission}` }),
        React.createElement('span', { className: `ss-permstate ${permission}` }, permissionLabel),
        React.createElement('span', { className: 'ss-permtext' }, permissionText),
        React.createElement(
          'div',
          { className: 'ss-permactions' },
          React.createElement(
            'button',
            { type: 'button', className: 'ss-btn quiet', disabled: notifyBusy, onClick: recheckNotifications },
            t('notifyRecheck'),
          ),
          permission === 'granted'
            ? React.createElement(
                'button',
                { type: 'button', className: 'ss-btn quiet', onClick: (event: unknown) => sendTestNotification(event) },
                t('notifyTestShort'),
              )
            : null,
          permission === 'default'
            ? React.createElement(
                'button',
                { type: 'button', className: 'ss-btn', disabled: notifyBusy, onClick: (event: unknown) => grantNotifications(event) },
                t('notifyRequestPermission'),
              )
            : null,
          permission === 'denied'
            ? React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'ss-btn',
                  ref: notifyHelpAnchorRef,
                  'aria-haspopup': 'dialog',
                  'aria-expanded': notifyHelpOpen,
                  onClick: () => setNotifyHelpOpen((open) => !open),
                },
                t('notifyHelp'),
              )
            : null,
        ),
      ),
      row(
        iconLabel(React.createElement(BellIcon), t('notifyEnabled')),
        t('notifyEnabledHint'),
        React.createElement(Switch, {
          checked: notifySettings.enabled === true,
          label: t('notifyEnabled'),
          disabled: notifyBusy,
          onChange: setMaster,
        }),
      ),
      row(
        t('notifyChannels'),
        t('notifyChannelsHint'),
        React.createElement('div', { className: 'ss-channelrow' }, bannerChannel, soundChannel),
        soundOn ? undefined : { borderBottom: 'none' },
      ),
      React.createElement(
        Collapse,
        { open: soundOn },
        row(
          t('notifyVolume'),
          null,
          React.createElement(
            'div',
            { className: 'ss-volumewrap' },
            React.createElement('input', {
              type: 'range',
              className: 'ss-volumerange',
              min: 0,
              max: 100,
              step: 1,
              value: notifySettings.volume,
              disabled: notifyBusy,
              onChange: (event: NotifyValueEvent) => updateNotify({ volume: Number(event.target.value) }),
            }),
            React.createElement(
              'span',
              { className: 'ss-acnumwrap' },
              React.createElement('input', {
                type: 'number',
                className: 'ss-acnuminput',
                min: 0,
                max: 100,
                step: 1,
                value: notifySettings.volume,
                disabled: notifyBusy,
                onChange: (event: NotifyValueEvent) => {
                  const next = Number(event.target.value);
                  updateNotify({
                    volume: Number.isFinite(next) ? Math.max(0, Math.min(100, Math.round(next))) : 100,
                  });
                },
              }),
              React.createElement(
                'span',
                { className: 'ss-acarrows' },
                React.createElement('button', {
                  type: 'button',
                  tabIndex: -1,
                  className: 'ss-acarrow ss-acarrowup',
                  'aria-label': t('autoCleanIncrease'),
                  disabled: notifyBusy,
                  onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
                  onClick: () => stepVolume(1),
                }),
                React.createElement('button', {
                  type: 'button',
                  tabIndex: -1,
                  className: 'ss-acarrow ss-acarrowdown',
                  'aria-label': t('autoCleanDecrease'),
                  disabled: notifyBusy,
                  onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
                  onClick: () => stepVolume(-1),
                }),
              ),
            ),
            React.createElement('span', { className: 'ss-volumeunit' }, '%'),
          ),
          { alignItems: 'center', paddingTop: '14px', paddingBottom: '14px' },
        ),
        React.createElement('div', { className: 'ss-subhead ss-tonehead' }, t('notifySounds')),
        soundRow('normal', t('notifyDone')),
        soundRow('normal', t('notifyAsk')),
        soundRow('interrupt', t('notifyInterrupt')),
      ),
      // 行为设置区只跟随总开关：关掉声音通道不能把这一区藏起来。总开关关闭时，
      // 它和其它区块一起收起，开关显示为关。
      React.createElement(
        Collapse,
        { open: notifySettings.enabled },
        React.createElement(
          'div',
          { className: 'ss-subhead ss-behaviorsub' },
          t('notifyBehavior'),
        ),
        row(
          iconLabel(React.createElement(ExternalLinkIcon), t('notifyOpenOnClick')),
          t('notifyOpenOnClickHint'),
          React.createElement(Switch, {
            checked: notifySettings.enabled && notifySettings.openOnClick,
            label: t('notifyOpenOnClick'),
            disabled: notifyBusy,
            onChange: (value: boolean) => updateNotify({ openOnClick: value }),
          }),
        ),
      ),
    ),
    React.createElement(
      'div',
      { className: 'ss-card ss-notifycard ss-quietcard' },
      React.createElement('h4', null, t('quietTitle')),
      row(
        React.createElement(
          'span',
          { className: 'ss-fieldicon' },
          React.createElement(MoonIcon),
          t('quietEnabled'),
        ),
        t('quietEnabledHint'),
        React.createElement(Switch, {
          checked: quiet.enabled,
          label: t('quietEnabled'),
          disabled: notifyBusy,
          onChange: (value: boolean) => updateNotify({ quiet: { ...quiet, enabled: value } }),
        }),
        { borderBottom: 'none', paddingBottom: '6px' },
      ),
      React.createElement(
        Collapse,
        { open: quiet.enabled },
        React.createElement(
          'div',
          { className: 'ss-notifytimes' },
          React.createElement(
            'label',
            { className: 'ss-notifytime' },
            React.createElement('span', null, t('quietStart')),
            React.createElement('input', {
              type: 'time',
              value: quiet.start,
              disabled: notifyBusy,
              onChange: (event: NotifyValueEvent) => updateNotify({ quiet: { ...quiet, start: event.target.value } }),
            }),
          ),
          React.createElement(
            'label',
            { className: 'ss-notifytime' },
            React.createElement('span', null, t('quietEnd')),
            React.createElement('input', {
              type: 'time',
              value: quiet.end,
              disabled: notifyBusy,
              onChange: (event: NotifyValueEvent) => updateNotify({ quiet: { ...quiet, end: event.target.value } }),
            }),
          ),
        ),
      ),
      React.createElement('div', { className: 'ss-quiettimesep' }),
      row(
        React.createElement(
          'span',
          { className: 'ss-fieldicon' },
          React.createElement(BellOffIcon),
          t('muteDone'),
        ),
        t('muteDoneHint'),
        React.createElement(Switch, {
          checked: notifySettings.muteDone === true,
          label: t('muteDone'),
          disabled: notifyBusy,
          onChange: (value: boolean) => updateNotify({ muteDone: value }),
        }),
      ),
      row(
        React.createElement(
          'span',
          { className: 'ss-fieldicon' },
          React.createElement(FolderOffIcon),
          t('muteWorkspaces'),
        ),
        t('muteWorkspacesHint'),
        null,
        { borderBottom: 'none', paddingBottom: '8px' },
      ),
      (boot && Array.isArray(boot.workspaces) ? boot.workspaces : []).length === 0
        ? React.createElement('div', { className: 'ss-hint' }, t('noWorkspaces'))
        : React.createElement(
            'div',
            { className: 'ss-mutelist' },
            ((boot && boot.workspaces) || []).map((workspace) =>
              React.createElement(
                'label',
                { key: workspace.id, className: 'ss-muteworkspace' },
                React.createElement('input', {
                  type: 'checkbox',
                  checked: notifySettings.mutedWorkspaces.includes(workspace.id),
                  disabled: notifyBusy,
                  onChange: (event: NotifyCheckEvent) => {
                    const set = new Set(notifySettings.mutedWorkspaces);
                    if (event.target.checked) set.add(workspace.id);
                    else set.delete(workspace.id);
                    updateNotify({ mutedWorkspaces: [...set] });
                  },
                }),
                notifyWorkspaceLabel(t, workspace),
              ),
            ),
          ),
    ),
    React.createElement(
      'div',
      { className: 'ss-card ss-notifycard ss-keepawakecard' },
      React.createElement(
        'h4',
        null,
        t('keepAwakeTitle'),
        // 测试阶段的标记：标题后的 Beta 胶囊，说明用统一的气泡层呈现
        React.createElement('span', { className: 'ss-betatag', title: t('keepAwakeBetaHint') }, t('keepAwakeBeta')),
      ),
      row(
        t('keepAwakeDialogue'),
        t('keepAwakeDialogueHint'),
        React.createElement(Switch, {
          checked: keepAwake.dialogue === true,
          label: t('keepAwakeDialogue'),
          disabled: notifyBusy,
          onChange: (value: boolean) => updateKeepAwake({ dialogue: value }),
        }),
      ),
      row(
        t('keepAwakeAlways'),
        t('keepAwakeAlwaysHint'),
        React.createElement(Switch, {
          checked: keepAwake.always === true,
          label: t('keepAwakeAlways'),
          disabled: notifyBusy,
          onChange: (value: boolean) => updateKeepAwake({ always: value }),
        }),
        { borderBottom: 'none' },
      ),
    ),
    React.createElement(
      'div',
      { className: 'ss-notifyfooter' },
      React.createElement(
        'button',
        { type: 'button', className: 'ss-btn quiet', onClick: resetNotify, disabled: notifyBusy || notifyDefaults },
        t('notifyReset'),
      ),
    ),
    React.createElement('input', {
      type: 'file',
      accept: 'audio/mpeg,audio/wav,audio/ogg',
      ref: notifyFileRef,
      style: { display: 'none' },
      onChange: (event: NotifyFileEvent) => {
        const file = event.target.files && event.target.files[0];
        void uploadNotifySound(pendingSoundGroupRef.current, file || undefined);
      },
    }),
  );
}
