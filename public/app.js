// TinyChat dashboard: plain JS, no build step.

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor"/>',
  message: '<path d="M21 12a8 8 0 0 1-11.6 7.15L4 20.5l1.35-4.9A8 8 0 1 1 21 12z"/>',
  comment: '<path d="M4 5h16v11H9l-5 4z"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2c.85-.85.85-2.15 0-3s-2.15-.85-3 0z"/><path d="M9 12a20 20 0 0 1 11-9c0 4-1.5 8-9 11l-2-2z"/><path d="M9 12H5l2-4h4M12 15v4l4-2v-4"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  alert: '<path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
};

const TEMPLATES = [
  { key: "comment", title: "Auto-DM links from comments", desc: "Send a link when someone comments your keyword on a post or reel.", sources: ["comment"], tag: "Most popular", icons: ["comment", "message"] },
  { key: "dm", title: "Reply to keyword DMs", desc: "Answer anyone who DMs a keyword or replies to your story with it.", sources: ["dm"], tag: "Advanced Access", warn: true, icons: ["message", "message"] },
  { key: "both", title: "Comments and DMs", desc: "One keyword that works wherever people use it.", sources: ["comment", "dm"], icons: ["comment", "message"] },
  { key: "blank", title: "Start from scratch", desc: "A blank automation listening to comments.", sources: ["comment"], icons: ["plus"] },
];

const MATCH_HINTS = {
  word: (k) => `Matches “${k} please!”, not “${k}d”`,
  contains: (k) => `Matches “${k}”, “${k}s” and “${k}d”`,
  exact: (k) => `Only a comment that is exactly “${k}”`,
};

const AVATAR_COLORS = ["#ff7a59", "#4d8dff", "#9b5cff", "#16a974", "#f5a300", "#e04f7a", "#17a2b8"];

const state = {
  token: readToken(),
  rules: [],
  logs: [],
  contacts: [],
  overview: null,
  status: null,
  commentReply: { enabled: true, text: "Sent! Check your DMs" },
  setup: null,
  ruleTab: "all",
  logFilter: "all",
  loaded: false,
  draft: null,
  publicDraft: null,
  dirty: false,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const loginDialog = $("#login-dialog");
const templateDialog = $("#template-dialog");

/* ---------- Helpers ---------- */

function readToken() {
  try { return sessionStorage.getItem("tinychat_admin") || ""; } catch { return ""; }
}

function svg(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
}

function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll("i[data-icon]:not([data-ready])")) {
    el.innerHTML = svg(el.dataset.icon);
    el.dataset.ready = "1";
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);
}

function parseDate(value) {
  return value ? new Date(String(value).replace(" ", "T") + (String(value).endsWith("Z") ? "" : "Z")) : null;
}

function relTime(value) {
  const date = parseDate(value);
  if (!date) return "—";
  const seconds = (date.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const steps = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.35, "week"], [12, "month"], [Infinity, "year"]];
  let amount = seconds;
  for (const [size, unit] of steps) {
    if (Math.abs(amount) < size) return Math.abs(amount) < 45 && unit === "second" ? "just now" : rtf.format(Math.round(amount), unit);
    amount /= size;
  }
  return "—";
}

function formatTime(value) {
  const date = parseDate(value);
  return date ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date) : "—";
}

