# Self-Hosting Guide (Apache + PHP 8 + MySQL 5.7+)

Deploy **AvengersAssemble** as a full-stack PHP + MySQL application on any standard LAMP/cPanel host.

---

## 1. Database Setup

1. Create a MySQL database (`utf8mb4_unicode_ci`) and database user.
2. Import the schema and seed data in order:
   1. `database/schema.sql` — creates all tables (including `leave_ledger`, `travel_logs`, `outstation_logs`, SCD Type 2 history, and `audit_logs`).
   2. `database/seed.sql` (demo Marvel roster + sample 2026 ledger) **or** `database/seed_production.sql` (clean bootstrap Director account only).

---

## 2. Application Files & Configuration

1. Upload the repository contents (`index.html`, `manifest.json`, `sw.js`, `.htaccess`, `version.json`, `api/`, `assets/`, `cron/`) to your web directory.
2. Copy `api/config.sample.php` to `api/config.php` and configure:
   - `db`: MySQL host, database name, username, password
   - `app.app_url`: your full HTTPS URL
   - `mail`: SMTP host, port (`465` SSL or `587` TLS), username, password
   - `vapid`: optional Web Push VAPID public/private keys
3. Verify the API health endpoint responds with HTTP `200`:
   ```text
   GET https://your-domain.example/api/health
   ```

---

## 3. First Login & Security

1. Open your app URL in a browser and sign in with the bootstrap account (mobile `9822000001`, default PIN `1234`).
2. Immediately change the PIN and update profile details.
3. Ensure `.htaccess` is active so `api/config.php`, `database/`, and `.zip`/`.csv` files are never directly downloadable.

---

## 4. Optional Annual Carry-Forward Cron

Schedule a yearly Jan 1 cron job (idempotent — safe alongside automatic in-app rollover):

```bash
0 0 1 1 * /usr/bin/php /path/to/app/cron/annual_carry_forward.php >/dev/null 2>&1
```
