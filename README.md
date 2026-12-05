# Real-Time Campus Parking Space Monitoring System

A web-based parking management system for students, faculty, security personnel and administrators.
Security personnel record vehicle entries and exits. Each entry sets a space to **OCCUPIED**, and each exit sets it back to **AVAILABLE**.
Every open dashboard updates instantly over WebSockets, with no page refresh needed. The system is software only: no sensors, cameras or other hardware.

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui (Radix), Lucide icons, Axios, React Router, Recharts |
| Backend | Python, Django 5.2, Django REST Framework, Simple JWT, Django Channels (Daphne), django-cors-headers |
| Data | PostgreSQL (all permanent records), Redis (Channels/WebSocket messaging only) |

## Project structure

```
backend/
  config/            settings, URLs, ASGI (HTTP + WebSocket routing)
  accounts/          custom User model (roles), auth, registration, password reset, user management
  parking/           areas, spaces, vehicles, transactions, notifications,
                     activity logs, settings, analytics, reports, WebSocket consumer
    services.py      availability stats + realtime broadcast + logging/notification helpers
    management/commands/seed_demo.py   demo data
    tests.py         API + WebSocket tests
frontend/
  src/lib/           axios client (JWT auto-refresh), types, hooks, utils
  src/context/       AuthContext, RealtimeContext (WebSocket with auto-reconnect)
  src/components/    layout, shadcn/ui components, parking grid, charts
  src/pages/         auth/, admin/, security/, user/ (student & faculty), common/
```

## Setup

### 1. Prerequisites
- Python 3.12+ and Node.js 20+
- PostgreSQL 14+. Create the role and database (as the `postgres` superuser, in `psql`):
  ```sql
  CREATE ROLE campus_parking_app LOGIN CREATEDB PASSWORD 'choose-a-strong-password';
  CREATE DATABASE campus_parking OWNER campus_parking_app ENCODING 'UTF8' TEMPLATE template0;
  ```
  Put the same password in `DB_PASSWORD` in `backend/.env`.
- Redis 6+ (on Windows, use Memurai or Redis in WSL/Docker: `docker run -p 6379:6379 redis`)

### 2. Backend
```bash
cd backend
python -m venv venv
venv\Scripts\activate            # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
copy .env.example .env           # then edit DB_* and REDIS_URL
python manage.py migrate
python manage.py seed_demo       # optional demo data (use --reset to re-seed)
python manage.py runserver       # serves HTTP + WebSockets on :8000 (via Daphne)
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev                      # http://localhost:5173 (proxies /api and /ws to :8000)
```

### Demo accounts (after `seed_demo`), password `Parking@2026`
| Role | Email |
|---|---|
| Admin / Security Guard | admin@campus.edu |
| Student Assistant | student@campus.edu |
| Faculty | faculty@campus.edu |

> **Daily start on this machine:** double-click `start-dev.bat`. It starts PostgreSQL, applies migrations, and opens the backend and frontend.
> Login returns **502** whenever the Django backend is not running, so keep its window open.
>
> Leaving `REDIS_URL=` empty uses the in-memory channel layer (single server process only). Use Redis for a real deployment.

All emails are printed to the Django console by default. To send real email, set `BREVO_API_KEY` and `DEFAULT_FROM_EMAIL` (see *Email delivery* below).

### Tests
```bash
cd backend && python manage.py test accounts parking
```

## How real-time updates work
1. Security submits `POST /api/transactions/entry/` or `POST /api/transactions/{id}/exit/`.
2. Inside a database transaction, the space row is locked (`select_for_update`), the transaction is written, and the space status is changed.
   Two partial unique constraints guarantee that a vehicle, or a space, has at most one ACTIVE transaction.
3. After commit, `broadcast_parking_update()` pushes the new availability summary through the Redis channel layer to the `parking_updates` group.
4. Every browser holds a `ws://…/ws/parking/?token=<JWT>` connection. `RealtimeContext` receives the event, and each page re-fetches its data.
   The page also briefly highlights the slot that changed. Per-user notifications arrive over the same socket.