function avatarColor(seed) {
  let hash = 0;
  for (const ch of String(seed)) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function contactName(username, senderId) {
  if (username) return `@${username}`;
  return senderId ? `Instagram user ••${String(senderId).slice(-4)}` : "Unknown";
}

function avatar(username, senderId, size = "") {
  const label = username ? username[0] : "?";
  return `<span class="avatar ${size}" style="background:${avatarColor(username || senderId)}">${escapeHtml(label)}</span>`;
}

function channelChip(source) {
  return source === "dm"
    ? `<span class="chip"><i data-icon="message"></i>DM</span>`
    : `<span class="chip"><i data-icon="comment"></i>Comment</span>`;
}

function triggerText(rule) {
  const both = rule.sources.includes("comment") && rule.sources.includes("dm");
  if (both) return "Comment or DM";
  return rule.sources.includes("dm") ? "DM or story reply" : "Comment on any post or reel";
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

/* ---------- API ---------- */

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.token}`, ...options.headers },
  });
  if (response.status === 401) {
    lock();
    throw new Error("That password didn’t work.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Request failed");
  return body;
}

async function loadStatus() {
  state.status = await api("/api/status");
  const connected = state.status.connected;
  $("#status-dot").classList.toggle("connected", connected);
  $("#status-label").textContent = connected ? (state.status.username ? `@${state.status.username}` : "Connected") : "Setup required";
  $("#connection-copy").innerHTML = connected
    ? "Connected. TinyChat is listening for comments and DMs."
    : 'Not connected yet. <a class="link" href="#setup">Finish setup</a>';
  $("#account-id").textContent = state.status.instagramUserId || "Not set";
  $("#webhook-url").textContent = `${location.origin}/webhook`;
}

async function loadRules() {
  state.rules = (await api("/api/rules")).rules;
  renderAutomations();
  if (state.setup) renderSetup();
  renderKpis();
}

async function loadLogs() {
  state.logs = (await api("/api/logs")).logs;
  renderActivity();
  renderFeed();
}

async function loadOverview() {
  state.overview = await api("/api/overview");
  renderKpis();
  renderChart();
}

async function loadContacts() {
  state.contacts = (await api("/api/contacts")).contacts;
  renderContacts();
}

async function loadCommentReply() {
  state.commentReply = await api("/api/settings/comment-reply");
  $("#comment-reply-enabled").checked = state.commentReply.enabled;
  $("#comment-reply-text").value = state.commentReply.text;
  updateCommentReplyForm();
}

async function loadSetup() {
  state.setup = await api("/api/setup");
  renderSetup();
}

async function loadAll() {
  try {
    await Promise.all([loadStatus(), loadRules(), loadLogs(), loadOverview(), loadContacts(), loadCommentReply(), loadSetup()]);
    state.loaded = true;
    route();
  } catch (error) {
    showToast(error.message);
  }
}

/* ---------- Home ---------- */

function renderKpis() {
  const live = state.rules.filter((rule) => rule.enabled).length;
  $("#kpi-live").textContent = live;
  $("#kpi-live-sub").textContent = `of ${state.rules.length} automation${state.rules.length === 1 ? "" : "s"}`;
  if (!state.overview) return;
  $("#kpi-sent").textContent = state.overview.sent.toLocaleString();
  $("#kpi-contacts").textContent = state.overview.contacts.toLocaleString();
  $("#kpi-failed").textContent = state.overview.failed.toLocaleString();
}

function renderChart() {
  const byDay = new Map((state.overview?.daily || []).map((row) => [row.day, row.sent]));
  const days = [];
  for (let i = 13; i >= 0; i -= 1) {
    const date = new Date(Date.now() - i * 86400000);
    const key = date.toISOString().slice(0, 10);
    days.push({ key, date, sent: byDay.get(key) || 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.sent));
  const fmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  $("#chart-total").textContent = days.reduce((sum, d) => sum + d.sent, 0).toLocaleString();
  // Running total over the 14 days: matches the "All time" figure above it and reads as growth, not noise.
  let running = 0;
  const totals = days.map((d) => (running += d.sent));
  const top = Math.max(1, running);
  const points = totals.map((v, i) => `${(i / (days.length - 1)) * 100},${26 - (v / top) * 22}`).join(" ");
  $("#kpi-spark").innerHTML = `<defs><linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".25"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon points="0,28 ${points} 100,28" fill="url(#spark-fill)"/><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
  $("#chart").innerHTML = days.map((d, i) => `
    <div class="col" title="${fmt.format(d.date)}: ${d.sent} sent">
      <b>${d.sent}</b>
      <div class="bar ${d.sent ? "" : "zero"}" style="height:${d.sent ? Math.max(4, (d.sent / max) * 100) : 2}%"></div>
      <span>${i % 2 === 1 ? "" : d.date.getDate()}</span>
    </div>`).join("");
}

function renderFeed() {
  const items = state.logs.slice(0, 6);
  $("#feed").innerHTML = items.length ? items.map((log) => {
    const verb = log.source === "dm" ? "sent a DM" : "commented";
    const what = log.keyword ? `<span class="kw">${escapeHtml(log.keyword)}</span>` : `“${escapeHtml((log.incoming_text || "").slice(0, 30))}”`;
    return `<li>
      ${avatar(log.sender_username, log.sender_id)}
      <div class="who"><p><strong>${escapeHtml(contactName(log.sender_username, log.sender_id))}</strong> ${verb} ${what}</p><small>${relTime(log.created_at)}</small></div>
      <span class="badge ${escapeHtml(log.status)}">${statusLabel(log.status)}</span>
    </li>`;
  }).join("") : `<li class="empty">No activity yet. Comment a keyword from another account to test.</li>`;
}

function templateCard(t) {
  const tiles = t.icons.map((name, i) => `<span class="tile" style="background:${i ? "linear-gradient(140deg,#4d8dff,#1f6fff)" : "var(--ig)"}"><i data-icon="${name}"></i></span>`).join('<span class="arrow"></span>');
  return `<a class="template" href="#automations/new/${t.key}" data-template>
    <div class="art">${tiles}</div>
    ${t.tag ? `<span class="tag ${t.warn ? "warn" : ""}">${t.tag}</span>` : ""}
    <strong>${t.title}</strong>
    <p>${t.desc}</p>
  </a>`;
}

/* ---------- Automations ---------- */

