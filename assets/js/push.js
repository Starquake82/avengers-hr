/**
 * PWA Service Worker & Web Push (VAPID) Manager
 * Supports Windows/macOS Desktop, Android Chrome, and iOS 16.4+ Home Screen PWAs.
 */

import { api, isDemoMode } from './api.js';

const PUSH_OPT_OUT_KEY = 'ornate_push_user_disabled';

export function isPushManuallyDisabled() {
  return localStorage.getItem(PUSH_OPT_OUT_KEY) === '1';
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function isIosDevice() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    reg.update().catch(() => {});
    return reg;
  } catch (err) {
    console.warn('[Stark PWA] Service Worker skipped:', err.message);
    return null;
  }
}

export async function getPushStatus() {
  const ios = isIosDevice();
  const standalone = isStandalonePwa();

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      isIos: ios,
      iosNeedsInstall: ios && !standalone
    };
  }

  const reg = await navigator.serviceWorker.ready.catch(() => null);
  const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
  return {
    supported: true,
    permission: Notification.permission,
    subscribed: Boolean(sub),
    isIos: ios,
    iosNeedsInstall: false
  };
}

/**
 * Ensures the browser has a PushSubscription matching vapidPublicKey and saves it to the server
 * for the currently signed-in user.
 */
async function ensureBrowserSubscription(vapidPublicKey) {
  const reg = await navigator.serviceWorker.ready;
  const expectedKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();

  // If an existing subscription uses an old/mismatched VAPID key, rotate it cleanly
  if (sub && sub.options && sub.options.applicationServerKey) {
    const currentKey = new Uint8Array(sub.options.applicationServerKey);
    if (!uint8ArraysEqual(currentKey, expectedKey)) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
  }

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey
    });
  }

  await api.post('push/subscribe', sub.toJSON());
  return sub;
}

export async function enablePushNotifications(vapidPublicKey) {
  if (isIosDevice() && !isStandalonePwa() && !('PushManager' in window)) {
    throw new Error('On iPhone/iPad, tap Share → Add to Home Screen first, then open AvengersAssemble from your Home Screen to enable Push.');
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Browser push notifications are not supported on this device.');
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Notification permission was blocked or dismissed. Allow notifications in your browser/OS settings and try again.');
  }

  // In local preview mode without VAPID configured, grant browser Notification API permission cleanly
  localStorage.removeItem(PUSH_OPT_OUT_KEY);
  if (!vapidPublicKey) {
    if (!isDemoMode()) {
      throw new Error('Server VAPID Web Push keys are not enabled in api/config.php yet.');
    }
    return { localOnly: true };
  }

  await ensureBrowserSubscription(vapidPublicKey);
  return { subscribed: true };
}

/**
 * Called automatically on boot/login:
 * - If permission is already 'granted', silently syncs the browser subscription to the signed-in user.
 * - If permission is 'default' (first visit) and user hasn't manually disabled push, attempts automatic
 *   browser permission prompt (succeeds on Desktop/Android; falls back gracefully to banner on iOS/strict browsers).
 */
export async function autoActivatePushDefault(vapidPublicKey) {
  if (isPushManuallyDisabled()) return { status: 'opted_out' };
  const st = await getPushStatus();
  if (st.iosNeedsInstall) return { status: 'ios_needs_install' };
  if (!st.supported) return { status: 'unsupported' };

  if (st.permission === 'granted') {
    if (vapidPublicKey && !isDemoMode()) {
      try {
        await ensureBrowserSubscription(vapidPublicKey);
        return { status: 'subscribed' };
      } catch (err) {
        console.warn('[Stark Push] Auto-sync skipped:', err.message);
        return { status: 'error', error: err.message };
      }
    }
    return { status: 'granted_local' };
  }

  if (st.permission === 'denied') {
    return { status: 'denied' };
  }

  // Permission is 'default': attempt auto-prompt once per session on non-iOS browsers
  if (!st.isIos && !sessionStorage.getItem('ornate_push_auto_tried')) {
    sessionStorage.setItem('ornate_push_auto_tried', '1');
    try {
      await enablePushNotifications(vapidPublicKey);
      return { status: 'subscribed' };
    } catch (_) {
      return { status: 'needs_gesture' };
    }
  }

  return { status: 'needs_gesture' };
}

export async function syncPushSubscriptionIfGranted(vapidPublicKey) {
  if (isPushManuallyDisabled()) return false;
  if (!vapidPublicKey || isDemoMode()) return false;
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  try {
    await ensureBrowserSubscription(vapidPublicKey);
    return true;
  } catch (err) {
    console.warn('[Stark Push] Auto-sync skipped:', err.message);
    return false;
  }
}

export async function disablePushNotifications() {
  localStorage.setItem(PUSH_OPT_OUT_KEY, '1');
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  if (!reg) return;
  const sub = await reg.pushManager.getSubscription().catch(() => null);
  if (sub) {
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    await api.post('push/unsubscribe', { endpoint }).catch(() => {});
  }
}

export async function sendTestPush() {
  if (isDemoMode()) {
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      if (reg && reg.showNotification) {
        await reg.showNotification('AvengersAssemble — Test Alert', {
          body: 'Local preview push notification is working!',
          icon: new URL('assets/icons/icon-192.png', window.location.href).href
        });
      } else {
        new Notification('AvengersAssemble — Test Alert', {
          body: 'Local preview push notification is working!'
        });
      }
      return { ok: true, message: 'Local test notification shown!' };
    }
    throw new Error('Enable Push Notifications first to test.');
  }
  return api.post('push/test', {});
}
