import { getAll, getOne, putOne, putMany, addIfMissing, getMeta, setMeta, setActiveIsland } from './db.js';
import { parseRelayPackageText } from './relay-protocol.js';

const ISLANDS = {
  western: { id: 'western', name: 'Western Isles', short: 'West', port: 'Westport', offset: 3, tz: 'UTC+3', node: 'VES-WEST-01' },
  central: { id: 'central', name: 'Central Isles', short: 'Central', port: 'Central Bay', offset: 4, tz: 'UTC+4', node: 'VES-CENTRAL-01' },
  eastern: { id: 'eastern', name: 'Eastern Isles', short: 'East', port: 'Easthaven', offset: 5, tz: 'UTC+5', node: 'VES-EAST-01' }
};
const ROUTES = [
  { id: 'west-central', name: 'Westport — Central Bay', from: 'western', to: 'central' },
  { id: 'central-east', name: 'Central Bay — Easthaven', from: 'central', to: 'eastern' },
  { id: 'west-east', name: 'Westport — Easthaven', from: 'western', to: 'eastern' },
  { id: 'east-south', name: 'Easthaven — South Atoll', from: 'eastern', to: 'central' }
];
const STALE_AFTER_MS = 30 * 60 * 1000;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { view: 'dashboard', islandId: 'western', nodeId: ISLANDS.western.node, apiBaseUrl: '', apiToken: '', simulatedOffline: false, lastSyncAt: null, offlineDismissed: false, emergencySearch: '', emergencyFilter: 'ALL' };
const root = $('#viewRoot');

