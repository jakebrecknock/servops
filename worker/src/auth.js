// Sign-in for ServOps.
// - Office (managers, warehouse): a 6-digit code emailed through Resend.
// - Crew: an invite link or QR from their manager plus their name; no email needed.
// - Demo: a throwaway account that owns one sample venue for 48 hours.
// Tokens are random 32-byte values; only their SHA-256 hashes are stored.
import { str, ROLES, OFFICE } from "../../docs/core.js";

const enc = new TextEncoder();
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async s => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
export const newId = () => rand(9).replace(/[-_]/g, "x");

export const DAY = 864e5;
const SESSION_MS = { email: 30 * DAY, invite: 120 * DAY, demo: 2 * DAY };
const EMAIL_CODE_MS = 10 * 60e3, RESEND_WAIT_MS = 60e3, HOUR = 3600e3, MAX_TRIES = 5, MAX_CODES_PER_HOUR = 5;

export const today = () => new Date().toISOString().slice(0, 10);
export async function bump(env, key, by = 1) {
  const r = await env.DB.prepare("INSERT INTO counters (day, key, n) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET n = n + ? RETURNING n").bind(today(), key, by, by).first();
  return r ? r.n : by;
}
export const counted = async (env, key) => ((await env.DB.prepare("SELECT n FROM counters WHERE day = ? AND key = ?").bind(today(), key).first()) || { n: 0 }).n;

// Names: letters in any language, spaces, hyphens, apostrophes and periods.
export function cleanName(v) {
  const n = str(v, 60);
  if (n.length < 2) return { ok: false, error: "name_short" };
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(n)) return { ok: false, error: "name_chars" };
  return { ok: true, name: n };
}
export const cleanEmail = v => {
  const e = String(v || "").trim().toLowerCase();
  return e.length <= 200 && /^[^\s@<>",;:()]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/.test(e) && !e.includes("..") ? e : "";
};

export async function newSession(env, user) {
  const token = rand(), now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(await sha256(token), user.id, now, now + (SESSION_MS[user.kind] || SESSION_MS.email)).run();
  return token;
}

export async function makeUser(env, kind, { email = "", name = "" } = {}) {
  const u = { id: newId(), kind, email, name, created_at: Date.now() };
  await env.DB.prepare("INSERT INTO users (id, kind, email, name, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)").bind(u.id, kind, email, name, u.created_at, u.created_at).run();
  return u;
}

export async function currentUser(env, request) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{20,})$/)
    // Browsers can't set headers on a WebSocket, so the token rides in the subprotocol list: "servops, <token>".
    || (request.headers.get("Sec-WebSocket-Protocol") || "").match(/^servops,\s*([A-Za-z0-9_-]{20,})$/);
  if (!m) return null;
  const h = await sha256(m[1]), now = Date.now();
  const u = await env.DB.prepare("SELECT u.*, s.token_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?").bind(h, now).first();
  if (u && u.last_seen < now - HOUR) await env.DB.prepare("UPDATE users SET last_seen = ? WHERE id = ?").bind(now, u.id).run();
  return u || null;
}

export const logout = (env, user) => env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(user.token_hash).run();

// ---------- email codes ----------
export const emailOn = env => !!(env.RESEND_API_KEY && env.EMAIL_FROM) || env.DEV_SHOW_CODES === "true";
const sixDigits = () => { const a = new Uint32Array(1); let n; do { crypto.getRandomValues(a); n = a[0]; } while (n >= 4294000000); return String(n % 1e6).padStart(6, "0"); };
const codeHash = (email, code) => sha256("email-code:" + email + ":" + code);

// Returns [status, body]. The reply is the same whether or not an account exists.
export async function emailStart(env, body) {
  if (!emailOn(env)) return [503, { error: "email_unavailable" }];
  const email = cleanEmail(body.email);
  if (!email) return [400, { error: "bad_email" }];
  const now = Date.now();
  const row = await env.DB.prepare("SELECT * FROM email_codes WHERE email = ?").bind(email).first();
  if (row && now - row.created_at < RESEND_WAIT_MS) return [429, { error: "wait", retryIn: Math.ceil((RESEND_WAIT_MS - (now - row.created_at)) / 1000) }];
  const inWindow = row && now - row.window_start < HOUR;
  if (inWindow && row.sends >= MAX_CODES_PER_HOUR) return [429, { error: "too_many_codes" }];
  if ((await counted(env, "email")) >= parseInt(env.EMAIL_DAILY_LIMIT || "95", 10)) return [503, { error: "email_limit" }];
  const code = sixDigits();
  let dev = null;
  if (env.DEV_SHOW_CODES === "true" && !env.RESEND_API_KEY) dev = code; // local development only; never set in production
  else {
    const r = await fetch((env.EMAIL_TEST_BASE || "https://api.resend.com") + "/emails", {
      method: "POST", headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], subject: code + " is your ServOps sign-in code",
        text: "Your ServOps sign-in code is " + code + ".\n\nIt works for 10 minutes. If you didn't ask for it, ignore this email: nobody can sign in without the code.\n" })
    }).catch(() => null);
    if (!r || !r.ok) return [502, { error: "email_failed" }];
  }
  await bump(env, "email");
  await env.DB.prepare(`INSERT INTO email_codes (email, code_hash, attempts, sends, window_start, created_at, expires_at) VALUES (?, ?, 0, 1, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0, created_at = excluded.created_at, expires_at = excluded.expires_at,
      sends = CASE WHEN ? THEN email_codes.sends + 1 ELSE 1 END, window_start = CASE WHEN ? THEN email_codes.window_start ELSE excluded.window_start END`)
    .bind(email, await codeHash(email, code), now, now, now + EMAIL_CODE_MS, inWindow ? 1 : 0, inWindow ? 1 : 0).run();
  return [200, { ok: true, resendIn: RESEND_WAIT_MS / 1000, ...(dev ? { devCode: dev } : {}) }];
}