function renderAutomations() {
  const query = $("#rule-search").value.trim().toLowerCase();
  const counts = { all: state.rules.length, live: state.rules.filter((r) => r.enabled).length };
  counts.paused = counts.all - counts.live;
  for (const key of Object.keys(counts)) $(`#tab-${key}`).textContent = counts[key];

  const rows = state.rules.filter((rule) =>
    (state.ruleTab === "all" || (state.ruleTab === "live") === rule.enabled) &&
    (!query || rule.keyword.toLowerCase().includes(query) || rule.reply.toLowerCase().includes(query)));

  const body = $("#automations-body");
  if (!rows.length) {
    body.innerHTML = `<tr class="empty-row"><td colspan="6">${state.rules.length ? "No automations match." : "No automations yet."}<br><button class="btn primary" type="button" data-new-automation><i data-icon="plus"></i>New Automation</button></td></tr>`;
  } else {
    body.innerHTML = rows.map((rule) => `
      <tr data-open="${rule.id}">
        <td><div class="auto-name">
          <span class="auto-icon"><i data-icon="${rule.sources.includes("comment") ? "instagram" : "message"}"></i></span>
          <div><strong>${escapeHtml(rule.keyword.toUpperCase())}</strong><small>${triggerText(rule)} · ${rule.matchMode === "word" ? "whole word" : rule.matchMode}</small></div>
        </div></td>
        <td class="num">${(rule.sentCount ?? 0).toLocaleString()}</td>
        <td class="num ${rule.failedCount ? "bad" : ""}">${rule.failedCount ?? 0}</td>
        <td class="dim">${rule.lastRunAt ? relTime(rule.lastRunAt) : "Never"}</td>
        <td class="dim">${relTime(rule.updatedAt)}</td>
        <td><label class="switch" data-stop><span class="sr-only">Toggle ${escapeHtml(rule.keyword)}</span><input type="checkbox" data-toggle="${rule.id}" ${rule.enabled ? "checked" : ""} /><span></span></label></td>
      </tr>`).join("");
  }
  hydrateIcons(body);
}

async function toggleRule(id, enabled) {
  const rule = state.rules.find((r) => r.id === id);
  if (!rule) return;
  try {
    await api(`/api/rules/${id}`, { method: "PUT", body: JSON.stringify({ ...rule, enabled }) });
    rule.enabled = enabled;
    renderAutomations();
    renderKpis();
    showToast(enabled ? `${rule.keyword.toUpperCase()} is live` : `${rule.keyword.toUpperCase()} paused`);
  } catch (error) {
    showToast(error.message);
    await loadRules();
  }
}

/* ---------- Contacts & activity ---------- */

function renderContacts() {
  const query = $("#contact-search").value.trim().toLowerCase();
  const rows = state.contacts.filter((c) => !query || `${c.username || ""} ${c.sender_id} ${c.last_text || ""}`.toLowerCase().includes(query));
  $("#contacts-count").textContent = `${state.contacts.length.toLocaleString()} contact${state.contacts.length === 1 ? "" : "s"}`;
  $("#contacts-body").innerHTML = rows.length ? rows.map((c) => `
    <tr>
      <td><div class="contact">${avatar(c.username, c.sender_id)}<div><strong>${escapeHtml(contactName(c.username, c.sender_id))}</strong><small>via ${c.last_source === "dm" ? "DM" : "comment"}</small></div></div></td>
      <td class="msg" title="${escapeHtml(c.last_text)}">${escapeHtml(c.last_text || "—")}</td>
      <td>${c.last_keyword ? `<span class="kw">${escapeHtml(c.last_keyword)}</span>` : '<span class="dim">—</span>'}</td>
      <td class="num">${c.interactions}</td>
      <td class="num">${c.sent}</td>
      <td class="dim">${relTime(c.last_seen)}</td>
    </tr>`).join("") : `<tr class="empty-row"><td colspan="6">${state.contacts.length ? "No contacts match." : "No contacts yet. They appear here after their first comment or DM."}</td></tr>`;
}

function statusLabel(status) {
  return status === "ignored" ? "No match" : status === "sent" ? "Sent" : status === "failed" ? "Failed" : status;
}

function renderActivity() {
  const rows = state.logs.filter((log) => state.logFilter === "all" || log.status === state.logFilter);
  const body = $("#log-body");
  body.innerHTML = rows.length ? rows.map((log) => `
    <tr>
      <td class="dim">${formatTime(log.created_at)}</td>
      <td><div class="contact">${avatar(log.sender_username, log.sender_id)}<strong>${escapeHtml(contactName(log.sender_username, log.sender_id))}</strong></div></td>
      <td>${channelChip(log.source)}</td>
      <td class="msg" title="${escapeHtml(log.incoming_text)}">${escapeHtml(log.incoming_text || "—")}</td>
      <td>${log.keyword ? `<span class="kw">${escapeHtml(log.keyword)}</span>` : '<span class="dim">—</span>'}</td>
      <td><span class="badge ${escapeHtml(log.status)}">${statusLabel(log.status)}</span>${log.error ? `<span class="err" title="${escapeHtml(log.error)}">${escapeHtml(log.error)}</span>` : ""}</td>
    </tr>`).join("") : `<tr class="empty-row"><td colspan="6">No events${state.logFilter === "all" ? " yet" : " with this status"}.</td></tr>`;
  hydrateIcons(body);
}

/* ---------- Settings ---------- */

function updateCommentReplyForm() {
  $("#comment-reply-count").textContent = $("#comment-reply-text").value.length;
  $("#comment-reply-form").classList.toggle("is-off", !$("#comment-reply-enabled").checked);
}

async function saveCommentReply(settings) {
  state.commentReply = await api("/api/settings/comment-reply", { method: "PUT", body: JSON.stringify(settings) });
  $("#comment-reply-enabled").checked = state.commentReply.enabled;
  $("#comment-reply-text").value = state.commentReply.text;
  updateCommentReplyForm();
}

/* ---------- Setup wizard ---------- */