## 2D parking map, reservations and events
- The map at **Parking Map & Gate** (admin) / **Parking Spaces** (members) is traced from the campus layout drawing: 24 car slots and 25 motorcycle slots. Slot positions are stored in the database (`parking/layout.py` holds the original layout). The four Offices Row slots (D-01 to D-04) are landscape boxes (migration `0011_offices_row_landscape`).
- On **Parking Map & Gate** the Admin / Security Guard records a vehicle entry by selecting a green box, records an exit by selecting a red box or by searching the plate number (top-right of the map), and sees every parked vehicle in the **Parked vehicles** tab. The map also has a **List** view with large slot buttons for phones.
- Slot colors: **green** available, **red** occupied, **blue** reserved for an event.
- Student assistants and faculty click a green box on the map, confirm, and set an estimated departure time to occupy it. Availability is re-checked on the server inside a locked database transaction.
- All slots belong to faculty, except 3 student motorcycle slots (MC-01 to MC-03). Students may only bring motorcycles inside the campus.
- Administrators manage events under **Event Parking**. Publishing notifies every approved student assistant and faculty member by email and in the notification bell, and the selected slots turn blue on the event day. Changes and cancellations send a new notice. On the event day a **reminder** goes out at the time set under **Settings → Event-day reminder time** (default 7:00 AM), once per event. If the server was asleep at that time, the reminder is sent as soon as it wakes, as long as the event has not ended. Every email is listed under **Email History**.
- A background task in the Django server expires reservations, releases finished events and sends event-day reminders every 20 seconds. `python manage.py process_parking_schedule` does the same for use with a scheduler.

### Registration: Gmail verification and mobile number
- Registration starts with the applicant's **Gmail address** (only `@gmail.com`). A 6-digit code is emailed to it, and the rest of the form opens only after the code is entered. Only then does the registration reach the administrator, who still checks the School ID. The review list marks the address as **Verified**.
- Codes expire after 10 minutes and allow 5 attempts. A new code can be requested once a minute, at most 5 per address and 10 per network per hour. `EMAIL_CODE_DAILY_LIMIT` (default 100) caps codes per 24 hours so the email quota still covers event notices.
- If the Gmail already has an account, the person sees the same "code sent" screen, and the email tells the owner to sign in or reset the password. The form never reveals who is registered. Gmail ignores periods, so `juan.dc@gmail.com` and `juandc@gmail.com` count as the same address.
- Codes are stored only as a keyed hash. Without an email provider configured, the code appears in the backend window.
- The **mobile number is optional** and must be a Philippine mobile number. It is stored as `+639XXXXXXXXX` and shown as `0917 123 4567`. Accounts created by an administrator are not limited to Gmail.

### Email delivery (Brevo)
Emails go through Brevo's HTTPS API. SMTP does not work on Render's free tier, which blocks outbound SMTP ports.
1. Create a free Brevo account (300 emails per day).
2. Under **Senders, Domains & Dedicated IPs → Senders**, add and verify the Gmail address you will send from.
3. Under **SMTP & API → API Keys**, create an API key.
4. In `backend/.env` (and in the Render environment variables), set `BREVO_API_KEY` and `DEFAULT_FROM_EMAIL=Campus Parking Management System <your-verified@gmail.com>`.
5. Test it with `python manage.py send_test_email you@example.com`.

Without a key, notices are only printed in the backend window and shown as "Console only". A Gmail sender works, but some messages may land in spam. A sender on your own domain, authenticated in Brevo (DKIM and DMARC), delivers best. Each event uses about two emails per member (the notice and the reminder), and every email counts toward the 300-per-day limit. Emails over the limit show as **Failed** in Email History and can be retried.

### Keeping reminders on time on Render's free tier
Render puts an idle free backend to sleep, which also pauses the reminder scheduler. To keep it on time, let an outside scheduler call the backend every 10 minutes:
1. Generate a secret: `python -c "import secrets; print(secrets.token_urlsafe(32))"`, and set it as `CRON_SECRET` in the Render environment.
2. On cron-job.org (free), create a job: URL `https://<your-backend>.onrender.com/api/cron/run/`, method POST, every 10 minutes, header `Authorization: Bearer <CRON_SECRET>`.
3. A successful run answers `{"ok": true, ...}`. Without `CRON_SECRET` the endpoint is turned off (404).

## Security

With `DJANGO_DEBUG` off (the default; only your local `.env` turns it on), the backend:
- redirects HTTP to HTTPS and sends HSTS, `nosniff`, `X-Frame-Options: DENY`, a Referrer-Policy and a Content-Security-Policy on every API response, with `Cache-Control: no-store` so personal data is not cached;
- refuses to start with the example `DJANGO_SECRET_KEY`;
- turns off Django's `/admin/` site (set `DJANGO_ADMIN_ENABLED=True` to keep it).

Sign-in protection: 30 attempts per minute per IP address, and an email address is locked for 15 minutes after 10 wrong passwords (whatever IP they come from). The client IP is read from `X-Forwarded-For` counting `TRUSTED_PROXY_COUNT` entries from the right, which visitors cannot forge. On Render this is 1 automatically. **After deploying, sign in and check Logs & Audit: your entry should show your real public IP** (search "what is my IP"). If it shows a private 10.x address, set `TRUSTED_PROXY_COUNT=2` on Render.

