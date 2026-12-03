import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixture = name => JSON.parse(readFileSync(resolve('test-packages', name), 'utf8'));
const uuidPattern = /^[0-9a-f-]{36}$/i;

const legacy = fixture('pelagos-relay-western-medical-emergency.json');
assert.equal(legacy.protocol, 'PELAGOS-RELAY');
assert.equal(legacy.version, 1, 'the legacy fixture must continue to exercise v1 compatibility');
assert.ok(Array.isArray(legacy.emergencyReports));
assert.ok(Array.isArray(legacy.routeReports));
assert.equal(legacy.emergencyReports.length, 1);
assert.match(legacy.emergencyReports[0].id, uuidPattern);

const acknowledgement = fixture('pelagos-relay-central-acknowledgement.json');
assert.equal(acknowledgement.protocol, 'PELAGOS-RELAY');
assert.equal(acknowledgement.version, 2);
assert.ok(Array.isArray(acknowledgement.acknowledgements));
assert.equal(acknowledgement.acknowledgements.length, 1);
const receipt = acknowledgement.acknowledgements[0];
assert.match(receipt.id, uuidPattern);
assert.match(receipt.emergencyId, uuidPattern);
assert.equal(receipt.emergencyOriginIslandId, 'western');
assert.equal(receipt.acknowledgedByIslandId, 'central');
assert.notEqual(receipt.emergencyOriginIslandId, receipt.acknowledgedByIslandId);
assert.ok(Number.isFinite(Date.parse(receipt.acknowledgedAt)));

console.log('Relay fixture tests passed: v1 compatibility and v2 acknowledgement receipt.');