const STEP_ORDER = ["app", "instagram", "secret", "webhook", "messages", "test"];

function setupSteps() {
  const s = state.setup;
  if (!s) return null;
  const tested = Boolean(s.firstSentAt);
  return {
    app: s.instagram.connected,
    instagram: s.instagram.connected,
    secret: s.appSecret.set,
    webhook: tested || Boolean(s.webhook.verifiedAt || s.webhook.lastEventAt),
    messages: tested || s.messagesAllowed,
    test: tested,
  };
}

function sourceNote(source) {
  return source === "secret" ? ' <span class="chip">Set by Worker secret</span>' : "";
}

function renderSetup() {
  const s = state.setup;
  const steps = setupSteps();
  if (!s || !steps) return;
  const doneCount = STEP_ORDER.filter((key) => steps[key]).length;
  const complete = doneCount === STEP_ORDER.length;
  const current = STEP_ORDER.find((key) => !steps[key]);

  if (state.replacingSecret) steps.secret = false;
  for (const el of $$(".step")) {
    el.classList.toggle("done", steps[el.dataset.step]);
    el.classList.toggle("current", el.dataset.step === current);
  }
  $("#setup-progress-label").textContent = complete ? "You're all set 🎉" : `${doneCount} of ${STEP_ORDER.length} steps done`;
  $("#setup-progress-sub").textContent = complete ? "TinyChat is live. Every matching comment gets its DM." : "Steps tick themselves off as TinyChat detects them.";
  $("#setup-progress-bar").style.width = `${(doneCount / STEP_ORDER.length) * 100}%`;
  $(".progress-card").classList.toggle("complete", complete);

  const badge = $("#setup-badge");
  badge.hidden = complete;
  badge.textContent = STEP_ORDER.length - doneCount;
  $("#setup-banner").hidden = complete;
  const ring = $("#banner-ring");
  ring.style.setProperty("--p", Math.round((doneCount / STEP_ORDER.length) * 100));
  ring.dataset.label = `${doneCount}/${STEP_ORDER.length}`;
  $("#banner-copy").textContent = `${STEP_ORDER.length - doneCount} step${STEP_ORDER.length - doneCount === 1 ? "" : "s"} left before your automations can reply.`;

  const ig = s.instagram;
  if (ig.connected) $("#token-error").textContent = "";
  if (s.appSecret.set && !state.replacingSecret) $("#secret-error").textContent = "";
  const connected = ig.connected && s.appSecret.set;
  $("#status-dot").classList.toggle("connected", connected);
  $("#status-label").textContent = connected ? (ig.username ? `@${ig.username}` : "Connected") : "Setup required";
  const expires = ig.authMode === "unified"
    ? (ig.expiresAt === "unknown" ? " · couldn't check when the token expires, so connect a new one within 60 days" : ig.expiresAt ? ` · token expires ${new Date(ig.expiresAt).toLocaleDateString()}, connect a new one before then` : ig.source === "dashboard" ? " · token doesn't expire" : "")
    : ig.expiresAt ? " · renews automatically" : "";
  $("#instagram-done").innerHTML = ig.connected
    ? `Connected as <b>${escapeHtml(ig.username ? "@" + ig.username : ig.userId)}</b>${expires}${sourceNote(ig.source)}${ig.source === "dashboard" ? ' · <button class="link-btn" type="button" id="disconnect-instagram">Disconnect</button>' : ""}`
    : "";
  $("#secret-done").innerHTML = s.appSecret.set ? `App secret saved${sourceNote(s.appSecret.source)}${s.appSecret.source === "dashboard" ? ' · <button class="link-btn" type="button" id="replace-secret">Replace</button>' : ""}` : "";

  renderLoginMode();
  $("#setup-webhook-url").textContent = `${location.origin}/webhook`;
  $("#setup-verify-token").textContent = s.webhook.verifyToken || "—";
  const verified = Boolean(s.webhook.verifiedAt || s.webhook.lastEventAt || s.firstSentAt);
  const evented = Boolean(s.webhook.lastEventAt || s.firstSentAt);
  $("#check-verified").className = verified ? "ok" : steps.secret ? "waiting" : "";
  $("#check-event").className = evented ? "ok" : verified ? "waiting" : "";
  $("#messages-allowed").checked = s.messagesAllowed || Boolean(s.firstSentAt);
  const live = state.rules.find((rule) => rule.enabled && rule.sources.includes("comment"));
  $("#test-keyword").textContent = live ? live.keyword : "your keyword";
  hydrateIcons($("#view-setup"));
}

/** Shows the instructions for the Meta setup page the user has: Unified login (newer apps) or Instagram login. */
function renderLoginMode() {
  const mode = state.loginMode || state.setup?.instagram.authMode || "unified";
  for (const radio of $$('input[name="login-mode"]')) radio.checked = radio.value === mode;
  for (const el of $$("[data-login]")) el.hidden = el.dataset.login !== mode;
}

let setupPoll = null;
function syncSetupPolling(viewName) {
  const steps = setupSteps();
  const shouldPoll = viewName === "setup" && steps && !steps.test && state.token;
  if (shouldPoll && !setupPoll) setupPoll = setInterval(() => loadSetup().catch(() => {}), 5000);
  if (!shouldPoll && setupPoll) { clearInterval(setupPoll); setupPoll = null; }
}

