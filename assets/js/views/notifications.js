/**
 * Alerts Center — Streamlined Apple Matte Overhaul (#/notifications)
 * - Consistent Gold Segmented Filter Tabs (All Alerts | Unread)
 * - Crisp Green Accept & Red Reject SVG Icons
 * - Clean horizontal alert cards without noisy delivery-channel badge clutter
 */

import { api } from '../api.js';
import { getPushStatus, enablePushNotifications, sendTestPush } from '../push.js';
import { esc, icons, fmtDate, toast } from '../ui.js';

function alertMeta(eventType) {
  const t = String(eventType || '').toUpperCase();
  if (t.includes('ANNOUNCEMENT') || t.includes('NOTICE')) {
    return { cat: 'Official Notice', tone: 'tone-gold', icon: icons.megaphone };
  }
  if (t.includes('APPROVED')) {
    return { cat: t.includes('REG') ? 'Onboarding' : t.includes('EXTRA') ? 'Holiday Work Approved' : 'Leave Approved', tone: 'tone-green', icon: icons.acceptCircle };
  }
  if (t.includes('REJECTED') || t.includes('CANCELLED')) {
    return { cat: t.includes('EXTRA') ? 'Holiday Work Declined' : 'Leave Declined', tone: 'tone-red', icon: icons.rejectCircle };
  }
  if (t.includes('REGISTRATION')) {
    return { cat: 'New Registration', tone: '', icon: icons.people };
  }
  if (t.includes('EXTRA_WORK')) {
    return { cat: 'Holiday Work Claim', tone: '', icon: icons.kpiCompOff };
  }
  if (t.includes('LEAVE')) {
    return { cat: 'Leave Request', tone: '', icon: icons.kpiCalendar };
  }
  return { cat: 'HR & Balance', tone: '', icon: icons.passbook };
}

export async function renderNotifications(container, state, refreshApp, navigate) {
  let filterMode = 'ALL'; // 'ALL' | 'UNREAD'
  const [nRes, pushSt] = await Promise.all([
    api.get('notifications'),
    getPushStatus()
  ]);
  const allList = nRes.notifications || [];

  function draw() {
    const unreadCount = allList.filter((n) => !n.is_read).length;
    const visible = filterMode === 'UNREAD' ? allList.filter((n) => !n.is_read) : allList;

    container.innerHTML = `
      <div class="page-header" style="align-items:center;">
        <div>
          <h1 class="page-title">Notifications</h1>
        </div>
        <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
          ${pushSt.supported && !pushSt.subscribed ? '<button type="button" class="btn btn-gold btn-sm" id="btn-al-enable-push">Enable Push</button>' : ''}
          ${pushSt.supported && pushSt.subscribed ? '<button type="button" class="btn btn-outline btn-sm" id="btn-al-test-push">Send Test Push</button>' : ''}
          ${unreadCount > 0 ? '<button type="button" class="btn btn-gold btn-sm" id="btn-read-all">Mark All Read</button>' : ''}
        </div>
      </div>

      <div class="tabs-row" style="margin-bottom:14px;">
        <div class="tabs" id="al-filter-seg" style="margin-bottom:0;">
          <button type="button" class="tab-btn ${filterMode === 'ALL' ? 'active' : ''}" data-mode="ALL">
            <span>All</span>
            <span class="tab-count num">${allList.length}</span>
          </button>
          <button type="button" class="tab-btn ${filterMode === 'UNREAD' ? 'active' : ''}" data-mode="UNREAD">
            <span>Unread</span>
            <span class="tab-count num">${unreadCount}</span>
          </button>
        </div>
      </div>

      ${pushSt.iosNeedsInstall ? `
        <div class="callout callout-gold" style="margin-bottom:14px;">
          <span class="callout-eyebrow">iPhone / iPad Push Notifications</span>
          <div class="callout-body">Tap the Safari <strong>Share</strong> icon &rarr; <strong>Add to Home Screen</strong>, then open AvengersAssemble from your Home Screen to receive native push notifications.</div>
        </div>
      ` : ''}

      ${visible.length ? `
        <div class="alert-feed">
          ${visible.map((n) => {
            const meta = alertMeta(n.event_type);
            return `
              <div class="alert-card ${n.is_read ? 'is-read' : 'is-unread'} notif-item"
                   data-id="${n.id}" data-url="${esc(n.action_url || '#/dashboard')}"
                   role="button" tabindex="0">
                <div class="alert-icon-box ${meta.tone}">${meta.icon}</div>

                <div class="alert-main">
                  <div class="alert-meta-row">
                    ${!n.is_read ? '<span class="unread-dot" title="Unread"></span>' : ''}
                    <span class="alert-title">${esc(n.title)}</span>
                    <span class="mono-id">&middot; ${fmtDate(n.created_at)}</span>
                  </div>
                  <div class="alert-body">${esc(n.body)}</div>
                </div>

                <div class="alert-right" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                  ${!n.is_read ? `<button type="button" class="btn-mark-read btn-al-mark-read" data-id="${n.id}" title="Mark as read" aria-label="Mark as read"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></button>` : ''}
                  <span class="alert-open-pill">Open &rarr;</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="card">
          <div class="empty-state">
            ${filterMode === 'UNREAD' ? 'No unread notifications — you are completely caught up!' : 'No notifications yet.'}
          </div>
        </div>
      `}
    `;

    container.querySelectorAll('#al-filter-seg .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterMode = btn.dataset.mode;
        draw();
      });
    });

    const alEnablePush = container.querySelector('#btn-al-enable-push');
    if (alEnablePush) {
      alEnablePush.addEventListener('click', async () => {
        alEnablePush.disabled = true;
        try {
          await enablePushNotifications(state?.vapid_public);
          toast('Push notifications enabled on this device!', 'success', 'Push Active');
          await refreshApp();
        } catch (err) {
          toast(err.message, 'error');
          alEnablePush.disabled = false;
        }
      });
    }

    const alTestPush = container.querySelector('#btn-al-test-push');
    if (alTestPush) {
      alTestPush.addEventListener('click', async () => {
        alTestPush.disabled = true;
        try {
          const res = await sendTestPush();
          const failed = (res.report?.results || []).filter((r) => !r.ok);
          if (res.report && res.report.sent === 0 && failed.length) {
            const diag = failed.map((f) => `${f.host}: ${f.error || ('HTTP ' + f.status)}`).join(' | ');
            toast(`Delivery failed — ${diag}`, 'error', 'Test Push Failed');
          } else {
            toast(res.message || 'Test push sent! Check your device notifications.', 'success', 'Test Push Sent');
          }
        } catch (err) {
          toast(err.message, 'error', 'Test Push Failed');
        } finally {
          alTestPush.disabled = false;
        }
      });
    }

    const readAll = container.querySelector('#btn-read-all');
    if (readAll) {
      readAll.addEventListener('click', async () => {
        await api.post('notifications/read-all');
        toast('All alerts marked as read.', 'success', 'Alerts Cleared');
        await refreshApp();
      });
    }

    container.querySelectorAll('.btn-al-mark-read').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.post(`notifications/${btn.dataset.id}/read`).catch(() => {});
        toast('Alert marked as read.', 'info');
        await refreshApp();
      });
    });

    container.querySelectorAll('.notif-item').forEach((el) => {
      const activate = async () => {
        await api.post(`notifications/${el.dataset.id}/read`).catch(() => {});
        navigate(el.dataset.url || '#/dashboard');
      };
      el.addEventListener('click', activate);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });
    });
  }

  draw();
}
