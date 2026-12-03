# PELAGOS RELAY

**When the network disappears, the island network doesn't.**

PELAGOS RELAY is an offline-first emergency coordination PWA for the fictional Republic of Vespera. It is designed around unreliable internet, dangerous monsoon travel, limited infrastructure, and three local time zones.

## What works in this prototype

- **Offline-first PWA shell:** a Service Worker caches the app shell and its JavaScript modules after the first successful load.
- **Emergency Beacon:** create local emergency reports. Reports are stored in IndexedDB before any optional server communication.
- **Monsoon Route Intelligence:** publish route updates as OPEN, CAUTION, or CLOSED. A report older than 30 minutes is displayed as UNKNOWN, never as safe.
- **Ferry Data Relay:** export a portable, versioned JSON package and import it on another island node/device. UUIDs prevent duplicate records. SHA-256 integrity is verified when the browser supports Web Crypto.
- **Two-way acknowledgement:** a receiving island can acknowledge an emergency. Its receipt can be exported in the next ferry package and returned to the originating island.
- **Three time zones:** event timestamps are stored in UTC and displayed using the selected island's UTC+3, UTC+4, or UTC+5 offset.
- **Optional central sync integration:** frontend support and Laravel integration files are included for emergency and route records when a Sanctum-protected API is deployed.
- **DevOps foundation:** Docker image, Docker Compose, Nginx configuration, and GitHub Actions CI checks.

## Important prototype boundaries

This is a functional hackathon prototype, not an operational emergency service. The implemented ferry transport is **manual JSON file export/import**. The island selector uses separate IndexedDB stores to simulate multiple nodes in one browser; use two physical devices or separate browser profiles for a device-to-device demonstration. Direct Bluetooth, QR transfer, ferry telemetry, weather forecasting, end-to-end encryption, production identity/authorization, and hardware power management are not implemented. The Laravel files are integration code and require deployment before central sync can be used. Do not use this prototype for real-world navigation or emergency response.

## Run locally

Use `localhost` or HTTPS. Service Workers are restricted on ordinary `file://` pages.

### Option A — Node.js (no npm dependencies)

Install Node.js 20 or later, then from the project folder run:

```bash
npm run serve
```

Open <http://localhost:4173>.

### Option B — VS Code Live Server

Open `index.html` in VS Code and choose **Open with Live Server**. Use its localhost URL.

### Option C — Docker

If Docker is installed:

```bash
docker compose up --build -d
```

Open <http://localhost:8080>.

### Option D — Python

```bash
python -m http.server 8000
```

Open <http://localhost:8000>.

## Run checks

No third-party Node packages are required.

```bash
npm run check
npm test
```

`npm run check` validates the JavaScript syntax and PWA manifest. `npm test` checks v1/v2 package compatibility, valid/invalid records, malformed packages, size limits, SHA-256 tamper detection, and duplicate suppression. See [EVIDENCE.md](EVIDENCE.md) for the manual browser acceptance checklist.

## Recommended demonstration flow

1. Open the app once while online and allow the Service Worker to install.
2. Select **Western Isles** and enable the app's OFFLINE simulation. For a true offline check, also use browser DevTools → Network → Offline.
3. Create a **Critical / Medical** emergency. Confirm it is saved locally and marked as pending relay.
4. Open **Route Intelligence**. The seeded 48-minute-old route report should appear as `UNKNOWN` because it exceeds the 30-minute freshness threshold.
5. Open **Ferry Data Relay** and export a JSON package.
6. Switch to **Central Isles** (single-browser demonstration) or use a second browser profile/device. Import the package and confirm the emergency appears with its original Western Isles origin.
7. Import the same package again. It should add zero new records and report the duplicates skipped.
8. On Central Isles, acknowledge the emergency. Export another package, return to Western Isles, and import the return package. The original emergency should show `ACK BY CENTRAL`.
9. Show UTC+3 / UTC+4 / UTC+5 local time display.

For a real ferry-transfer demonstration, move the exported JSON file between two devices (for example, through local file transfer). Do not imply the app itself is using Bluetooth unless you implement and test that transport.

## Optional Laravel central API

The frontend posts pending emergency and route records to:

```text
POST {API_BASE_URL}/api/v1/relay/sync
Authorization: Bearer {SANCTUM_TOKEN}
Content-Type: application/json
```

Integration files are in `backend/laravel/`:

- `RelaySyncController.php`
- `2026_11_30_000001_create_pelagos_relay_tables.php`
- `api-routes-snippet.php`

In an existing Laravel application:

1. Copy the controller to `app/Http/Controllers/Api/RelaySyncController.php`.
2. Copy the migration into `database/migrations/`.
3. Add the route from `api-routes-snippet.php` to `routes/api.php`.
4. Configure Laravel Sanctum and create a token for a trusted test account.
5. Run `php artisan migrate`.
6. Deploy the PWA and API under HTTPS, then configure the API URL and bearer token in **System settings**.

The endpoint uses `insertOrIgnore` with UUID primary keys so retries are idempotent. The prototype returns up to 500 emergency records and 1,000 route reports per sync. A production implementation still needs cursor pagination, per-island authorization, audit logging, token rotation, rate-limit/security review, and a defined acknowledgement-sync workflow. The optional endpoint has not been deployed as part of this repository.

## Repository map

```text
pelagos-relay/
├── index.html
├── styles.css
├── app.js
├── db.js
├── relay-protocol.js
├── sw.js
├── manifest.webmanifest
├── serve.mjs
├── backend/laravel/
├── tests/
├── test-packages/
├── .github/workflows/ci.yml
├── Dockerfile
├── docker-compose.yml
├── SUBMISSION_WRITEUP.md
├── DEMO_SCRIPT.md
└── EVIDENCE.md
```

## Responsible use and security notes

- Route reports must be supplied by authorized local operators; the prototype does not verify operator identity.
- Acknowledgement means a receiving node recorded the report. It does not mean responders accepted a dispatch or that aid arrived.
- The optional API token is stored in this browser's IndexedDB in the prototype. Use only a trusted test device; do not use production credentials.
- Relay checksums detect accidental corruption or modification but are not digital signatures and do not authenticate the sender.
- The system is not a substitute for official emergency services, professional weather/sea-safety guidance, or navigation systems.

## Submission materials

- [Devpost project description](SUBMISSION_WRITEUP.md)
- [3-minute demo script](DEMO_SCRIPT.md)
- [Verification evidence and manual test checklist](EVIDENCE.md)

Before submitting, add the public repository and video links to the Devpost description. A public live deployment is optional.

## Acknowledgements

AI assistance (ChatGPT) was used for brainstorming, implementation guidance, debugging support, code-review suggestions, and documentation drafting. The participant is responsible for reviewing, testing, and submitting the final project. The application uses browser-native Web APIs and does not require a third-party JavaScript runtime dependency.

## License

MIT — see [LICENSE](LICENSE).
