# Offline Sync Strategy

Goal: every field operation works with zero connectivity; changes converge automatically later.

## Model
* Every syncable row has a **client-generated UUID** primary key – devices never wait for the server to
  create records, and IDs never collide.
* Server tables carry `seq` (global `change_seq` bumped by a trigger on every insert/update) and
  `client_updated_at` (device clock at last edit).
* Device keeps a **cursor** (last `seq` it has seen) and an **outbox** (rows with `dirty = 1`).

## Protocol – `POST /api/sync`
Request: `{ "cursor": "123", "changes": { "tickets": [...], "readings": [...] } }`
Response: `{ "cursor": "456", "hasMore": false, "applied": {...}, "rejected": [...], "changes": { table: [rows] } }`

1. **Push** the outbox first (in one DB transaction on the server).
2. **Pull** every row with `seq > cursor` for all tables (reference data included).
3. Device marks pushed rows clean, upserts pulled rows, stores the new cursor. If `hasMore`, loop.

## Conflict rules (conflict-free by construction where possible)
| Table kind | Rule |
|---|---|
| Append-only (`readings`, `ticket_events`, `media_attachments`) | Insert-if-absent. Two devices can never conflict. |
| Mutable (`tickets`, `preventive_checklists`, `checklist_items`) | Row-level last-writer-wins on `client_updated_at`; losers are returned in `rejected` and the server version arrives in the pull. Ownership checked server-side. |
| Workflow (`spare_part_requests`) | Device may only **create** (status forced to `requested`). Approvals/issue happen online via REST, so approvals can never be forged offline. |
| Server-owned fields (`due_at`, `number`, stock quantities) | Ignored from the device, always computed by the server. |
| Reference data (sites, equipment, templates, parts, users-lite) | Pull only. |

Clock skew: devices send `client_updated_at`; the server clamps values more than 5 min in the future to `now()`.

## Media
Metadata rows sync like any other table. Binary upload is a separate resumable-friendly step:
`PUT /api/media/:id/file` (multipart). The Room row has `uploaded = 0` until it succeeds; WorkManager retries
with exponential back-off on unmetered/connected networks. Server stores to local disk or S3-compatible storage.

## Triggers on device
* Auto: WorkManager periodic job (15 min, `NetworkType.CONNECTED`) + one-shot job after each local write.
* Manual: "Sync now" button on dashboard (shows pending count and last sync time).
* Push notifications (FCM) wake the app to pull new critical tickets; SLA warnings are also raised locally from
  `due_at` by an alarm so they work offline.