function uid() { return crypto.randomUUID ? crypto.randomUUID() : `plg-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function island() { return ISLANDS[state.islandId] || ISLANDS.western; }
function isOffline() { return state.simulatedOffline || !navigator.onLine; }
function relativeTime(value) {
  const delta = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
function formatLocalTime(value, islandId = state.islandId) {
  const offset = ISLANDS[islandId]?.offset ?? 3;
  const date = new Date(new Date(value).getTime() + offset * 3600000);
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} (UTC+${offset})`;
}
function formatClock() {
  const local = new Date(Date.now() + island().offset * 3600000);
  return `${island().short.toUpperCase()} ${local.toISOString().slice(11, 16)} · ${island().tz}`;
}
function niceCategory(category) { return ({ MEDICAL: 'Medical', FIRE: 'Fire', FOOD_WATER: 'Food & water', MISSING_PERSON: 'Missing person', NATURAL_DISASTER: 'Natural disaster', OTHER: 'Other' })[category] || 'Other'; }
function priorityClass(priority) { return `badge-${(['CRITICAL','HIGH','MEDIUM','LOW'].includes(priority) ? priority : 'MEDIUM').toLowerCase()}`; }
function statusClass(status) { return `badge-${(['OPEN','CAUTION','CLOSED','UNKNOWN','PENDING','SYNCED'].includes(status) ? status : 'UNKNOWN').toLowerCase()}`; }
function openDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog) {
    toast(`The ${id} window is missing. Refresh the page and try again.`, 'error');
    return false;
  }
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  return true;
}
function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}
function safeResetForm(form) {
  if (form && typeof form.reset === 'function') {
    form.reset();
    return true;
  }
  console.warn('PELAGOS: form reset skipped because the form element is unavailable.');
  return false;
}
function toast(message, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  $('#toastRegion').append(el);
  setTimeout(() => el.remove(), 4200);
}
function updateNetworkUI() {
  const offline = isOffline();
  $('#connectionPill').classList.toggle('simulated', offline);
  $('#connectionText').textContent = offline ? 'OFFLINE' : 'ONLINE';
  $('#offlineBanner').hidden = !offline || state.offlineDismissed;
  $('#sidebarIsland').textContent = island().name;
  $('#sidebarNode').textContent = `Node: ${state.nodeId}`;
  $('#footerClock').textContent = formatClock();
  $('#islandSelect').value = state.islandId;
}
function activateNavigation() {
  $$('.nav-item[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === state.view));
  $$('.mobile-nav-item[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === state.view));
  const names = { dashboard: 'Overview', emergencies: 'Emergency beacon', routes: 'Route intelligence', relay: 'Ferry data relay', settings: 'System settings' };
  $('#topbarPage').textContent = names[state.view] || 'Overview';
}
function pageHeading(kicker, title, description, actions = '') {
  return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p>${description}</p></div><div class="heading-actions">${actions}</div></div>`;
}
function emptyState(title, description, icon = '⌁') {
  return `<div class="empty-state"><span>${icon}</span><strong>${title}</strong><p>${description}</p></div>`;
}
function routeStates(reports) {
  return ROUTES.map(route => {
    const latest = reports.filter(report => report.routeId === route.id).sort((a, b) => new Date(b.reportedAt) - new Date(a.reportedAt))[0];
    if (!latest) return { ...route, status: 'UNKNOWN', latest: null, age: 'No report yet', notes: 'No verified route report has been received.' };
    const ageMs = Date.now() - new Date(latest.reportedAt).getTime();
    const stale = ageMs > STALE_AFTER_MS;
    return { ...route, status: stale ? 'UNKNOWN' : latest.status, latest, age: relativeTime(latest.reportedAt), notes: stale ? 'The last report is older than 30 minutes. Treat this route as unknown.' : (latest.notes || 'No additional field notes.') };
  });
}
function routeStatusLabel(status) { return ({ OPEN: 'OPEN', CAUTION: 'CAUTION', CLOSED: 'CLOSED', UNKNOWN: 'UNKNOWN' })[status] || 'UNKNOWN'; }
function emergencyRow(report, compact = false, acknowledgements = []) {
  const title = escapeHtml(report.title || niceCategory(report.category));
  const sourceIsland = ISLANDS[report.islandId]?.name || report.islandId || 'Unknown island';
  const linkedAcks = acknowledgements.filter(item => item.emergencyId === report.id).sort((a, b) => new Date(b.acknowledgedAt) - new Date(a.acknowledgedAt));
  const localAck = linkedAcks.find(item => item.acknowledgedByIslandId === state.islandId);
  const latestAck = linkedAcks[0];
  const ackBadge = localAck
    ? `<span class="badge badge-acknowledged">ACKNOWLEDGED HERE</span>`
    : latestAck
      ? `<span class="badge badge-acknowledged">ACK BY ${escapeHtml(ISLANDS[latestAck.acknowledgedByIslandId]?.short || 'ISLAND')}</span>`
      : '';
  const ackAction = !compact && report.islandId !== state.islandId && !localAck && report.status !== 'RESOLVED'
    ? `<div class="incident-actions"><button class="ack-button" type="button" data-ack-emergency="${escapeHtml(report.id)}">✓ Acknowledge on ${escapeHtml(island().short)}</button></div>`
    : localAck && !compact
      ? `<div class="incident-actions"><span class="ack-note">Saved locally · export a ferry package to return this acknowledgement.</span></div>`
      : '';
  return `<div class="incident-row"><div class="incident-symbol ${String(report.priority).toLowerCase()}">${report.category === 'MEDICAL' ? '✚' : report.category === 'FIRE' ? '♨' : report.category === 'MISSING_PERSON' ? '⌕' : '✳'}</div><div class="incident-main"><div class="incident-title-line"><span class="incident-title">${title}</span><span class="badge ${priorityClass(report.priority)}">${escapeHtml(report.priority)}</span><span class="badge ${report.syncState === 'SYNCED' ? 'badge-synced' : 'badge-pending'}">${report.syncState === 'SYNCED' ? 'SYNCED' : 'PENDING RELAY'}</span>${ackBadge}</div><div class="incident-meta">${escapeHtml(sourceIsland)} · ${escapeHtml(niceCategory(report.category))} · ${relativeTime(report.createdAt)} · ${escapeHtml(formatLocalTime(report.createdAt, report.islandId))}${report.receivedVia ? ` · via ${escapeHtml(report.receivedVia)}` : ''}${latestAck && report.islandId === state.islandId ? ` · acknowledged by ${escapeHtml(ISLANDS[latestAck.acknowledgedByIslandId]?.name || latestAck.acknowledgedByIslandId)}` : ''}</div>${compact ? '' : `<div class="incident-description">${escapeHtml(report.description || 'No description supplied.')}</div>${ackAction}`}</div><span class="badge ${statusClass(report.status)}">${escapeHtml(report.status || 'OPEN')}</span></div>`;
}
function routeRow(route) {
  return `<div class="route-row"><div><div class="route-name">${escapeHtml(route.name)}</div><div class="route-direction">${ISLANDS[route.from].port} → ${ISLANDS[route.to].port}</div></div><div class="route-right"><span class="badge ${statusClass(route.status)}">${routeStatusLabel(route.status)}</span><div class="route-age">${escapeHtml(route.age)}</div></div></div>`;
}
async function renderDashboard() {
  const emergencies = (await getAll('emergencies')).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const reports = await getAll('routeReports');
  const acknowledgements = await getAll('acknowledgements');
  const routes = routeStates(reports);
  const openCount = emergencies.filter(item => item.status !== 'RESOLVED').length;
  const pendingCount = emergencies.filter(item => item.syncState !== 'SYNCED').length + reports.filter(item => item.syncState !== 'SYNCED').length + acknowledgements.length;
  const openRoutes = routes.filter(route => route.status === 'OPEN').length;
  const recent = emergencies.slice(0, 4);
  root.innerHTML = `
    ${pageHeading(`FIELD OPERATIONS / ${island().name.toUpperCase()}`, 'Island operations, connected by resilience.', 'A local-first coordination layer for communities that cannot depend on always-on connectivity.', '<button class="subtle-button" id="dashboardSync">↻ Sync now</button>')}
    <section class="hero-strip"><div class="hero-copy"><div class="eyebrow">VESPERA NETWORK STATUS</div><h2>Every island stays operational.</h2><p>Reports live on this node first. When a ferry, another device, or the internet becomes available, information can move again.</p></div><div class="hero-meta"><div class="hero-meta-item"><small>ACTIVE ISLAND</small><strong>${island().name}</strong></div><div class="hero-meta-sep"></div><div class="hero-meta-item"><small>LOCAL TIME</small><strong>${formatClock()}</strong></div></div></section>
    <section class="stat-grid"><article class="stat-card"><div class="stat-head"><span>Open emergencies</span><span class="stat-icon red">✳</span></div><div class="stat-value">${openCount}</div><div class="stat-note">Across reports stored on this node</div></article><article class="stat-card"><div class="stat-head"><span>Awaiting relay / sync</span><span class="stat-icon amber">⇄</span></div><div class="stat-value">${pendingCount}</div><div class="stat-note">Saved locally and ready to move</div></article><article class="stat-card"><div class="stat-head"><span>Routes reported open</span><span class="stat-icon">⌁</span></div><div class="stat-value">${openRoutes}</div><div class="stat-note">Reports must be under 30 minutes old</div></article><article class="stat-card"><div class="stat-head"><span>Last central sync</span><span class="stat-icon">↻</span></div><div class="stat-value" style="font-size:17px">${state.lastSyncAt ? relativeTime(state.lastSyncAt) : 'Not yet'}</div><div class="stat-note">Ferry relay works without a server</div></article></section>
    <section class="dashboard-grid"><article class="panel"><div class="panel-head"><div><div class="panel-title">Recent emergency reports</div><div class="panel-subtitle">Latest incidents known to this island node</div></div><button class="text-button" data-go="emergencies">View all →</button></div><div class="incident-list">${recent.length ? recent.map(report => emergencyRow(report, true, acknowledgements)).join('') : emptyState('No emergency reports yet','Create a beacon when an incident needs attention.','✳')}</div></article><article class="panel"><div class="panel-head"><div><div class="panel-title">Monsoon route intelligence</div><div class="panel-subtitle">Freshness is part of the safety status</div></div><button class="text-button" data-go="routes">All routes →</button></div><div class="route-list">${routes.map(routeRow).join('')}</div><div class="route-bottom-note">A report older than 30 minutes becomes UNKNOWN. Unknown never means safe.</div></article></section>`;
  $('#dashboardSync')?.addEventListener('click', syncWithServer);
  $$('[data-go]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.go)));
}
async function renderEmergencies() {
  const reports = (await getAll('emergencies')).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const acknowledgements = await getAll('acknowledgements');
  const filtered = reports.filter(report => {
    const search = state.emergencySearch.toLowerCase();
    const matchesSearch = !search || `${report.title} ${report.description} ${report.islandId} ${report.category}`.toLowerCase().includes(search);
    const matchesFilter = state.emergencyFilter === 'ALL' || (state.emergencyFilter === 'PENDING' ? report.syncState !== 'SYNCED' : report.priority === state.emergencyFilter);
    return matchesSearch && matchesFilter;
  });
  root.innerHTML = `${pageHeading('RESPONSE / INCIDENT REGISTER','Emergency beacon','Reports are stored on this device before any network transfer.','<button class="primary-button" id="emergencyPageCreate">＋ New emergency</button>')}
    <section class="section-grid"><article class="panel"><div class="list-toolbar"><input class="search-input" id="emergencySearch" type="search" placeholder="Search reports..." value="${escapeHtml(state.emergencySearch)}"><div><select class="filter-select" id="emergencyFilter"><option value="ALL">All reports</option><option value="PENDING">Pending relay</option><option value="CRITICAL">Critical</option><option value="HIGH">High priority</option><option value="MEDIUM">Medium priority</option><option value="LOW">Low priority</option></select></div></div><div class="incident-list">${filtered.length ? filtered.map(report => emergencyRow(report, false, acknowledgements)).join('') : emptyState('No matching reports','Try another filter or create a new emergency beacon.','✳')}</div></article><aside class="detail-card"><h3>How the beacon behaves</h3><p>Emergency reports are append-only records in this prototype. They remain on this device until they are exported to a ferry relay package or accepted by the central API.</p><div class="detail-list"><div class="detail-item"><span class="detail-check">✓</span><span>Local save happens before network activity.</span></div><div class="detail-item"><span class="detail-check">✓</span><span>Each report has a unique ID to prevent duplicate imports.</span></div><div class="detail-item"><span class="detail-check">✓</span><span>Priority and island origin travel with the report.</span></div><div class="detail-item"><span class="detail-check">✓</span><span>Imported reports retain their original UTC timestamp.</span></div><div class="detail-item"><span class="detail-check">✓</span><span>Receiving islands can acknowledge reports; receipts travel back in the next ferry package.</span></div></div><div class="settings-note" style="margin-top:15px">Prototype notice: this is a coordination demo, not a replacement for official emergency services.</div></aside></section>`;
  $('#emergencySearch').addEventListener('input', event => { state.emergencySearch = event.target.value; renderEmergencies(); const input = $('#emergencySearch'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); });
  $('#emergencyFilter').value = state.emergencyFilter;
  $('#emergencyFilter').addEventListener('change', event => { state.emergencyFilter = event.target.value; renderEmergencies(); });
  $('#emergencyPageCreate').addEventListener('click', openEmergencyDialog);
  $$('[data-ack-emergency]').forEach(button => button.addEventListener('click', async () => {
    button.disabled = true;
    try { await acknowledgeEmergency(button.dataset.ackEmergency); }
    catch (error) { console.error(error); toast(error.message || 'Could not save acknowledgement.', 'error'); button.disabled = false; }
  }));
}
async function renderRoutes() {
  const reports = await getAll('routeReports');
  const routes = routeStates(reports);
  root.innerHTML = `${pageHeading('MARITIME / MONSOON AWARENESS','Route intelligence','A route is only as reliable as its latest verified field report.','<button class="primary-button" id="newRouteReport">＋ Report route status</button>')}
  <div class="settings-note" style="margin-bottom:16px">SAFETY RULE · Any route report older than 30 minutes is automatically downgraded to <strong>UNKNOWN</strong>. PELAGOS never treats missing or stale information as proof of safety.</div>
  <section class="route-cards">${routes.map(route => `<article class="route-card"><div class="route-card-top"><div><h3>${escapeHtml(route.name)}</h3><div class="route-direction">${ISLANDS[route.from].port} → ${ISLANDS[route.to].port}</div></div><span class="badge ${statusClass(route.status)}">${routeStatusLabel(route.status)}</span></div><div class="route-status-band"><div><small>LAST FIELD REPORT</small><strong style="font:700 11px Manrope;color:#355469">${route.latest ? relativeTime(route.latest.reportedAt) : 'No report'}</strong></div><span style="font-size:19px;color:${route.status === 'OPEN' ? '#219779' : route.status === 'CAUTION' ? '#c18a34' : route.status === 'CLOSED' ? '#d45a60' : '#8798a3'}">${route.status === 'OPEN' ? '✓' : route.status === 'CAUTION' ? '!' : route.status === 'CLOSED' ? '×' : '?'}</span></div><div class="route-last-note">${escapeHtml(route.notes)}</div><div class="route-card-foot"><span>${route.latest ? `Reported by ${escapeHtml(route.latest.reportedBy || 'local operator')}` : 'Awaiting authorized report'}</span><span>${route.latest ? formatLocalTime(route.latest.reportedAt, route.latest.originIsland || state.islandId).slice(11) : '—'}</span></div></article>`).join('')}</section>
  <section class="panel relay-history" style="margin-top:16px"><div class="panel-head"><div><div class="panel-title">Recent field reports</div><div class="panel-subtitle">Individual updates received by this node</div></div><span class="badge badge-synced">${reports.length} REPORTS</span></div><div class="route-list">${reports.length ? reports.sort((a,b)=>new Date(b.reportedAt)-new Date(a.reportedAt)).slice(0,8).map(report => `<div class="route-row"><div><div class="route-name">${escapeHtml(ROUTES.find(route=>route.id===report.routeId)?.name || report.routeId)}</div><div class="route-direction">${escapeHtml(report.reportedBy || 'Local operator')} · ${relativeTime(report.reportedAt)}</div></div><div class="route-right"><span class="badge ${statusClass(report.status)}">${report.status}</span></div></div>`).join('') : emptyState('No route reports','Submit an authorized field update to populate route intelligence.','⌁')}</div></section>`;
  $('#newRouteReport').addEventListener('click', openRouteDialog);
}
async function renderRelay() {
  const emergencies = await getAll('emergencies');
  const routes = await getAll('routeReports');
  const acknowledgements = await getAll('acknowledgements');
  const history = (await getAll('relayHistory')).sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,6);
  const pending = emergencies.filter(item => item.syncState !== 'SYNCED').length + routes.filter(item => item.syncState !== 'SYNCED').length + acknowledgements.length;
  root.innerHTML = `${pageHeading('STORE / CARRY / FORWARD','Ferry data relay','Move critical information between islands without relying on the internet.','')}
  <section class="relay-grid"><article class="relay-card"><div class="eyebrow">OUTBOUND PACKAGE</div><div class="relay-illustration"><span class="relay-node">⌂</span><span class="relay-arrow">····→</span><span class="relay-node">▣</span></div><h3>Prepare a ferry package</h3><p>Bundle emergency reports, route updates, and acknowledgement receipts into a portable JSON file. A ferry operator can carry the file to another island for import.</p><div class="relay-meta"><div><small>LOCAL RECORDS</small><strong>${emergencies.length + routes.length + acknowledgements.length}</strong></div><div><small>AWAITING TRANSFER</small><strong>${pending}</strong></div></div><div class="relay-actions"><button class="primary-button" id="exportRelay">⇩ Export JSON package</button></div></article>
  <article class="relay-card"><div class="eyebrow">INBOUND PACKAGE</div><div class="relay-illustration"><span class="relay-node">▣</span><span class="relay-arrow">····→</span><span class="relay-node">⌂</span></div><h3>Receive from another island</h3><p>Import emergency reports, route updates, and acknowledgement receipts received from a ferry operator. New records are merged into this node; duplicate IDs are safely ignored.</p><div class="relay-meta"><div><small>LOCAL ISLAND</small><strong>${island().short}</strong></div><div><small>MERGE POLICY</small><strong>Deduplicate</strong></div></div><div class="relay-actions"><button class="secondary-button" id="importRelay">⇧ Import JSON package</button></div></article></section>
  <section class="panel relay-history"><div class="panel-head"><div><div class="panel-title">Transfer activity</div><div class="panel-subtitle">Packages, imported records, and local acknowledgements</div></div><span class="badge badge-synced">LOCAL LOG</span></div><div style="padding:0 17px">${history.length ? history.map(item => `<div class="history-row"><span class="history-icon">${item.action === 'IMPORTED' ? '⇧' : item.action === 'SYNCED' ? '↻' : item.action === 'ACK_CREATED' ? '✓' : '⇩'}</span><div class="history-main"><strong>${item.action === 'IMPORTED' ? 'Package received' : item.action === 'SYNCED' ? 'Central sync completed' : item.action === 'ACK_CREATED' ? 'Emergency acknowledged' : 'Package exported'}</strong><small>${escapeHtml(item.summary || '')} · ${relativeTime(item.at)}</small></div><span class="badge badge-synced">${item.action}</span></div>`).join('') : emptyState('No relay activity yet','Your first export or import will appear here.','⇄')}</div></section>
  <div class="detail-card" style="margin-top:15px"><h3>Relay protocol v2</h3><p>Each package contains a protocol identifier, version, package ID, source node, UTC creation time, emergency records, route reports, acknowledgement receipts, and a SHA-256 checksum when the browser supports Web Crypto. Version 1 packages remain supported. This prototype transfers packages as files; QR and Bluetooth transport are future adapters, not claimed as implemented.</p></div>`;
  $('#exportRelay').addEventListener('click', exportRelayPackage);
  $('#importRelay').addEventListener('click', () => openDialog('importDialog'));
}
async function renderSettings() {
  root.innerHTML = `${pageHeading('NODE CONFIGURATION','System settings','Configure this island node and its optional central-server connection.','')}
  <section class="settings-grid"><article class="panel"><div class="panel-head"><div><div class="panel-title">Node configuration</div><div class="panel-subtitle">Each device represents one local coordination node</div></div><span class="badge badge-open">LOCAL-FIRST</span></div><form id="settingsForm" class="settings-form"><div class="form-grid"><label class="field"><span>Current island</span><select name="islandId"><option value="western">Western Isles · UTC+3</option><option value="central">Central Isles · UTC+4</option><option value="eastern">Eastern Isles · UTC+5</option></select></label><label class="field"><span>Node identifier</span><input name="nodeId" maxlength="40" required></label><label class="field field-full"><span>Central API base URL (optional)</span><input name="apiBaseUrl" type="url" placeholder="https://api.vespera.example"></label><label class="field field-full"><span>Sanctum bearer token (optional)</span><input name="apiToken" type="password" autocomplete="off" placeholder="Paste a token only on a trusted device"></label></div><button class="primary-button" type="submit">Save configuration <span>→</span></button></form></article><aside><div class="detail-card"><h3>Connection behavior</h3><p>PELAGOS does not need the central API to create reports or exchange ferry packages. The API is an optional synchronization path when internet access is available.</p><div class="detail-list"><div class="detail-item"><span class="detail-check">✓</span><span>IndexedDB stores local records.</span></div><div class="detail-item"><span class="detail-check">✓</span><span>Export/import is available offline.</span></div><div class="detail-item"><span class="detail-check">✓</span><span>Central sync requires a reachable Laravel API and valid Sanctum token.</span></div></div></div><div class="settings-note" style="margin-top:13px"><strong>Security note:</strong> this prototype stores the optional API token in this browser's local IndexedDB. Use only a trusted test device. A production deployment should add a safer identity and token lifecycle.</div></aside></section>`;
  const form = $('#settingsForm');
  form.elements.islandId.value = state.islandId;
  form.elements.nodeId.value = state.nodeId;
  form.elements.apiBaseUrl.value = state.apiBaseUrl;
  form.elements.apiToken.value = state.apiToken;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    state.islandId = form.elements.islandId.value;
    setActiveIsland(state.islandId);
    state.nodeId = form.elements.nodeId.value.trim();
    state.apiBaseUrl = form.elements.apiBaseUrl.value.trim().replace(/\/$/, '');
    state.apiToken = form.elements.apiToken.value.trim();
    await persistConfig();
    updateNetworkUI();
    toast('Node configuration saved.');
    navigate('settings');
  });
}
async function render() {
  activateNavigation();
  updateNetworkUI();
  if (state.view === 'dashboard') await renderDashboard();
  else if (state.view === 'emergencies') await renderEmergencies();
  else if (state.view === 'routes') await renderRoutes();
  else if (state.view === 'relay') await renderRelay();
  else await renderSettings();
  $('#navEmergencyCount').textContent = String((await getAll('emergencies')).filter(item => item.status !== 'RESOLVED').length);
}
async function navigate(view) { state.view = view; await render(); }
async function persistConfig() {
  await setMeta('config', { islandId: state.islandId, nodeId: state.nodeId, apiBaseUrl: state.apiBaseUrl, apiToken: state.apiToken, simulatedOffline: state.simulatedOffline, lastSyncAt: state.lastSyncAt });
}
async function loadConfig() {
  const config = await getMeta('config', null);
  if (config) Object.assign(state, config);
  if (!ISLANDS[state.islandId]) state.islandId = 'western';
  setActiveIsland(state.islandId);
}
async function seedDemoRoutes() {
  const existing = await getAll('routeReports');
  if (existing.length) return;
  const now = Date.now();
  const seed = [
    { id: uid(), routeId: 'west-central', status: 'OPEN', notes: 'Harbor patrol reported calm conditions.', reportedBy: 'Westport Harbor Authority', originIsland: 'western', reportedAt: new Date(now - 7 * 60000).toISOString(), syncState: 'LOCAL' },
    { id: uid(), routeId: 'central-east', status: 'CAUTION', notes: 'Strong cross-current near the eastern channel. Reduced speed advised.', reportedBy: 'Central Bay Ferry Desk', originIsland: 'central', reportedAt: new Date(now - 13 * 60000).toISOString(), syncState: 'LOCAL' },
    { id: uid(), routeId: 'west-east', status: 'CLOSED', notes: 'Older closure notice; must not be treated as current.', reportedBy: 'Westport Harbor Authority', originIsland: 'western', reportedAt: new Date(now - 48 * 60000).toISOString(), syncState: 'LOCAL' }
  ];
  await putMany('routeReports', seed);
}
function openEmergencyDialog() {
  const form = $('#emergencyForm');
  const dialog = $('#emergencyDialog');
  const islandLabel = $('#emergencyIslandLabel');
  if (!form || !dialog) {
    toast('The emergency form is unavailable. Refresh the page and try again.', 'error');
    return;
  }
  safeResetForm(form);
  if (islandLabel) islandLabel.value = island().name;
  openDialog('emergencyDialog');
}
function openRouteDialog() {
  const routeSelect = $('#routeSelect');
  if (!routeSelect || !$('#routeDialog')) {
    toast('The route report form is unavailable. Refresh the page and try again.', 'error');
    return;
  }
  routeSelect.innerHTML = ROUTES.map(route => `<option value="${route.id}">${escapeHtml(route.name)}</option>`).join('');
  openDialog('routeDialog');
}
async function createEmergency(form) {
  const data = new FormData(form);
  const now = new Date().toISOString();
  const report = { id: uid(), islandId: state.islandId, category: String(data.get('category')), priority: String(data.get('priority')), title: String(data.get('title')).trim(), description: String(data.get('description')).trim(), reporter: String(data.get('reporter') || '').trim(), status: 'OPEN', createdAt: now, updatedAt: now, syncState: 'PENDING', sourceNodeId: state.nodeId };
  await putOne('emergencies', report);
  closeDialog($('#emergencyDialog'));
  safeResetForm(form);
  toast('Emergency saved on this device. It is ready for relay.');
  await navigate(state.view);
}
async function createRouteReport(form) {
  const data = new FormData(form);
  const report = { id: uid(), routeId: String(data.get('routeId')), status: String(data.get('status')), notes: String(data.get('notes') || '').trim(), reportedBy: String(data.get('reportedBy')).trim(), originIsland: state.islandId, reportedAt: new Date().toISOString(), syncState: 'PENDING', sourceNodeId: state.nodeId };
  await putOne('routeReports', report);
  closeDialog($('#routeDialog'));
  safeResetForm(form);
  toast('Route report saved locally with a UTC timestamp.');
  await navigate('routes');
}
async function sha256Hex(text) {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function exportRelayPackage() {
  try {
    const emergencyReports = await getAll('emergencies');
    const routeReports = await getAll('routeReports');
    const acknowledgements = await getAll('acknowledgements');
    const payload = { protocol: 'PELAGOS-RELAY', version: 2, packageId: uid(), createdAt: new Date().toISOString(), originIslandId: state.islandId, originNodeId: state.nodeId, emergencyReports, routeReports, acknowledgements };
    const canonical = JSON.stringify(payload);
    const checksum = await sha256Hex(canonical);
    const bundle = { ...payload, checksum: checksum ? { algorithm: 'SHA-256', value: checksum } : null };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pelagos-relay-${state.islandId}-${new Date().toISOString().slice(0,10)}.json`;
    document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    await logRelay('EXPORTED', `${emergencyReports.length} emergencies, ${routeReports.length} route reports, ${acknowledgements.length} acknowledgements`);
    toast('Ferry relay package exported. Carry this JSON file to another island.');
    await renderRelay();
  } catch (error) { console.error(error); toast('Could not export relay package.', 'error'); }
}
async function importRelayPackage(file) {
  if (!file || typeof file.text !== 'function') throw new Error('Choose a JSON file first.');
  const parsed = await parseRelayPackageText(await file.text(), { fileSize: file.size });
  const originName = ISLANDS[parsed.bundle.originIslandId]?.name || parsed.bundle.originIslandId || 'another island';
  let addedEmergencies = 0;
  let addedRoutes = 0;
  let addedAcknowledgements = 0;
  let duplicateEmergencies = 0;
  let duplicateRoutes = 0;
  let duplicateAcknowledgements = 0;

  for (const report of parsed.emergencies) {
    const normalized = { ...report, syncState: 'PENDING', receivedVia: `Ferry from ${originName}` };
    if (await addIfMissing('emergencies', normalized)) addedEmergencies++;
    else duplicateEmergencies++;
  }
  for (const report of parsed.routes) {
    const normalized = { ...report, syncState: 'PENDING', receivedVia: `Ferry from ${originName}` };
    if (await addIfMissing('routeReports', normalized)) addedRoutes++;
    else duplicateRoutes++;
  }
  for (const ack of parsed.acknowledgements) {
    const normalized = { ...ack, receivedVia: `Ferry from ${originName}` };
    if (await addIfMissing('acknowledgements', normalized)) addedAcknowledgements++;
    else duplicateAcknowledgements++;
  }

  const rejectedCount = parsed.rejected.emergencies + parsed.rejected.routes + parsed.rejected.acknowledgements;
  await logRelay('IMPORTED', `${addedEmergencies} emergencies, ${addedRoutes} route reports, ${addedAcknowledgements} acknowledgements; ${duplicateEmergencies + duplicateRoutes + duplicateAcknowledgements} duplicates skipped; ${rejectedCount} invalid records rejected`);
  return {
    addedEmergencies, addedRoutes, addedAcknowledgements,
    duplicateEmergencies, duplicateRoutes, duplicateAcknowledgements,
    rejected: parsed.rejected,
    checksum: parsed.checksum
  };
}
async function acknowledgeEmergency(emergencyId) {
  const report = await getOne('emergencies', emergencyId);
  if (!report) throw new Error('This emergency report is no longer available on this island.');
  if (report.islandId === state.islandId) throw new Error('An island cannot acknowledge its own originating report.');
  const acknowledgements = await getAll('acknowledgements');
  if (acknowledgements.some(item => item.emergencyId === emergencyId && item.acknowledgedByIslandId === state.islandId)) {
    toast('This island has already acknowledged the report.');
    return;
  }
  const now = new Date().toISOString();
  const acknowledgement = {
    id: uid(),
    emergencyId: report.id,
    emergencyOriginIslandId: report.islandId,
    acknowledgedByIslandId: state.islandId,
    acknowledgedByNodeId: state.nodeId,
    acknowledgedBy: `${island().name} Operations Desk`,
    acknowledgedAt: now,
    sourceNodeId: state.nodeId
  };
  await putOne('acknowledgements', acknowledgement);
  await logRelay('ACK_CREATED', `Emergency ${report.id.slice(0, 8)} acknowledged by ${island().name}`);
  toast('Acknowledgement saved locally. Export a ferry package to send the receipt back to the originating island.');
  await renderEmergencies();
}
async function logRelay(action, summary) { await putOne('relayHistory', { id: uid(), action, summary, at: new Date().toISOString() }); }
async function syncWithServer() {
  if (isOffline()) { toast('Offline: use a ferry JSON package to move data between islands.', 'error'); return; }
  if (!state.apiBaseUrl) { toast('Central API is not configured. Ferry relay remains available.', 'error'); return; }
  if (!state.apiToken) { toast('Add a Laravel Sanctum token in System settings before syncing.', 'error'); return; }
  const emergencies = await getAll('emergencies');
  const routes = await getAll('routeReports');
  const pendingEmergencies = emergencies.filter(item => item.syncState !== 'SYNCED');
  const pendingRoutes = routes.filter(item => item.syncState !== 'SYNCED');
  try {
    const response = await fetch(`${state.apiBaseUrl}/api/v1/relay/sync`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': `Bearer ${state.apiToken}` },
      body: JSON.stringify({ node_id: state.nodeId, island_id: state.islandId, emergency_reports: pendingEmergencies, route_reports: pendingRoutes })
    });
    if (!response.ok) throw new Error(`Server returned HTTP ${response.status}`);
    const result = await response.json();
    const acceptedEmergencyIds = new Set(result.accepted_emergency_ids || pendingEmergencies.map(item => item.id));
    const acceptedRouteIds = new Set(result.accepted_route_ids || pendingRoutes.map(item => item.id));
    await putMany('emergencies', emergencies.map(item => acceptedEmergencyIds.has(item.id) ? { ...item, syncState: 'SYNCED' } : item));
    await putMany('routeReports', routes.map(item => acceptedRouteIds.has(item.id) ? { ...item, syncState: 'SYNCED' } : item));
    await putMany('emergencies', (result.emergency_reports || []).map(item => ({ ...item, syncState: 'SYNCED' })));
    await putMany('routeReports', (result.route_reports || []).map(item => ({ ...item, syncState: 'SYNCED' })));
    state.lastSyncAt = new Date().toISOString();
    await persistConfig();
    await logRelay('SYNCED', `${pendingEmergencies.length} emergencies, ${pendingRoutes.length} route reports sent`);
    toast(`Central sync complete. ${result.emergency_reports?.length || 0} emergency and ${result.route_reports?.length || 0} route records returned.`);
    await render();
  } catch (error) {
    console.error(error);
    toast(`Sync failed: ${error.message}. Your local records are safe.`, 'error');
  }
}
async function init() {
  try {
    await loadConfig();
    await seedDemoRoutes();
    $('#islandSelect').value = state.islandId;
    $('#islandSelect').addEventListener('change', async event => {
      state.islandId = event.target.value;
      setActiveIsland(state.islandId);
      if (state.nodeId === ISLANDS.western.node || Object.values(ISLANDS).some(item => item.node === state.nodeId)) state.nodeId = ISLANDS[state.islandId].node;
      await persistConfig();
      updateNetworkUI();
      await render();
    });
    $$('[data-view]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
    $('#topCreateButton').addEventListener('click', openEmergencyDialog);
    $('#connectionPill').addEventListener('click', async () => { state.simulatedOffline = !state.simulatedOffline; state.offlineDismissed = false; await persistConfig(); updateNetworkUI(); toast(state.simulatedOffline ? 'Offline simulation enabled. Local features remain available.' : 'Offline simulation disabled.'); });
    $('#dismissOffline').addEventListener('click', () => { state.offlineDismissed = true; updateNetworkUI(); });
    $('#emergencyForm').addEventListener('submit', event => { event.preventDefault(); createEmergency(event.currentTarget); });
    $('#routeForm').addEventListener('submit', event => { event.preventDefault(); createRouteReport(event.currentTarget); });
    const relayFileInput = document.getElementById('relayFile');
    const selectedRelayFile = document.getElementById('selectedRelayFile');
    const selectedRelayFileName = document.getElementById('selectedRelayFileName');
    const clearRelayFileButton = document.getElementById('clearRelayFile');
    if (relayFileInput) {
      relayFileInput.addEventListener('change', () => {
        const file = relayFileInput.files && relayFileInput.files.length ? relayFileInput.files[0] : null;
        if (selectedRelayFile) selectedRelayFile.hidden = !file;
        if (selectedRelayFileName) selectedRelayFileName.textContent = file ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB` : 'No file selected';
      });
    }
    if (clearRelayFileButton && relayFileInput) {
      clearRelayFileButton.addEventListener('click', () => {
        relayFileInput.value = '';
        if (selectedRelayFile) selectedRelayFile.hidden = true;
        if (selectedRelayFileName) selectedRelayFileName.textContent = 'No file selected';
      });
    }
    $('#importForm').addEventListener('submit', async event => {
      event.preventDefault();
      // Capture currentTarget before the first await: browsers clear event.currentTarget
      // once event dispatch finishes, so reading it later can produce null.
      const importForm = event.currentTarget;
      try {
        const input = document.getElementById('relayFile');
        const file = input && input.files && input.files.length ? input.files[0] : null;
        const result = await importRelayPackage(file);
        closeDialog(document.getElementById('importDialog'));
        safeResetForm(importForm);
        if (selectedRelayFile) selectedRelayFile.hidden = true;
        if (selectedRelayFileName) selectedRelayFileName.textContent = 'No file selected';
        const totalAdded = result.addedEmergencies + result.addedRoutes + result.addedAcknowledgements;
        const totalDuplicates = result.duplicateEmergencies + result.duplicateRoutes + result.duplicateAcknowledgements;
        const totalRejected = result.rejected.emergencies + result.rejected.routes + result.rejected.acknowledgements;
        const checksumNote = result.checksum.verified ? ' Checksum verified.' : result.checksum.present ? ' Checksum present but not verified in this browser.' : '';
        const importMessage = totalAdded
          ? `Imported ${result.addedEmergencies} emergencies, ${result.addedRoutes} routes, and ${result.addedAcknowledgements} acknowledgements. ${totalDuplicates} duplicates skipped; ${totalRejected} invalid records rejected.${checksumNote}`
          : `No new records imported. ${totalDuplicates} duplicates skipped; ${totalRejected} invalid records rejected.${checksumNote}`;
        toast(importMessage, totalRejected ? 'error' : 'success');
        await navigate('relay');
      } catch (error) {
        console.error('PELAGOS relay import failed:', error);
        toast(error?.message || 'Could not import package. Your existing local data is unchanged.', 'error');
      }
    });
    $$('[data-close-dialog]').forEach(button => button.addEventListener('click', () => closeDialog(button.closest('dialog'))));
    window.addEventListener('online', async () => { updateNetworkUI(); if (state.apiBaseUrl && state.apiToken && !state.simulatedOffline) await syncWithServer(); });
    window.addEventListener('offline', updateNetworkUI);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Service worker registration failed:', error));
    setInterval(async () => { updateNetworkUI(); if (state.view === 'dashboard' || state.view === 'routes') await render(); }, 30000);
    await render();
  } catch (error) {
    console.error(error);
    root.innerHTML = `<div class="panel" style="padding:24px"><h2>PELAGOS could not start</h2><p>${escapeHtml(error.message || 'Local database is unavailable.')}</p><p>Try opening this app from localhost or HTTPS. IndexedDB and service workers are restricted on some file:// pages.</p></div>`;
  }
}

init();
