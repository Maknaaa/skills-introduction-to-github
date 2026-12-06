# EIS SolarGuard O&M Platform

Offline-first **field service management + remote monitoring + reporting** for hybrid PV + LiFePO4 battery
systems in Sudan – built to deliver the UNICEF Sudan *Long-Term O&M services for solar power systems and supply
of critical spare parts* ToR (RFPS LRPS-2026-9207540).

| Part | Path | Status |
|---|---|---|
| Architecture & sync docs | [`docs/`](docs) | ✔ |
| PostgreSQL schema | [`db/schema.sql`](db/schema.sql) | ✔ applied & tested |
| Backend API (Node/Express, JWT + RBAC, SLA engine, sync, PDF/Excel reports) | [`backend/`](backend) | ✔ run & tested |
| Web dashboard (React + Tailwind, EN/AR + RTL) | [`web/`](web) | ✔ run & tested |
| Android app (Kotlin + Jetpack Compose, Room, WorkManager) | [`android/`](android) | ⚠ source complete, **not compiled yet** (see `android/README.md`) |

Start with [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/SYNC.md`](docs/SYNC.md).

## How the ToR maps to the system

| ToR requirement | Implementation |
|---|---|
| Corrective SLA – Critical 6 h, High 24 h, Medium 2 working days, Low 3 working days | `backend/src/sla.js` (server-authoritative `due_at`, working days skip Fri/Sat), mirrored offline in `android/.../data/Sla.kt` |
| Preventive maintenance, standardized checklist countersigned by facility focal point | `checklist_templates` → `preventive_checklists`/`checklist_items`, signature pad on Android |
| Root-cause analysis for faults | Required on ticket close (API + web + app) |
| Monitoring: generation, battery SoC/SoH, alarms; future remote platform | `readings` (manual now), `POST /api/integrations/readings` placeholder |
| Spare parts stock, low-stock, UNICEF review before replacement, consumption report | `spare_parts`, request → manager → UNICEF → issue workflow, `stock_transactions` linked to tickets |
| Deliverables: Monthly Progress Report (5th working day), Incident report (5 working days) | `/api/reports/monthly`, `/api/reports/incident/:ticketId` (PDF + Excel), due dates tracked |
| KPIs: availability ≥98 %, PM completion 100 %, response ≥98 %, resolution ≥98 %, fill rate ≥98 %, reporting timeliness 100 % | `backend/src/kpi.js`, KPI cards on the dashboard |
| Seed sites | All 13 ToR sites with GPS + system sizes, indicative spare-parts list (Annex C) |

## Quick start (backend + web)

Requirements: Node 20+/22, PostgreSQL 14+, Redis 6+ (Redis is optional).

```bash
# 1. Infrastructure (any Postgres/Redis works – these are throw-away dev containers)
docker run -d --name sg-db -e POSTGRES_USER=solarguard -e POSTGRES_PASSWORD=solarguard -e POSTGRES_DB=solarguard -p 5432:5432 postgres:16-alpine
docker run -d --name sg-redis -p 6379:6379 redis:7-alpine

# 2. API
cd backend
cp .env.example .env          # edit secrets – see "Environment variables"
npm install
set -a; source .env; set +a   # or use your process manager's env support
npm run dev                   # applies db/schema.sql, seeds demo data when the DB is empty
# npm test                    # SLA unit tests

# 3. Web dashboard (new terminal)
cd web
npm install
npm run dev                   # http://localhost:5173  (proxies /api -> localhost:4000; override with API_TARGET)
```

### Demo accounts (password `Passw0rd!`, change immediately in production)

| Role | Email |
|---|---|
| EIS Admin | `admin@eis.example` |
| Contract / Project Manager | `manager@eis.example` |
| Field Technician | `tech1@eis.example`, `tech2@eis.example` |
| Storekeeper | `store@eis.example` |
| UNICEF Viewer / Approver | `unicef@eis.example` |

Set `SEED_ON_EMPTY=false` in production; create real users in **Users** (admin) instead.

## Environment variables

See [`backend/.env.example`](backend/.env.example).

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Login throttling + KPI cache (API works without it) |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | **Required, long random values.** Access token 12 h, refresh 30 d |
| `CORS_ORIGIN` | Comma-separated allowed web origins |
| `SEED_ON_EMPTY` | `true` loads the demo data when `users` is empty |
| `INTEGRATION_API_KEY` | Key for the inverter/BMS ingestion placeholder |
| `UPLOAD_DIR` | Local media storage (default `./uploads`) |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Set `S3_BUCKET` to store media in S3-compatible storage (AWS, MinIO, Wasabi, R2) instead of disk |

Web: `API_TARGET` (dev proxy target). Android: `API_BASE_URL` in `android/app/build.gradle.kts`.

## API overview (all under `/api`, JWT bearer unless noted)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` |
| Users (admin) | `GET/POST /users`, `PATCH /users/:id` |
| Sites & equipment | `GET/POST/PATCH /sites`, `GET/POST/PATCH /equipment` |
| Tickets | `GET /tickets?status&priority&site_id&mine`, `GET /tickets/:id` (audit trail, media, parts), `POST /tickets`, `/:id/assign`, `/:id/start`, `/:id/comment`, `/:id/close` (RCA required) |
| Checklists | `GET /checklists`, `GET /checklists/templates`, `GET /checklists/:id`, `POST /checklists` (schedule) |
| Monitoring | `GET/POST /readings`, `GET /readings/series/:siteId`, `POST /integrations/readings` (API key) |
| Spare parts | `GET /parts`, `GET /parts/low-stock`, `POST /parts/:id/stock`, `GET /parts/transactions` |
| Part requests | `GET/POST /part-requests`, `/:id/manager-review`, `/:id/unicef-review`, `/:id/issue` |
| Media | `POST /media` (metadata), `PUT /media/:id/file` (binary), `GET /media/:id/file` |
| Dashboard & KPIs | `GET /dashboard/overview`, `GET /dashboard/kpis?month=YYYY-MM` |
| Reports | `GET /reports/monthly?month=&format=pdf|xlsx`, `/reports/incident/:ticketId`, `/reports/stock`, `/reports/kpi`, `GET /reports` (history) |
| Sync | `POST /sync` (see [`docs/SYNC.md`](docs/SYNC.md)) |

## Security notes

* Terminate **HTTPS** at a reverse proxy (nginx/Caddy) in front of the API; never expose it over plain HTTP.
* Passwords are bcrypt-hashed; login is throttled per account via Redis; Helmet headers are on.
* RBAC is enforced server-side on every route (`requireRole`), including the parts-approval chain: a manager
  cannot give the UNICEF approval, and only the storekeeper can issue stock.
* Offline devices cannot forge workflow: SLA due dates, request status and stock are computed/owned by the server.
* Change all demo passwords and secrets before go-live. Back up the PostgreSQL volume and the media store.

## Known limitations / next steps

* Android app has not been built or run in this environment (no Android SDK) – open `android/` in Android Studio,
  add `google-services.json`, and fix any compile issues; notes in `android/README.md`.
* Server-side FCM sending of push notifications is not wired (the app side and the SLA local alarms are).
  Add `firebase-admin` and send on critical ticket creation.
* Video capture uses the same metadata/upload path as photos; the capture UI currently covers photos and signatures.
* Availability KPI is derived from critical-ticket downtime; connect real inverter uptime via the integration endpoint
  when a monitoring platform is commissioned.