export async function emailVerify(env, body, current) {
  if (!emailOn(env)) return [503, { error: "email_unavailable" }];
  const email = cleanEmail(body.email), code = String(body.code || "").replace(/\D/g, "");
  if (!email || code.length !== 6) return [400, { error: "wrong_code" }];
  const now = Date.now();
  // The try is counted before the code is compared, in one statement, so guesses sent at once can't each see "no tries used".
  const row = await env.DB.prepare("UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? AND attempts < ? AND expires_at >= ? AND code_hash != '' RETURNING code_hash, attempts").bind(email, MAX_TRIES, now).first();
  if (!row) {
    const old = await env.DB.prepare("SELECT attempts, expires_at FROM email_codes WHERE email = ?").bind(email).first();
    return [400, { error: old && old.expires_at >= now && old.attempts >= MAX_TRIES ? "too_many_tries" : "code_expired" }];
  }
  if (await codeHash(email, code) !== row.code_hash) { const left = MAX_TRIES - row.attempts; return [400, left > 0 ? { error: "wrong_code", left } : { error: "too_many_tries" }]; }
  const spent = await env.DB.prepare("UPDATE email_codes SET code_hash = '', expires_at = 0 WHERE email = ? AND code_hash = ?").bind(email, row.code_hash).run();
  if (!spent.meta || !spent.meta.changes) return [400, { error: "code_expired" }];
  let user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  if (!user && current && current.kind !== "email") {
    // A crew or demo account adding an email keeps its venues and becomes an office-capable account.
    await env.DB.prepare("UPDATE users SET kind = 'email', email = ? WHERE id = ?").bind(email, current.id).run();
    user = { ...current, kind: "email", email };
  }
  if (!user) user = await makeUser(env, "email", { email });
  return [200, { token: await newSession(env, user) }];
}

// ---------- invites ----------
export async function createInvite(env, venueId, by, body) {
  const role = ROLES.includes(body.role) ? body.role : "crew";
  const code = rand(18), days = Math.min(Math.max(parseInt(body.days, 10) || 7, 1), 30), uses = Math.min(Math.max(parseInt(body.uses, 10) || 25, 1), 200);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM invites WHERE venue_id = ? AND expires_at > ?").bind(venueId, Date.now()).first();
  if (n.n >= 50) return [429, { error: "too_many_invites" }];
  await env.DB.prepare("INSERT INTO invites (code_hash, venue_id, role, label, uses_left, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(await sha256("invite:" + code), venueId, role, str(body.label, 60), uses, Date.now() + days * DAY, by.id, Date.now()).run();
  return [200, { code, role, uses, expiresAt: Date.now() + days * DAY }];
}

// Joining with an invite. Office roles need an emailed sign-in first; crew just give a name.
// Returns [status, body, {venueId, userId}].
export async function joinInvite(env, body, current) {
  const h = await sha256("invite:" + String(body.code || "").slice(0, 64));
  const inv = await env.DB.prepare("SELECT i.*, v.name AS venue_name FROM invites i JOIN venues v ON v.id = i.venue_id WHERE i.code_hash = ?").bind(h).first();
  if (!inv || inv.expires_at < Date.now() || inv.uses_left < 1) return [400, { error: "invite_invalid" }];
  if (OFFICE.includes(inv.role) && (!current || current.kind !== "email")) return [401, { error: "email_required", role: inv.role, venue: inv.venue_name }];
  const nm = cleanName(body.name || (current && current.name) || "");
  if (!nm.ok) return [400, { error: nm.error }];
  // Spend one use atomically so a burst of joins can't overrun the limit.
  const spent = await env.DB.prepare("UPDATE invites SET uses_left = uses_left - 1 WHERE code_hash = ? AND uses_left > 0").bind(h).run();
  if (!spent.meta.changes) return [400, { error: "invite_invalid" }];
  let user = current, token = null;
  if (!user) { user = await makeUser(env, "invite", { name: nm.name }); token = await newSession(env, user); }
  else if (!user.name) await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(nm.name, user.id).run();
  const old = await env.DB.prepare("SELECT role FROM members WHERE venue_id = ? AND user_id = ?").bind(inv.venue_id, user.id).first();
  // Joining never lowers a role someone already has (a manager scanning the crew QR stays a manager).
  const rank = r => ROLES.indexOf(r);
  const role = old && rank(old.role) > rank(inv.role) ? old.role : inv.role;
  await env.DB.prepare("INSERT INTO members (venue_id, user_id, role, name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(venue_id, user_id) DO UPDATE SET role = excluded.role, name = excluded.name")
    .bind(inv.venue_id, user.id, role, nm.name, Date.now()).run();
  return [200, { ok: true, venueId: inv.venue_id, venue: inv.venue_name, role, ...(token ? { token } : {}) }, { venueId: inv.venue_id, userId: user.id }];
}