async function submitSetup(path, body, errorEl, button) {
  errorEl.textContent = "";
  button.disabled = true;
  try {
    const result = await api(path, { method: "PUT", body: JSON.stringify(body) });
    await Promise.all([loadSetup(), loadStatus()]);
    return result;
  } catch (error) {
    errorEl.textContent = error.message;
    return null;
  } finally {
    button.disabled = false;
  }
}

/* ---------- Builder ---------- */

const builder = $("#builder");
const canvas = $("#canvas");
const flow = $("#flow");
const view = { x: 0, y: 0, k: 1 };
const stacked = window.matchMedia("(max-width: 860px)");
const NODE_LAYOUT = { "node-trigger": [0, 0], "node-dm": [390, 40], "node-public": [780, 80] };

function openBuilder(param, templateKey) {
  if (param === "new") {
    const template = TEMPLATES.find((t) => t.key === templateKey) || TEMPLATES[0];
    state.draft = { id: null, keyword: "", reply: "", matchMode: "word", sources: [...template.sources], enabled: true };
  } else {
    const rule = state.rules.find((r) => r.id === Number(param));
    if (!rule) {
      if (state.loaded) { showToast("That automation no longer exists"); location.hash = "#automations"; }
      return;
    }
    state.draft = { ...rule, sources: [...rule.sources] };
  }
  state.publicDraft = { ...state.commentReply };
  state.dirty = false;

  $("#b-keyword").value = state.draft.keyword;
  $("#b-reply").value = state.draft.reply;
  $("#b-enabled").checked = state.draft.enabled;
  $("#b-public-enabled").checked = state.publicDraft.enabled;
  $("#b-public-text").value = state.publicDraft.text;
  $("#builder-error").textContent = "";
  $("#builder-delete").hidden = !state.draft.id;

  for (const [id, [x, y]] of Object.entries(NODE_LAYOUT)) Object.assign($(`#${id}`).style, { left: `${x}px`, top: `${y}px` });
  builder.hidden = false;
  document.body.style.overflow = "hidden";
  renderBuilder();
  requestAnimationFrame(() => { drawEdges(); fitView(); });
  if (!state.draft.id) setTimeout(() => $("#b-keyword").focus({ preventScroll: true }), 50);
}

function closeBuilder() {
  builder.hidden = true;
  document.body.style.overflow = "";
  state.draft = null;
  state.dirty = false;
}

function markDirty() {
  state.dirty = true;
  renderBuilder();
}

function renderBuilder() {
  const d = state.draft;
  if (!d) return;
  const kw = d.keyword.trim();
  $("#builder-name").textContent = d.id ? (kw ? kw.toUpperCase() : "Untitled") : kw ? `New: ${kw.toUpperCase()}` : "New automation";
  const pill = $("#builder-status");
  pill.textContent = !d.id ? "Draft" : d.enabled ? "Live" : "Paused";
  pill.classList.toggle("live", Boolean(d.id && d.enabled));
  $("#builder-unsaved").hidden = !state.dirty;

  $("#opt-comment").classList.toggle("on", d.sources.includes("comment"));
  $("#opt-dm").classList.toggle("on", d.sources.includes("dm"));
  $("#b-src-comment").checked = d.sources.includes("comment");
  $("#b-src-dm").checked = d.sources.includes("dm");
  for (const button of $$("#b-match button")) button.classList.toggle("active", button.dataset.mode === d.matchMode);
  $("#b-match-hint").textContent = MATCH_HINTS[d.matchMode]((kw || "swipe").toLowerCase());
  $("#b-reply-count").textContent = d.reply.length;
  $("#node-public").hidden = !d.sources.includes("comment");
  $("#node-public").style.opacity = state.publicDraft.enabled ? "1" : ".65";

  renderPreview();
  drawEdges();
}

function linkify(text) {
  return escapeHtml(text).replace(/(https?:\/\/[^\s<]+)/g, '<span class="lnk">$1</span>').replace(/\n/g, "<br>");
}

