import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { webcrypto } from 'node:crypto';
import {
  parseRelayPackageText,
  isValidEmergencyReport,
  isValidRouteReport,
  isValidAcknowledgement,
  findNewRecords,
  MAX_PACKAGE_BYTES
} from '../relay-protocol.js';

const readFixture = name => readFileSync(resolve('test-packages', name), 'utf8');
const legacyText = readFixture('pelagos-relay-western-medical-emergency.json');
const ackText = readFixture('pelagos-relay-central-acknowledgement.json');
const uuid = 'd8917c22-4c5f-4d3e-8e91-2d3a5f7b9c10';

// Legacy v1 packages remain importable and preserve their single emergency.
const legacy = await parseRelayPackageText(legacyText, { cryptoProvider: webcrypto });
assert.equal(legacy.bundle.version, 1);
assert.equal(legacy.emergencies.length, 1);
assert.equal(legacy.routes.length, 0);
assert.equal(legacy.acknowledgements.length, 0);
assert.equal(legacy.rejected.emergencies, 0);
assert.equal(legacy.emergencies[0].id, uuid);

// v2 packages can carry an acknowledgement receipt without resending the report.
const v2 = await parseRelayPackageText(ackText, { cryptoProvider: webcrypto });
assert.equal(v2.bundle.version, 2);
assert.equal(v2.emergencies.length, 0);
assert.equal(v2.acknowledgements.length, 1);
assert.equal(v2.acknowledgements[0].acknowledgedByIslandId, 'central');
assert.equal(v2.acknowledgements[0].emergencyOriginIslandId, 'western');

// Malformed, unsupported, oversized, and incomplete packages fail before writes.
await assert.rejects(() => parseRelayPackageText('{nope'), /not valid JSON/);
await assert.rejects(() => parseRelayPackageText(JSON.stringify({ protocol: 'OTHER', version: 1, emergencyReports: [], routeReports: [] })), /not a supported/);
await assert.rejects(() => parseRelayPackageText(legacyText, { fileSize: MAX_PACKAGE_BYTES + 1 }), /5 MB/);
await assert.rejects(() => parseRelayPackageText(JSON.stringify({ protocol: 'PELAGOS-RELAY', version: 1, emergencyReports: [] })), /missing its report collections/);

// Invalid individual records are safely skipped and counted rather than crashing import.
const mixed = JSON.parse(legacyText);
mixed.emergencyReports.push({ id: 'broken', title: 'Bad row' });
const parsedMixed = await parseRelayPackageText(JSON.stringify(mixed), { cryptoProvider: webcrypto });
assert.equal(parsedMixed.emergencies.length, 1);
assert.equal(parsedMixed.rejected.emergencies, 1);
const routePackage = JSON.parse(legacyText);
routePackage.routeReports.push({
  id: 'e6f1d2c3-b4a5-4678-9abc-def012345678',
  routeId: 'west-central', status: 'CAUTION', notes: 'Cross-current reported near the channel.',
  reportedBy: 'Westport Harbor Authority', originIsland: 'western',
  reportedAt: '2026-12-01T08:00:00.000Z', syncState: 'PENDING', sourceNodeId: 'VES-WEST-01'
});
const parsedRoute = await parseRelayPackageText(JSON.stringify(routePackage), { cryptoProvider: webcrypto });
assert.equal(parsedRoute.routes.length, 1);
assert.equal(parsedRoute.rejected.routes, 0);

// Checksum validation detects modification after a package was exported.
const payload = JSON.parse(legacyText);
payload.checksum = undefined;
delete payload.checksum;
const digest = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
const checksum = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
const checksummed = { ...payload, checksum: { algorithm: 'SHA-256', value: checksum } };
const checked = await parseRelayPackageText(JSON.stringify(checksummed), { cryptoProvider: webcrypto });
assert.equal(checked.checksum.verified, true);
const tampered = structuredClone(checksummed);
tampered.emergencyReports[0].title = 'Modified after export';
await assert.rejects(() => parseRelayPackageText(JSON.stringify(tampered), { cryptoProvider: webcrypto }), /checksum mismatch/);

// Record validation and duplicate suppression are independently testable.
assert.equal(isValidEmergencyReport(legacy.emergencies[0]), true);
assert.equal(isValidEmergencyReport({ id: 'bad' }), false);
assert.equal(isValidRouteReport({ id: 'bad' }), false);
assert.equal(isValidAcknowledgement(v2.acknowledgements[0]), true);
assert.equal(isValidAcknowledgement({ id: 'bad' }), false);
const incoming = [{ id: 'a' }, { id: 'b' }, { id: 'a' }, { id: 'c' }];
const deduped = findNewRecords(new Set(['a']), incoming);
assert.deepEqual(deduped.additions.map(item => item.id), ['b', 'c']);
assert.equal(deduped.duplicates, 2);

console.log('Relay protocol tests passed: v1/v2, validation, rejected records, size guard, SHA-256 integrity, and duplicate handling.');