The website's security headers (Content-Security-Policy and others) are in `frontend/vercel.json`. Its `connect-src` allows any `*.onrender.com` backend; replace both `*.onrender.com` entries with your backend's exact host to tighten it.

### Privacy Notice (Data Privacy Act of 2012)
`/privacy` describes what the system collects and why. Registration requires agreeing to it; the time and the notice version (`PRIVACY_NOTICE_VERSION` in settings) are saved on the account. Set `PRIVACY_CONTROLLER` (the school's name) and `PRIVACY_CONTACT` (its Data Protection Officer) in the Render environment. When the notice changes, update the page and `PRIVACY_NOTICE_VERSION`.

## Installable app (PWA)
- The site installs as **CampusPark** on Android, iPhone/iPad and desktop. On Android and in Chrome/Edge, use **Install app** in the user menu or on the sign-in page. On iPhone, the same button shows the Share → Add to Home Screen steps. An app installed on iPhone keeps its own storage, so users sign in once more inside it.
- Only the app itself is cached (`vite-plugin-pwa`, `frontend/vite.config.ts`). Parking data (`/api`) and live updates (`/ws`) always come from the network, so the app never shows an outdated slot status. Without a connection it opens on the last signed-in account and says that live availability needs a connection.
- A new deployment shows "A new version of CampusPark is available" with a **Refresh** button, rather than reloading in the middle of someone's work. Open apps check for a new version every hour.
- Icons are generated from `public/favicon.svg` with `npx pwa-assets-generator` (settings in `pwa-assets.config.ts`).
- The service worker only runs in a production build. Test it with `npm run build && npx vite preview`, not `npm run dev`.

## Phone notifications (Web Push)
- Student assistants and faculty can turn on **Phone notifications** under **Account Settings** (one switch, per device). The dashboard invites them once. Admins and guards do not receive phone notifications.
- Pushed: event published, changed or cancelled, the event-day reminder, and parking session ending soon or ended. Gate entry and exit notices stay in the bell only, so plate numbers never show on a lock screen.
- Setup: run `python manage.py generate_vapid_keys` once, then put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address) in `backend/.env` and in the Render environment. Never change the keys afterwards: every device would have to turn notifications on again. Empty keys turn the feature off.
- iPhone and iPad: works only in the installed app (Add to Home Screen, iOS 16.4 or later). Android, Windows and macOS work in the browser as well.
- Signing out removes the device, so a shared phone never shows the previous user's notices. Devices that turn notifications off or uninstall the app are removed automatically.
- Works only in a production build: test with `npm run build && npx vite preview`.

## Accounts and verification
- Student assistants and faculty register with a photo of their DLL School ID. New accounts stay **Pending** until an administrator approves them under **User Management → ID Verification**. There is no limit on the number of Student Assistant accounts.
- Vehicle colors are chosen from a fixed list (`VEHICLE_COLORS` in `accounts/constants.py`, also served by `/api/meta/`). Older free-text colors are kept until the vehicle's color is changed.
- Student assistants and faculty raise parking concerns in person with the Admin / Security Guard at the guard house beside the parking area; there is no in-app report form. Incorrect parking records are corrected directly under **Transactions** (Cancel, with a required reason, or Release); every correction is kept in the audit trail. (Earlier User Reports and Record Reports features were removed: migration `0013_retire_user_reports` keeps the `parking_userreport` table and its rows in the database, unused; migration `0016_retire_record_reports` drops the empty incident report table.)
- The photo is stored privately and deleted after the decision. The decision itself stays on record.
- Accounts can be suspended, archived and restored. Administrative actions are kept in a permanent **Audit Trail** (under **Logs & Audit**, next to **Activity Logs**).
- `python manage.py reset_admin_password <email>` issues a one-time administrator password that must be changed at the next sign-in.

## Roles
- **Admin / Security Guard:** dashboard and analytics, manage spaces/areas/categories, users, vehicles, transactions (with search, sort, date filter and pagination; cancel an incorrect record with a reason). Also reports (daily/weekly/monthly/student/faculty, with CSV and print/PDF), activity logs and parking settings.
- **Student / Faculty:** read-only dashboard for their own category: totals, availability %, area breakdown, slot map, last-updated time, guidelines and their registered vehicle.

## Main API endpoints (`/api/…`)
`auth/login|refresh|logout|register|me|change-password|password-reset|password-reset/confirm`,
`users/` (+`toggle-active`, `stats`), `areas/`, `spaces/` (+`bulk-create`), `vehicles/` (+`lookup`, `mine`),
`transactions/` (+`entry`, `{id}/exit`, `{id}/cancel` with a required `reason`, `active`), `notifications/` (+`mark-all-read`),
`activity-logs/`, `dashboard/summary/`, `analytics/`, `reports/`, `settings/`, `meta/`.
