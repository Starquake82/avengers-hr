/**
 * Login & Self-Registration Screen (Apple HIG Liquid Frosted Glass)
 * Features Sign In + New Employee Registration (requires Director/Admin approval)
 * + Auto / Day / Night Theme Switcher.
 */

import { api, isDemoMode } from '../api.js';
import { renderThemeToggleHtml, bindThemeToggles } from '../theme.js';
import { toast, combineFullName, renderVersionPillHtml } from '../ui.js';

export function renderLogin(container, onSuccess, appVersion = '1.0.0-beta.8') {
  let mode = 'signin'; // 'signin' | 'register'

  function draw() {
    const demoBlock = isDemoMode() && mode === 'signin'
      ? `
        <div class="quick-demo-box">
          <div class="field-hint"><strong class="text-gold">Interactive Preview</strong> &middot; Tap any role to explore (PIN: <code>1234</code>)</div>
          <div class="quick-demo-grid">
            <button type="button" class="demo-cred-btn" data-mobile="9822000000">
              <span><strong>J.A.R.V.I.S. HR Admin</strong> &middot; System Admin</span>
              <span class="badge badge-neutral mono">9822000000</span>
            </button>
            <button type="button" class="demo-cred-btn" data-mobile="9822000001">
              <span><strong>Tony Stark</strong> &middot; Director</span>
              <span class="badge badge-gold-soft mono">9822000001</span>
            </button>
            <button type="button" class="demo-cred-btn" data-mobile="9822000015">
              <span><strong>Pepper Potts</strong> &middot; Employee (HR &amp; Ops)</span>
              <span class="badge badge-neutral mono">9822000015</span>
            </button>
            <button type="button" class="demo-cred-btn" data-mobile="9822000011">
              <span><strong>Bruce Banner</strong> &middot; Employee (Batch A)</span>
              <span class="badge badge-neutral mono">9822000011</span>
            </button>
          </div>
        </div>`
      : '';

    container.innerHTML = `
      <div class="login-stage">
        <div class="login-top-controls">${renderThemeToggleHtml(false)}</div>

        <div class="login-card">
          <div class="login-brand-stack">
            <img src="assets/icons/teamsync-mark-dark.png" alt="AvengersAssemble" class="login-brand-mark brand-logo-dark" />
            <img src="assets/icons/teamsync-mark.png" alt="AvengersAssemble" class="login-brand-mark brand-logo-light" />
            <div class="login-teamsync">AVENGERS ASSEMBLE</div>
            <div class="login-eyebrow">Employee, HR &amp; Leaves Management</div>
          </div>

          <div class="seg-group" style="margin-bottom:20px;">
            <button type="button" class="seg-btn ${mode === 'signin' ? 'active' : ''}" data-mode="signin">Sign In</button>
            <button type="button" class="seg-btn ${mode === 'register' ? 'active' : ''}" data-mode="register">New Registration</button>
          </div>

          ${mode === 'signin' ? `
            <form id="login-form" class="form-grid">
              <div class="field">
                <label for="login-mobile">Mobile Number</label>
                <input id="login-mobile" name="mobile" type="tel" inputmode="numeric" maxlength="14"
                       class="input num" placeholder="Primary or alternate 10-digit mobile" autocomplete="tel" required />
              </div>
              <div class="field">
                <label for="login-pin">PIN / Password</label>
                <div style="position:relative;display:flex;align-items:center;">
                  <input id="login-pin" name="pin" type="password"
                         class="input" style="padding-right:42px;width:100%;" placeholder="Enter your PIN or password" autocomplete="current-password" required />
                  <button type="button" class="btn-toggle-pw" data-target="login-pin" aria-label="Show password"
                          style="position:absolute;right:8px;background:none;border:0;color:var(--text-muted);cursor:pointer;padding:6px;display:inline-flex;align-items:center;">
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                </div>
              </div>
              <button type="submit" class="btn btn-gold btn-block mt-12" id="login-submit">Sign In</button>
            </form>
            <p class="field-hint mt-16" style="margin-bottom:0">
              Forgot your PIN? Ask HR/Admin to reset your temporary PIN.
            </p>
            ${demoBlock}
          ` : `
            <form id="register-form" class="form-grid">
              <div class="form-grid" style="grid-template-columns:repeat(auto-fit, minmax(120px, 1fr));gap:10px;">
                <div class="field">
                  <label for="reg-first-name">First Name</label>
                  <input id="reg-first-name" type="text" class="input" placeholder="e.g., Peter" required />
                </div>
                <div class="field">
                  <label for="reg-middle-name">Middle Name</label>
                  <input id="reg-middle-name" type="text" class="input" placeholder="Optional" />
                </div>
                <div class="field">
                  <label for="reg-surname">Surname</label>
                  <input id="reg-surname" type="text" class="input" placeholder="e.g., Parker" required />
                </div>
              </div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label for="reg-mobile">Mobile Number</label>
                  <input id="reg-mobile" type="tel" inputmode="numeric" maxlength="14" class="input num" placeholder="10-digit mobile" required />
                </div>
                <div class="field">
                  <label for="reg-pin">Choose PIN / Password</label>
                  <div style="position:relative;display:flex;align-items:center;">
                    <input id="reg-pin" type="password" minlength="4" maxlength="32" class="input" style="padding-right:42px;width:100%;" placeholder="Min 4 chars" autocomplete="new-password" required />
                    <button type="button" class="btn-toggle-pw" data-target="reg-pin" aria-label="Show password"
                            style="position:absolute;right:8px;background:none;border:0;color:var(--text-muted);cursor:pointer;padding:6px;display:inline-flex;align-items:center;">
                      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                    </button>
                  </div>
                </div>
              </div>
              <div class="field">
                <label for="reg-email">Work Email</label>
                <input id="reg-email" type="email" class="input" placeholder="name@starkindustries.demo" />
              </div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label for="reg-dept">Department</label>
                  <input id="reg-dept" type="text" class="input" placeholder="e.g., R&D Labs" required />
                </div>
                <div class="field">
                  <label for="reg-desig">Designation</label>
                  <input id="reg-desig" type="text" class="input" placeholder="e.g., 3D Designer" />
                </div>
              </div>
              <button type="submit" class="btn btn-gold btn-block mt-12" id="reg-submit">Request Access</button>
              <p class="field-hint" style="margin:2px 0 0">A Director or Admin will review your registration and assign your Saturday Batch.</p>
            </form>
          `}
        </div>

        <div class="brand-powered-anchor login-powered-anchor">
          <span class="brand-powered-label">Powered by</span>
          <img src="assets/icons/logo-white.png" alt="STARK" class="brand-powered-logo brand-logo-dark" />
          <img src="assets/icons/logo-dark.png" alt="STARK" class="brand-powered-logo brand-logo-light" />
          ${renderVersionPillHtml(appVersion)}
        </div>
      </div>
    `;

    bindThemeToggles(container);

    container.querySelectorAll('.btn-toggle-pw').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = container.querySelector(`#${btn.dataset.target}`);
        if (!inp) return;
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.style.color = show ? 'var(--accent-text)' : 'var(--text-muted)';
      });
    });

    container.querySelectorAll('[data-mode]').forEach((b) => {
      b.addEventListener('click', () => { mode = b.dataset.mode; draw(); });
    });

    if (mode === 'signin') {
      const form = container.querySelector('#login-form');
      const mobileInput = container.querySelector('#login-mobile');
      const pinInput = container.querySelector('#login-pin');
      const btn = container.querySelector('#login-submit');

      async function doLogin(mobile, pin) {
        btn.disabled = true;
        btn.textContent = 'Signing In...';
        try {
          await api.post('auth/login', { mobile, pin });
          toast('Welcome back to AvengersAssemble!', 'success');
          await onSuccess();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Sign In';
        }
      }

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        doLogin(mobileInput.value, pinInput.value);
      });

      container.querySelectorAll('.demo-cred-btn').forEach((b) => {
        b.addEventListener('click', () => {
          mobileInput.value = b.dataset.mobile;
          pinInput.value = '1234';
          doLogin(b.dataset.mobile, '1234');
        });
      });
    } else {
      const rForm = container.querySelector('#register-form');
      const rBtn = container.querySelector('#reg-submit');
      rForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        rBtn.disabled = true;
        rBtn.textContent = 'Submitting...';
        try {
          const res = await api.post('auth/register', {
            full_name: combineFullName(
              container.querySelector('#reg-first-name').value,
              container.querySelector('#reg-middle-name').value,
              container.querySelector('#reg-surname').value
            ),
            mobile: container.querySelector('#reg-mobile').value,
            pin: container.querySelector('#reg-pin').value,
            email: container.querySelector('#reg-email').value,
            department: container.querySelector('#reg-dept').value,
            designation: container.querySelector('#reg-desig').value
          });
          toast(res.message, 'success');
          mode = 'signin';
          draw();
        } catch (err) {
          toast(err.message, 'error');
          rBtn.disabled = false;
          rBtn.textContent = 'Request Access';
        }
      });
    }
  }

  draw();
}