function renderPreview() {
  const d = state.draft;
  const phone = $("#phone");
  const comment = d.sources.includes("comment");
  const dm = d.sources.includes("dm");
  if (!comment && !dm) {
    phone.innerHTML = `<div class="phone-empty">Choose a trigger to see the preview.</div>`;
    return;
  }
  const kw = d.keyword.trim() || "keyword";
  const url = d.reply.match(/https?:\/\/[^\s]+/)?.[0];
  const pub = state.publicDraft;
  let html = `<div class="notch"><span></span></div>`;
  if (comment) {
    html += `
      <div class="ig-post-head"><span class="pa">Y</span>yourbrand</div>
      <div class="ig-post-img"><span>Comment<br><em>${escapeHtml(kw.toUpperCase())}</em><br>for the link</span></div>
      <div class="ig-c"><span class="pa fan">S</span><p><b>sam.builds</b> ${escapeHtml(kw)}</p></div>
      ${pub.enabled && pub.text.trim() ? `<div class="ig-c reply"><span class="pa">Y</span><p><b>yourbrand</b> ${escapeHtml(pub.text)}</p></div>` : ""}
      <div class="phone-divider">then in their inbox</div>`;
  }
  html += `
    <div class="dm">
      <div class="dm-head"><span class="pa">Y</span><div>yourbrand<small>Business chat</small></div></div>
      <div class="thread">
        ${comment ? `<div class="dm-context">Replied to your comment</div>` : `<div class="msg out">${escapeHtml(kw)}</div>`}
        <div class="msg in">${d.reply.trim() ? linkify(d.reply.trim()) : '<span class="ph">Write your message in the Send Message step</span>'}</div>
        ${url ? `<div class="link-card"><div><i data-icon="link"></i></div><p>${escapeHtml(url.replace(/^https?:\/\//, ""))}</p></div>` : ""}
      </div>
    </div>`;
  phone.innerHTML = html;
  hydrateIcons(phone);
}

// Port centre in unscaled flow coordinates.
function portPoint(node, selector) {
  const port = $(selector, node).getBoundingClientRect();
  const origin = flow.getBoundingClientRect();
  return {
    x: (port.left + port.width / 2 - origin.left) / view.k,
    y: (port.top + port.height / 2 - origin.top) / view.k,
  };
}

function drawEdges() {
  if (builder.hidden || stacked.matches) return;
  const links = [["node-trigger", "node-dm"], ["node-dm", "node-public"]];
  $("#edges").innerHTML = links.map(([from, to]) => {
    const a = $(`#${from}`);
    const b = $(`#${to}`);
    if (a.hidden || b.hidden) return "";
    const p = portPoint(a, ".port.out");
    const q = portPoint(b, ".port.in");
    const bend = Math.max(60, Math.abs(q.x - p.x) / 2);
    return `<path d="M${p.x} ${p.y} C${p.x + bend} ${p.y}, ${q.x - bend} ${q.y}, ${q.x} ${q.y}"/>`;
  }).join("");
}

function applyView() {
  flow.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  canvas.style.backgroundSize = `${22 * view.k}px ${22 * view.k}px`;
  canvas.style.backgroundPosition = `${view.x}px ${view.y}px`;
}

function fitView() {
  if (stacked.matches) return;
  const nodes = $$(".node", flow).filter((n) => !n.hidden);
  const minX = Math.min(...nodes.map((n) => n.offsetLeft));
  const minY = Math.min(...nodes.map((n) => n.offsetTop));
  const maxX = Math.max(...nodes.map((n) => n.offsetLeft + n.offsetWidth));
  const maxY = Math.max(...nodes.map((n) => n.offsetTop + n.offsetHeight));
  const pad = 56;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  view.k = Math.min(1, Math.max(0.4, Math.min((w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxY - minY))));
  view.x = (w - (maxX - minX) * view.k) / 2 - minX * view.k;
  view.y = Math.max(pad, (h - (maxY - minY) * view.k) / 2 - 30) - minY * view.k;
  applyView();
}

function zoomBy(factor, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) {
  const k = Math.min(1.6, Math.max(0.4, view.k * factor));
  view.x = cx - (cx - view.x) * (k / view.k);
  view.y = cy - (cy - view.y) * (k / view.k);
  view.k = k;
  applyView();
}

function setupCanvas() {
  let drag = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || stacked.matches) return;
    const node = event.target.closest(".node");
    if (node) {
      const head = event.target.closest("[data-drag]");
      if (!head || event.target.closest("input, label, button")) return;
      drag = { type: "node", node, sx: event.clientX, sy: event.clientY, ox: node.offsetLeft, oy: node.offsetTop };
      node.classList.add("dragging");
    } else if (!event.target.closest(".canvas-tools")) {
      drag = { type: "pan", sx: event.clientX, sy: event.clientY, ox: view.x, oy: view.y };
      canvas.classList.add("panning");
    } else {
      return;
    }
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.sx;
    const dy = event.clientY - drag.sy;
    if (drag.type === "pan") {
      view.x = drag.ox + dx;
      view.y = drag.oy + dy;
      applyView();
    } else {
      drag.node.style.left = `${drag.ox + dx / view.k}px`;
      drag.node.style.top = `${drag.oy + dy / view.k}px`;
      drawEdges();
    }
  });
  const end = () => {
    if (!drag) return;
    drag.node?.classList.remove("dragging");
    canvas.classList.remove("panning");
    drag = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("wheel", (event) => {
    if (stacked.matches || event.target.closest("textarea")) return;
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      zoomBy(Math.exp(-event.deltaY * 0.01), event.clientX - rect.left, event.clientY - rect.top);
    } else {
      view.x -= event.deltaX;
      view.y -= event.deltaY;
      applyView();
    }
  }, { passive: false });
  $("#zoom-in").addEventListener("click", () => zoomBy(1.2));
  $("#zoom-out").addEventListener("click", () => zoomBy(1 / 1.2));
  $("#zoom-fit").addEventListener("click", fitView);
  new ResizeObserver(drawEdges).observe($("#node-dm"));
  new ResizeObserver(drawEdges).observe($("#node-trigger"));
  window.addEventListener("resize", () => { if (!builder.hidden) { drawEdges(); fitView(); } });
}

