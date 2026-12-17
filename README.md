# AvengersAssemble — Employee, HR & Leaves Management PWA

> **Stark Industries Pvt. Ltd. (Interactive Portfolio Edition)**  
> A full-stack, zero-build Progressive Web App (PWA) for employee directory management, immutable leave accounting, holiday-work settlements, 2-wheeler fuel & outstation travel claims, and official A4 letterhead circulars.

---

## Live Interactive Demo (GitHub Pages)

**[Launch Live Demo](https://starquake82.github.io/avengers-hr/)** *(runs completely in your browser via Automatic Demo Mode — zero backend required)*

Tap any role on the sign-in screen (default PIN: `1234`) to explore every workflow:

| Role | Name | Mobile | What You Can Test |
| :--- | :--- | :--- | :--- |
| **Director** | Tony Stark | `9822000001` | Approve/reject leaves & holiday-work claims, publish A4 circulars, pause Saturday Off schedules, manage Connected Apps |
| **HR / System Admin** | J.A.R.V.I.S. HR Admin | `9822000000` | Balance adjustments, Holiday Work → Monetary / `+PL` settlements, Travel Rates, Holidays, Org Catalog, Bulk CSV Import, Audit Log |
| **HR & Ops Manager** | Pepper Potts | `9822000015` | Employee workflows, travel & fuel logs, official notice previews |
| **Employee (Batch A)** | Bruce Banner | `9822000011` | Apply full/half-day leave with live Saturday Batch calculation, claim Holiday Work, log multi-stop fuel & outstation travel |

---

## Architecture & Engineering Highlights

- **Zero-Build Frontend PWA (`index.html`, `assets/js/`, `assets/css/`):** Native ES Modules + custom **Apple Matte + Backlit** design system (`Auto | Day | Night` themes, mobile bottom dock, iOS Dynamic Island safe areas, Service Worker offline caching).
- **1:1 Interactive Demo Mode (`assets/js/api.js`):** Probes `./api/health` on boot; when no PHP backend is present (e.g. GitHub Pages or local static preview), seamlessly runs the entire RBAC, calendar, ledger, travel, and notification engine on `localStorage`.
- **PHP 8 REST API (`api/`):** Front controller (`api/index.php`) with CSRF header + Origin validation, bcrypt PIN hashing, `HttpOnly` sessions, rate-limited self-registration, and 11 modular controllers.
- **Immutable Double-Entry Leave Ledger (`database/schema.sql`):** Append-only `leave_ledger` table with signed `delta` entries and `idempotency_key UNIQUE` constraints; supports negative balances, pro-rata credits, and idempotent Jan 1 carry-forward (`cron/annual_carry_forward.php`).
- **SCD Type 2 Governance:** Tracks effective-dated history for Org Departments, Designations, Employee Assignments, and Policy/Travel Rate changes (`fuel_rate_per_km`, `outstation_daily_rate` snapshotted per trip) with full `audit_logs`.
- **2-Wheeler Fuel & Outstation Travel:** Multi-stop route builder, 1-tap Saved Routes, date-range outstation allowances, role-governed edits/deletes with mandatory audit reasons, and monthly payroll CSV/Print reports.
- **Official A4 Letterhead & Web Push:** Print-exact `210×297mm` corporate circular generator, Outlook-safe HTML emails via zero-dependency SMTP (`api/lib/mailer.php`), and RFC 8291 VAPID Web Push (`api/lib/webpush.php`).

---

## Tech Stack

- **Frontend:** Vanilla JavaScript (ES2022 Modules), HTML5, CSS3, PWA (`manifest.json` + `sw.js`)
- **Backend:** PHP 8.x (strict types, PDO prepared statements, zero external Composer dependencies)
- **Database:** MySQL 5.7+ / MariaDB (`utf8mb4_unicode_ci`, InnoDB)
- **Notifications:** Zero-dependency SMTP client + native OpenSSL/cURL Web Push (VAPID)

---

## Local Preview & Self-Hosting

- **Static Preview (Demo Mode):** Serve the root folder with any static server (e.g. `python -m http.server 8765`) and open `http://localhost:8765/`.
- **Full-Stack PHP + MySQL Deployment:** See [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) for schema setup, `api/config.sample.php` configuration, and optional cron scheduling.
