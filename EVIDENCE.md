# PELAGOS RELAY — Verification evidence

**Automated checks last run:** 1 December 2026.

## Automated checks

Run from the project root:

```bash
npm run check
npm test
```

Expected successful output includes:

```text
Relay fixture tests passed: v1 compatibility and v2 acknowledgement receipt.
Relay protocol tests passed: v1/v2, validation, rejected records, size guard, SHA-256 integrity, and duplicate handling.
```

The checks verify JavaScript syntax for the application/database/protocol/service-worker/server modules, parse the PWA manifest, test the relay protocol with local JSON fixtures, and smoke-test the local static server (homepage, ES-module MIME type, and path traversal guard). The three Laravel PHP integration files also passed `php -l` syntax checks.

## Manual browser acceptance test

Complete this checklist in Chrome or Edge using `http://localhost` or HTTPS. Service Workers are not available on ordinary `file://` pages.

- [ ] First online load completes and the Service Worker installs.
- [ ] Refresh with the browser Network panel set to Offline; the app shell still opens.
- [ ] Create a Critical / Medical emergency while offline; it appears in Emergency Beacon.
- [ ] On Western Isles, export a JSON package.
- [ ] Switch to Central Isles and import it; the emergency appears with Western Isles as its origin.
- [ ] Import the same package again; the app reports zero new records and identifies the duplicate.
- [ ] Acknowledge the emergency on Central Isles.
- [ ] Export from Central Isles, return to Western Isles, and import the return package.
- [ ] The original emergency shows ACK BY CENTRAL.
- [ ] Open Route Intelligence; the seeded 48-minute-old route report is UNKNOWN.
- [ ] Check the island clock offsets: Western UTC+3, Central UTC+4, Eastern UTC+5.

## Evidence capture for Devpost

Capture screenshots or short screen-recording clips of: (1) offline emergency saved, (2) the stale route marked UNKNOWN, (3) first ferry import and repeat import duplicate handling, and (4) acknowledgement returned to the originating island. Do not publish real personal or sensitive information.

## Scope boundary

The source-level checks, PHP syntax checks, and static-server smoke test were run in the development environment. GitHub Actions is configured but will only run after the repository is pushed to GitHub. Browser-driven end-to-end interaction could not be completed in that environment; finish the manual acceptance checklist on the target Windows/Chrome setup before recording the final demo.


Automated checks are not a substitute for the manual browser acceptance test above. Do not state that browser end-to-end testing, a public deployment, or live Laravel synchronization has been completed until you have run and verified those items yourself.
