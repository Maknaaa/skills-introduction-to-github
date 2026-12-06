# SolarGuard – Android app (Kotlin + Jetpack Compose)

Minimum Android 10 (API 29). Offline-first: **every screen reads from Room** and every write goes to Room with
`dirty = 1`; `SyncWorker` pushes/pulls when a connection exists (see `../docs/SYNC.md`).

> **Status:** source is complete for the main flows but was **not compiled or run** where it was written (no Android
> SDK available). Expect to fix a few compile-level details when you first open it in Android Studio.

## Open & run
1. Android Studio Koala+ → *Open* → `android/`.
2. Add Firebase `app/google-services.json` (push) or remove the Firebase dependency + `PushService` if not using FCM yet.
3. Set the API URL: debug builds use `http://10.0.2.2:4000/api/` (emulator → your machine); release uses
   `API_BASE_URL` in `app/build.gradle.kts` (**HTTPS only** – cleartext is disabled in the manifest; for debug on
   a real device use HTTPS or add a debug-only network security config).
4. Run the backend (see root README) and sign in with `tech1@eis.example` / `Passw0rd!`. The first login needs a
   connection; afterwards the app works fully offline and unlocks with biometrics.

## Structure
```
app/src/main/java/org/eis/solarguard/
  SolarGuardApp.kt        app singleton, schedules periodic sync
  data/Entities.kt        Room entities (tickets, checklists, readings, requests, media, events...)
  data/Db.kt              DAOs + database (+ SQLCipher note)
  data/Sla.kt             offline SLA countdown/status (mirror of server engine)
  data/Api.kt             Retrofit API, EncryptedSharedPreferences session
  sync/SyncEngine.kt      push outbox -> pull cursor -> media upload
  sync/SyncWorker.kt      WorkManager (periodic + on-write + manual), local SLA alerts, FCM service
  ui/MainActivity.kt      navigation shell, biometric unlock
  ui/Screens.kt           Login, Dashboard, Tickets, New/Close ticket (RCA), Checklist, Parts request, Readings
  ui/Capture.kt           geo-tagged + timestamped photo capture, signature pad
res/values, res/values-ar EN/AR strings (RTL via android:supportsRtl)
```

## Feature coverage
| Requirement | Where |
|---|---|
| Login + biometric | `LoginScreen`, `MainActivity.promptBiometric` |
| Dashboard (my tickets, today's PM, critical alerts) | `DashboardScreen` |
| Ticket list filter by status/priority/site | `TicketListScreen` |
| Create / view / close corrective ticket with RCA | `NewTicketScreen`, `TicketDetailScreen` |
| Dynamic preventive checklist | `ChecklistScreen` (items generated from templates on the server) |
| Photo + geo-tag + timestamp | `PhotoCapture` |
| Spare-part request | `PartsScreen` |
| Digital signature | `SignaturePad` |
| Offline queue + manual/auto sync | dashboard pending counter + **Sync now**, `SyncWorker` |
| Push + SLA warnings | `PushService` (FCM), `SlaAlerts` (local, offline-safe) |
| English + Arabic, RTL | `values/`, `values-ar/`, `supportsRtl=true` |
| Outdoor readability | high-contrast palette, 18sp text, ≥56 dp touch targets (`Theme.kt`) |

## Encrypted local storage
* Tokens: `EncryptedSharedPreferences` (Keystore-backed AES-256).
* Media: app-private `filesDir/media`.
* Database: app-private by default. For full at-rest DB encryption add `net.zetetic:sqlcipher-android`, derive/store a
  random passphrase in the Keystore and pass `SupportOpenHelperFactory(passphrase)` to `Room.databaseBuilder` in `Db.kt`.
