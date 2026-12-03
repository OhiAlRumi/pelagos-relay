/**
 * PELAGOS RELAY portable package protocol.
 * Kept independent of IndexedDB and the DOM so it can be tested with Node.js.
 */
export const MAX_PACKAGE_BYTES = 5 * 1024 * 1024;
export const SUPPORTED_VERSIONS = Object.freeze([1, 2]);

const ISLAND_IDS = new Set(['western', 'central', 'eastern']);
const ROUTE_IDS = new Set(['west-central', 'central-east', 'west-east', 'east-south']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES = new Set(['MEDICAL', 'FIRE', 'FOOD_WATER', 'MISSING_PERSON', 'NATURAL_DISASTER', 'OTHER']);
const PRIORITIES = new Set(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
const EMERGENCY_STATUSES = new Set(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']);
const ROUTE_STATUSES = new Set(['OPEN', 'CAUTION', 'CLOSED']);

const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validUuid = value => typeof value === 'string' && UUID_PATTERN.test(value);

export function isValidEmergencyReport(report) {
  return Boolean(
    report && typeof report === 'object' && !Array.isArray(report) &&
    validUuid(report.id) && ISLAND_IDS.has(report.islandId) &&
    CATEGORIES.has(report.category) && PRIORITIES.has(report.priority) &&
    EMERGENCY_STATUSES.has(report.status) &&
    typeof report.title === 'string' && report.title.trim().length > 0 && report.title.length <= 90 &&
    validDate(report.createdAt) &&
    (report.updatedAt == null || validDate(report.updatedAt)) &&
    (report.description == null || (typeof report.description === 'string' && report.description.length <= 700)) &&
    (report.reporter == null || (typeof report.reporter === 'string' && report.reporter.length <= 60))
  );
}

export function isValidRouteReport(report) {
  return Boolean(
    report && typeof report === 'object' && !Array.isArray(report) &&
    validUuid(report.id) && ROUTE_IDS.has(report.routeId) &&
    ROUTE_STATUSES.has(report.status) && validDate(report.reportedAt) &&
    ISLAND_IDS.has(report.originIsland) &&
    typeof report.reportedBy === 'string' && report.reportedBy.trim().length > 0 && report.reportedBy.length <= 60 &&
    (report.notes == null || (typeof report.notes === 'string' && report.notes.length <= 300))
  );
}

export function isValidAcknowledgement(ack) {
  return Boolean(
    ack && typeof ack === 'object' && !Array.isArray(ack) &&
    validUuid(ack.id) && validUuid(ack.emergencyId) &&
    ISLAND_IDS.has(ack.acknowledgedByIslandId) && ISLAND_IDS.has(ack.emergencyOriginIslandId) &&
    ack.acknowledgedByIslandId !== ack.emergencyOriginIslandId &&
    validDate(ack.acknowledgedAt) &&
    typeof ack.acknowledgedBy === 'string' && ack.acknowledgedBy.trim().length > 0 && ack.acknowledgedBy.length <= 80
  );
}

async function verifyChecksum(bundle, cryptoProvider) {
  if (bundle.checksum == null) return { verified: false, present: false };
  if (typeof bundle.checksum !== 'object' || bundle.checksum.algorithm !== 'SHA-256' ||
      typeof bundle.checksum.value !== 'string' || !/^[0-9a-f]{64}$/i.test(bundle.checksum.value)) {
    throw new Error('Package checksum is malformed or uses an unsupported algorithm.');
  }
  if (!cryptoProvider?.subtle) return { verified: false, present: true };

  const { checksum, ...payload } = bundle;
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await cryptoProvider.subtle.digest('SHA-256', bytes);
  const actual = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (actual.toLowerCase() !== bundle.checksum.value.toLowerCase()) {
    throw new Error('Package checksum mismatch. The file may be damaged or modified.');
  }
  return { verified: true, present: true };
}

/** Parse and validate a package before any local database writes occur. */
export async function parseRelayPackageText(text, options = {}) {
  const fileSize = Number.isFinite(options.fileSize) ? options.fileSize : new TextEncoder().encode(String(text ?? '')).length;
  if (fileSize > MAX_PACKAGE_BYTES) throw new Error('Package is larger than the 5 MB prototype limit.');
  if (typeof text !== 'string' || text.length === 0) throw new Error('The selected package is empty.');

  let bundle;
  try {
    bundle = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON. Please choose a PELAGOS relay .json package.');
  }
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    throw new Error('The JSON package must contain a PELAGOS package object.');
  }
  if (bundle.protocol !== 'PELAGOS-RELAY' || !SUPPORTED_VERSIONS.includes(bundle.version)) {
    throw new Error('This is not a supported PELAGOS RELAY package (v1 or v2).');
  }
  if (!Array.isArray(bundle.emergencyReports) || !Array.isArray(bundle.routeReports)) {
    throw new Error('Package is missing its report collections.');
  }
  if (bundle.emergencyReports.length > 5000 || bundle.routeReports.length > 5000 ||
      (Array.isArray(bundle.acknowledgements) && bundle.acknowledgements.length > 5000)) {
    throw new Error('Package contains too many records for this prototype.');
  }
  if (bundle.originIslandId != null && !ISLAND_IDS.has(bundle.originIslandId)) {
    throw new Error('Package origin island is not recognized.');
  }

  const checksum = await verifyChecksum(bundle, options.cryptoProvider ?? globalThis.crypto);
  const acknowledgementRecords = Array.isArray(bundle.acknowledgements) ? bundle.acknowledgements : [];
  const emergencies = bundle.emergencyReports.filter(isValidEmergencyReport);
  const routes = bundle.routeReports.filter(isValidRouteReport);
  const acknowledgements = acknowledgementRecords.filter(isValidAcknowledgement);

  return {
    bundle,
    emergencies,
    routes,
    acknowledgements,
    rejected: {
      emergencies: bundle.emergencyReports.length - emergencies.length,
      routes: bundle.routeReports.length - routes.length,
      acknowledgements: acknowledgementRecords.length - acknowledgements.length
    },
    checksum
  };
}

/** Return incoming records not already present by ID. */
export function findNewRecords(existingIds, incomingRecords) {
  const known = existingIds instanceof Set ? new Set(existingIds) : new Set(existingIds || []);
  const additions = [];
  let duplicates = 0;
  for (const record of incomingRecords) {
    if (known.has(record.id)) {
      duplicates++;
      continue;
    }
    known.add(record.id);
    additions.push(record);
  }
  return { additions, duplicates };
}
