/**
 * 通知动作层：设置补丁与防抖保存、恢复默认、页面顶部提示、权限申请与复查、测试通知、
 * 提示音试听 / 选择 / 上传 / 清除。
 *
 * 原先是 MainPanel 内的一组闭包；搬成工厂后由 MainPanel 传入 deps 并解构返回值。
 * notifyNote 是导出动作工厂的依赖，因此本工厂必须在 createExportActions 之前调用。
 */
import { normalizeNotifySettings, notificationPermission, requestNotificationPermission } from '../views/notify/notify-policy.js';
import { playNotificationSound } from '../views/notify/notify-audio.js';
import { showDesktopNotification } from '../views/notify/notifier.js';
import { showActionNote } from '../ui/action-notes.js';
import type { ActionNoteTone } from '../ui/action-notes.js';
import { asRecord } from '../core/format.js';
import type { Bootstrap } from '../../types/api-types.js';
import type { KeepAwakeSettings, KeeperSettings } from '../../types/state.js';
import { normalizeKeepAwake } from '../../shared/defaults.js';
import type { NotifySettings } from '../../types/state.js';
import type { ToastState } from '../ui/primitives.js';

/** 本层只用到宿主 API 与提示音播放所需的音频入口。 */
export interface NotifyActionsBridge {
  api(method: string, payload?: unknown): Promise<any>;
}

/** 事件参数只取 currentTarget 作为提示锚点。 */
export interface NotifyActionEventLike {
  currentTarget?: unknown;
}

/** 通知动作层入参：设置、日志与 bridge 由外壳注入。 */
export interface NotifyActionsDeps {
  t: (key: string) => string;
  bridge: NotifyActionsBridge;
  boot: Bootstrap | null;
  notifySettings: NotifySettings;
  setBoot: (updater: (previous: Bootstrap | null) => Bootstrap | null) => void;
  setToast: (value: ToastState | null) => void;
  setNotifyBusy: (value: boolean) => void;
  setNotifyPermission: (value: string) => void;
  notifyOpenSession: (sessionId: string) => void;
  notifySaveTimerRef: { current: ReturnType<typeof setTimeout> | null };
  notifyFileRef: { current: HTMLInputElement | null };
  pendingSoundGroupRef: { current: string };
}

/** 把本地文件读成 base64 数据（保留 dataURL 前缀，与宿主解析保持一致）。 */
function readFileAsBase64(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsDataURL(file);
    } catch (error) {
      reject(error);
    }
  });
}