async function saveDraft() {
  const d = state.draft;
  const error = $("#builder-error");
  error.textContent = "";
  if (!d.sources.length) return (error.textContent = "Pick at least one trigger: comments, DMs, or both.");
  if (!d.keyword.trim()) { $("#b-keyword").focus(); return (error.textContent = "Add the keyword people should type."); }
  if (!d.reply.trim()) { $("#b-reply").focus(); return (error.textContent = "Write the message TinyChat should send."); }

  const button = $("#builder-save");
  button.disabled = true;
  try {
    const payload = { keyword: d.keyword, reply: d.reply, matchMode: d.matchMode, sources: d.sources, enabled: d.enabled };
    let id = d.id;
    if (id) await api(`/api/rules/${id}`, { method: "PUT", body: JSON.stringify(payload) });
    else id = (await api("/api/rules", { method: "POST", body: JSON.stringify(payload) })).id;

    const pub = state.publicDraft;
    if (pub.enabled !== state.commentReply.enabled || pub.text.trim() !== state.commentReply.text) {
      if (!pub.text.trim()) throw new Error("The public comment reply can't be empty.");
      await saveCommentReply({ enabled: pub.enabled, text: pub.text });
    }

    await loadRules();
    state.dirty = false;
    showToast(d.id ? "Automation saved" : d.enabled ? "Automation is live" : "Automation saved as paused");
    if (!d.id) location.replace(`#automations/${id}`);
    else openBuilder(String(id));
  } catch (err) {
    error.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}

async function deleteDraft() {
  const d = state.draft;
  if (!d?.id || !confirm(`Delete the ${d.keyword.toUpperCase()} automation? Its activity history stays.`)) return;
  try {
    await api(`/api/rules/${d.id}`, { method: "DELETE" });
    state.dirty = false;
    await loadRules();
    showToast("Automation deleted");
    location.hash = "#automations";
  } catch (err) {
    $("#builder-error").textContent = err.message;
  }
}

function leaveBuilder() {
  if (state.dirty && !confirm("Discard your unsaved changes?")) return;
  state.dirty = false;
  location.hash = "#automations";
}

/* ---------- Routing & auth ---------- */

function route() {
  const [name = "home", param, extra] = location.hash.slice(1).split("/");
  const viewName = ["home", "contacts", "automations", "activity", "settings", "setup"].includes(name) ? name : "home";
  for (const section of $$(".view")) section.classList.toggle("active", section.id === `view-${viewName}`);
  for (const link of $$("[data-nav]")) link.classList.toggle("active", link.dataset.nav === viewName);

  if (viewName === "automations" && param) {
    const current = state.draft ? String(state.draft.id ?? "new") : null;
    if (builder.hidden || current !== param) openBuilder(param, extra);
  } else if (!builder.hidden) {
    closeBuilder();
  }
  if (viewName === "activity" && state.loaded) loadLogs().catch((e) => showToast(e.message));
  if (viewName === "setup" && state.loaded) loadSetup().catch((e) => showToast(e.message));
  syncSetupPolling(viewName);
}

function lock() {
  state.token = "";
  try { sessionStorage.removeItem("tinychat_admin"); } catch {}
  showLogin();
}

/* ---------- Events ---------- */

function bindEvents() {
  window.addEventListener("hashchange", route);
  window.addEventListener("beforeunload", (event) => { if (state.dirty) event.preventDefault(); });

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-new-automation]")) templateDialog.showModal();
    if (event.target.closest("[data-template]") && templateDialog.open) templateDialog.close();
    if (event.target.closest("[data-stop]")) return;
    const row = event.target.closest("[data-open]");
    if (row) location.hash = `#automations/${row.dataset.open}`;
  });
  $("#automations-body").addEventListener("change", (event) => {
    const toggle = event.target.closest("[data-toggle]");
    if (toggle) toggleRule(Number(toggle.dataset.toggle), toggle.checked);
  });

  $("#rule-tabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-tab]");
    if (!tab) return;
    state.ruleTab = tab.dataset.tab;
    for (const b of $$("#rule-tabs button")) b.classList.toggle("active", b === tab);
    renderAutomations();
  });
  $("#rule-search").addEventListener("input", renderAutomations);
  $("#contact-search").addEventListener("input", renderContacts);
  $("#log-tabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-filter]");
    if (!tab) return;
    state.logFilter = tab.dataset.filter;
    for (const b of $$("#log-tabs button")) b.classList.toggle("active", b === tab);
    renderActivity();
  });
  $("#refresh-logs").addEventListener("click", () => Promise.all([loadLogs(), loadOverview(), loadContacts()]).then(() => showToast("Activity refreshed")).catch((e) => showToast(e.message)));
  $("#lock-button").addEventListener("click", lock);
  $("#copy-webhook").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/webhook`); showToast("Webhook URL copied"); } catch { showToast("Couldn't copy. Select the URL instead."); }
  });

  $("#comment-reply-text").addEventListener("input", updateCommentReplyForm);
  $("#comment-reply-enabled").addEventListener("change", updateCommentReplyForm);
  $("#comment-reply-form").addEventListener("submit", (event) => {
    event.preventDefault();
    saveCommentReply({ enabled: $("#comment-reply-enabled").checked, text: $("#comment-reply-text").value })
      .then(() => showToast(state.commentReply.enabled ? "Public reply saved" : "Public replies switched off"))
      .catch((e) => showToast(e.message));
  });
  $("#test-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const result = $("#test-result");
    try {
      const data = await api("/api/test-match", { method: "POST", body: JSON.stringify({ text: $("#test-text").value, source: $("#test-source").value }) });
      result.classList.toggle("hit", Boolean(data.match));
      result.innerHTML = data.match ? `✓ Matches <span class="kw">${escapeHtml(data.match.keyword)}</span>. TinyChat would send that DM.` : "No live automation matches this message.";
    } catch (error) {
      showToast(error.message);
    }
  });

  // Setup wizard
  for (const radio of $$('input[name="login-mode"]')) {
    radio.addEventListener("change", () => { state.loginMode = radio.value; renderLoginMode(); });
  }
  $("#token-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = { accessToken: $("#token-input").value };
    const accountId = $("#account-id-input").value.trim();
    if (accountId) body.instagramUserId = accountId;
    const result = await submitSetup("/api/setup/instagram", body, $("#token-error"), event.submitter || $("#token-form button"));
    if (result) { $("#token-input").value = ""; $("#account-id-input").value = ""; showToast(`Connected as @${result.username}`); }
  });
  $("#secret-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const result = await submitSetup("/api/setup/app-secret", { appSecret: $("#secret-input").value }, $("#secret-error"), event.submitter || $("#secret-form button"));
    if (result) { state.replacingSecret = false; $("#secret-input").value = ""; renderSetup(); showToast("App secret saved"); }
  });
  $("#messages-allowed").addEventListener("change", (event) => {
    api("/api/setup/checklist", { method: "PUT", body: JSON.stringify({ messagesAllowed: event.target.checked }) })
      .then(loadSetup).catch((e) => showToast(e.message));
  });
  $("#view-setup").addEventListener("click", async (event) => {
    const copy = event.target.closest("[data-copy]");
    if (copy) {
      const value = copy.dataset.copy === "webhook" ? `${location.origin}/webhook` : state.setup?.webhook.verifyToken;
      try { await navigator.clipboard.writeText(value); showToast(copy.dataset.copy === "webhook" ? "Callback URL copied" : "Verify token copied"); } catch { showToast("Couldn't copy. Select the text instead."); }
    }
    if (event.target.closest("#disconnect-instagram")) {
      if (!confirm("Disconnect this Instagram account? Automations stop replying until you connect again.")) return;
      try { await api("/api/setup/instagram", { method: "DELETE" }); await Promise.all([loadSetup(), loadStatus()]); showToast("Instagram disconnected"); } catch (e) { showToast(e.message); }
    }
    if (event.target.closest("#replace-secret")) {
      state.replacingSecret = true;
      renderSetup();
      $("#secret-input").focus();
    }
  });

  // Builder inputs
  $("#builder-back").addEventListener("click", leaveBuilder);
  $("#builder-save").addEventListener("click", saveDraft);
  $("#builder-delete").addEventListener("click", deleteDraft);
  $("#b-keyword").addEventListener("input", (e) => { state.draft.keyword = e.target.value; markDirty(); });
  $("#b-reply").addEventListener("input", (e) => { state.draft.reply = e.target.value; markDirty(); });
  $("#b-enabled").addEventListener("change", (e) => { state.draft.enabled = e.target.checked; markDirty(); });
  $("#b-public-enabled").addEventListener("change", (e) => { state.publicDraft.enabled = e.target.checked; markDirty(); });
  $("#b-public-text").addEventListener("input", (e) => { state.publicDraft.text = e.target.value; markDirty(); });
  for (const [id, source] of [["#b-src-comment", "comment"], ["#b-src-dm", "dm"]]) {
    $(id).addEventListener("change", (e) => {
      const set = new Set(state.draft.sources);
      e.target.checked ? set.add(source) : set.delete(source);
      state.draft.sources = ["comment", "dm"].filter((s) => set.has(s));
      markDirty();
    });
  }
  $("#b-match").addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (!button) return;
    state.draft.matchMode = button.dataset.mode;
    markDirty();
  });
  document.addEventListener("keydown", (event) => {
    if (builder.hidden) return;
    if ((event.metaKey || event.ctrlKey) && event.key === "s") { event.preventDefault(); saveDraft(); }
  });

  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    state.token = $("#admin-token").value.trim();
    try {
      await loadStatus();
      try { sessionStorage.setItem("tinychat_admin", state.token); } catch {}
      loginDialog.close();
      $("#login-error").textContent = "";
      await loadAll();
    } catch (error) {
      $("#login-error").textContent = error.message;
    }
  });
}

/* ---------- Boot ---------- */

$("#home-templates").innerHTML = TEMPLATES.map(templateCard).join("");
$("#dialog-templates").innerHTML = TEMPLATES.map(templateCard).join("");
hydrateIcons();
bindEvents();
setupCanvas();
renderChart();
route();
if (state.token) loadAll();
else showLogin();

async function showLogin() {
  try {
    const health = await (await fetch("/api/health")).json();
    $("#no-admin").hidden = health.adminConfigured;
    $("#login-form").hidden = !health.adminConfigured;
  } catch {}
  if (!loginDialog.open) loginDialog.showModal();
}
