# EIS SolarGuard O&M Platform – Architecture

Offline-first field service management, remote monitoring and reporting for hybrid PV + LiFePO4 systems
under the UNICEF Sudan Long-Term O&M contract (LRPS-2026-9207540).

## 1. Components

```
 Android app (Kotlin/Compose)            Web dashboard (React + Tailwind)
 Room (SQLite) + WorkManager sync        Vite SPA, EN/AR, RTL
            \                                   /
             \---- HTTPS + JWT (REST /api) ----/
                          |
                 Backend API (Node 22 / Express)
        auth · RBAC · SLA engine · sync · reports · KPIs
              |                 |                 |
        PostgreSQL 16        Redis 7        Object storage
   (system of record,   (login throttle,   (local disk or any
    audit, seq cursor)   KPI cache)         S3-compatible)
```

| Layer | Choice | Why |
|---|---|---|
| Mobile | Kotlin, Jetpack Compose, Room, WorkManager, Retrofit, Biometric, FusedLocation | Native offline storage + background sync, minSdk 29 (Android 10) |
| API | Express (ESM), `pg`, `jsonwebtoken`, `bcryptjs`, `pdfkit`, `exceljs` | Small, easy to audit, runs on cheap hosting |
| DB | PostgreSQL | Relational integrity for tickets/stock, `jsonb` for dynamic checklists |
| Cache | Redis (optional – the API degrades gracefully) | Brute-force throttling, KPI cache |
| Web | React 18 + Vite + Tailwind + Recharts | Fast and light |

## 2. Roles and permissions (RBAC)

| Capability | Technician | Storekeeper | Manager | Admin | UNICEF |
|---|:-:|:-:|:-:|:-:|:-:|
| View sites / tickets | own sites/all* | ✔ | ✔ | ✔ | ✔ (read) |
| Create / update / close ticket | ✔ | – | ✔ | ✔ | – |
| Assign ticket | – | – | ✔ | ✔ | – |
| Fill preventive checklists, readings, media | ✔ | – | ✔ | ✔ | – |
| Request spare part | ✔ | – | ✔ | ✔ | – |
| Manager review of request | – | – | ✔ | ✔ | – |
| UNICEF approval of request | – | – | – | – | ✔ |
| Issue stock / adjust stock | – | ✔ | – | ✔ | – |
| Generate reports, view KPIs | – | ✔ (stock) | ✔ | ✔ | ✔ |
| Manage users, sites, equipment | – | – | sites/equipment | ✔ | – |

\*Technicians can read all tickets (needed for hand-over between states) but only modify tickets they reported or are assigned to.

## 3. Ticket & SLA engine (ToR "KPI matrix")

| Priority | Target | Notes |
|---|---|---|
| Critical | 6 h | total system power loss |
| High | 24 h | major component fault |
| Medium | 2 working days | partial fault |
| Low | 3 working days | routine defect |

* Working days skip Friday and Saturday (Sudan weekend).
* `due_at` is computed **server side** when a ticket is first stored; a device cannot extend its own SLA.
* Status is derived: `on_time` (<75 % of window used), `at_risk` (≥75 %), `breached` (past `due_at`);
  closed tickets report `met`/`breached` by comparing `closed_at` to `due_at`.
* Closing requires root-cause category, root-cause text and corrective action.
* Every state change writes an immutable row in `ticket_events` (who, what, when, JSON detail).

## 4. Spare-parts workflow

`requested → manager_approved → unicef_approved → issued` (or `rejected` at either review).
Issuing creates an `out` row in `stock_transactions`, decrements `spare_parts.qty` atomically and links the
consumption to the ticket. `stock_ok` captures whether stock covered the request at request time
(used for the **Spare Parts Fill Rate** KPI). Low-stock = `qty <= min_qty` (min levels follow ToR Annex C
guidance).

## 5. KPIs (formulas)

| KPI | Target | Formula |
|---|---|---|
| System availability | ≥98 % | `1 − Σ critical-ticket downtime / (period hours × active sites)` |
| Preventive completion | 100 % | completed-in-window / scheduled-in-period |
| Response compliance | ≥98 % | tickets with `first_response_at ≤ due_at` / tickets |
| Resolution compliance | ≥98 % | tickets closed `≤ due_at` / closed tickets |
| Spare-parts fill rate | ≥98 % | requests with `stock_ok` / requests |
| Reporting timeliness | 100 % | reports generated `≤ due_at` / reports with a due date |

## 6. Reports

* Monthly Progress Report (PDF + Excel) – preventive maintenance, service calls, inventory/consumption,
  incident log, equipment condition (due 5th working day of the month).
* Incident / Troubleshooting Report (PDF, due 5 working days after repair).
* KPI Dashboard report (PDF/Excel), Spare Parts Stock Report (PDF/Excel).
* Each generation is recorded in `reports` for the timeliness KPI.

## 7. Security

HTTPS terminated at the reverse proxy; JWT access token (12 h) + refresh token (30 d, used for biometric
re-login); bcrypt password hashes; Redis login throttling; Helmet headers; parameterised SQL only;
Android: Room data lives in app-private storage, tokens in `EncryptedSharedPreferences`
(Keystore-backed); SQLCipher can be dropped in for full-DB encryption (see `android/README.md`).

## 8. Monitoring module

Technicians record manual readings (energy kWh, SoC, SoH, PV/load kW, alarms). `readings.source`
distinguishes `manual` from future `api` readings. `POST /api/integrations/readings` is the documented
placeholder ingestion endpoint (API-key protected) for inverter/BMS platforms.

## 9. Sync

See [SYNC.md](./SYNC.md).