/** 造通知动作：设置补丁与防抖保存、恢复默认、顶部提示、权限申请与复查、测试通知，以及提示音的试听/更换/清除。 */
export function createNotifyActions(deps: NotifyActionsDeps) {
  const {
    t,
    bridge,
    boot,
    notifySettings,
    setBoot,
    setToast,
    setNotifyBusy,
    setNotifyPermission,
    notifyOpenSession,
    notifySaveTimerRef,
    notifyFileRef,
    pendingSoundGroupRef,
  } = deps;

  // 通知页的状态反馈统一用顶部居中的 operation note（与插件页一致），不用底部 toast。
  const notifyNote = (target: unknown, text: unknown, tone?: ActionNoteTone | null) => {
    showActionNote((target as Element | null) || null, text, tone);
  };

  const updateNotify = (patch: Partial<NotifySettings>) => {
    const current = normalizeNotifySettings(boot && boot.state && boot.state.settings ? boot.state.settings.notifications : null);
    const next = normalizeNotifySettings({ ...current, ...patch });

    setBoot((previous) =>
      previous
        ? {
            ...previous,
            state: {
              ...previous.state,
              settings: { ...((previous.state && previous.state.settings) || {}), notifications: next } as KeeperSettings,
            },
          }
        : previous,
    );

    if (notifySaveTimerRef.current) clearTimeout(notifySaveTimerRef.current);
    notifySaveTimerRef.current = setTimeout(() => {
      notifySaveTimerRef.current = null;
      bridge.api('saveSettings', { settings: { notifications: next } }).catch((error) => {
        setToast({ text: (t('notifySaveFailed') || 'save failed') + ': ' + (String(asRecord(error).message ?? '') || String(error)), tone: 'error' });
      });
    }, 220);
  };

  // 防休眠的两个开关独立保存，直接落盘，不与通知设置的防抖合并，
  // 否则会和 notifySaveTimerRef 抢同一个计时器。
  const updateKeepAwake = (patch: Partial<KeepAwakeSettings>) => {
    const current = normalizeKeepAwake(boot && boot.state && boot.state.settings ? boot.state.settings.keepAwake : null);
    const next = normalizeKeepAwake({ ...current, ...patch });

    setBoot((previous) =>
      previous
        ? {
            ...previous,
            state: {
              ...previous.state,
              settings: { ...((previous.state && previous.state.settings) || {}), keepAwake: next } as KeeperSettings,
            },
          }
        : previous,
    );

    bridge.api('saveSettings', { settings: { keepAwake: next } }).catch((error) => {
      setToast({ text: (t('notifySaveFailed') || 'save failed') + ': ' + (String(asRecord(error).message ?? '') || String(error)), tone: 'error' });
    });
  };

  const resetNotify = async () => {
    const previous = normalizeNotifySettings(notifySettings);
    const previousKeepAwake = normalizeKeepAwake(
      boot && boot.state && boot.state.settings ? boot.state.settings.keepAwake : null,
    );

    if (notifySaveTimerRef.current) {
      clearTimeout(notifySaveTimerRef.current);
      notifySaveTimerRef.current = null;
    }

    const defaults = normalizeNotifySettings(null);
    // 页脚重置作用于整页，防休眠也要一起回到默认。
    const keepAwakeDefaults = normalizeKeepAwake(null);

    setBoot((previousBoot) =>
      previousBoot
        ? {
            ...previousBoot,
            state: {
              ...previousBoot.state,
              settings: {
                ...((previousBoot.state && previousBoot.state.settings) || {}),
                notifications: defaults,
                keepAwake: keepAwakeDefaults,
              } as KeeperSettings,
            },
          }
        : previousBoot,
    );

    try {
      await bridge.api('saveSettings', { settings: { notifications: defaults, keepAwake: keepAwakeDefaults } });
      setToast({
        text: t('notifyResetDone'),
        undoValue: { kind: 'notify', settings: previous, keepAwake: previousKeepAwake },
      });
    } catch (error) {
      setToast({ text: (t('notifySaveFailed') || 'save failed') + ': ' + (String(asRecord(error).message ?? '') || String(error)), tone: 'error' });
    }
  };

  const grantNotifications = async (event: NotifyActionEventLike | null) => {
    setNotifyBusy(true);

    try {
      const permission = await requestNotificationPermission();
      setNotifyPermission(permission);
      if (permission === 'granted') notifyNote(event && event.currentTarget, t('notifyPermissionGrantedToast'), 'success');
      else if (permission === 'denied') notifyNote(event && event.currentTarget, t('notifyPermissionDeniedToast'), 'warning');
    } finally {
      setNotifyBusy(false);
    }
  };

  const recheckNotifications = (event: NotifyActionEventLike | null) => {
    const next = notificationPermission();
    setNotifyPermission(next);

    const text = next === 'granted'
      ? t('notifyPermissionGrantedToast')
      : next === 'denied' ? t('notifyRecheckDenied') : t('notifyRecheckDefault');
    notifyNote(event && event.currentTarget, text, next === 'granted' ? 'success' : 'warning');

    return next;
  };

  const sendTestNotification = (event: NotifyActionEventLike | null) => {
    const title = t('notifyTestTitle');
    const body = t('notifyTestBody');
    const delivered = showDesktopNotification(title, body, 'dsh-omni-keeper-test', () => notifyOpenSession(''));
    notifyNote(
      event && event.currentTarget,
      delivered ? t('notifyTestSent') : t('notifyTestFailed'),
      delivered ? 'warning' : 'error',
    );

    // 测试按钮属于试听：即使所有提醒渠道都关着，也照样弹通知、出声。
    void playNotificationSound(bridge, 'done', { ...notifySettings, enabled: true, system: true, sound: 'system' });
  };

  const previewNotifySound = (kind: string) => {
    void playNotificationSound(bridge, kind === 'error' || kind === 'stopped' ? 'error' : 'done', notifySettings);
  };

  const pickNotifySound = (group: string) => {
    pendingSoundGroupRef.current = group;
    const input = notifyFileRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const uploadNotifySound = async (group: string, file: File | null | undefined) => {
    if (!file) return;

    if (typeof file.size === 'number' && file.size > 2 * 1024 * 1024) {
      notifyNote(null, t('notifySoundTooLarge'), 'error');
      return;
    }

    setNotifyBusy(true);

    try {
      const data = await readFileAsBase64(file);
      const result = await bridge.api('saveNotificationSound', { kind: group, name: file.name, data });
      const nextSounds = {
        ...notifySettings.sounds,
        [group]: { name: result && result.name ? result.name : file.name },
      };
      await updateNotify({ sounds: nextSounds });
      notifyNote(null, t('notifySoundSaved'));
      void playNotificationSound(bridge, group === 'interrupt' ? 'error' : 'done', {
        ...notifySettings,
        sounds: nextSounds,
      });
    } catch (error) {
      setToast({
        text: (t('notifySoundSaveFailed') || 'save failed') + ': ' + (String(asRecord(error).message ?? '') || String(error)),
        tone: 'error',
      });
    } finally {
      setNotifyBusy(false);
    }
  };

  const clearNotifySound = async (group: string) => {
    setNotifyBusy(true);

    try {
      await bridge.api('clearNotificationSound', { kind: group });
      const nextSounds = { ...notifySettings.sounds, [group]: { name: '' } };
      await updateNotify({ sounds: nextSounds });
      notifyNote(null, t('notifySoundResetDone'));
    } catch (error) {
      setToast({
        text: (t('notifySoundSaveFailed') || 'save failed') + ': ' + (String(asRecord(error).message ?? '') || String(error)),
        tone: 'error',
      });
    } finally {
      setNotifyBusy(false);
    }
  };

  return {
    notifyNote,
    updateNotify,
    updateKeepAwake,
    resetNotify,
    grantNotifications,
    recheckNotifications,
    sendTestNotification,
    previewNotifySound,
    pickNotifySound,
    uploadNotifySound,
    clearNotifySound,
  };
}
