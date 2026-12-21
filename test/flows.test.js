// End-to-end write flows against the real server on a scratch database: signup, profile, portfolio, articles,
// credential verification, reviews, password reset and the blog editor. Complements smoke.test.js (read paths).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashToken } from '../lib/passwordReset.js';

const PORT = 3298;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'layered-flows-'));
const env = { ...process.env, PORT: String(PORT), DB_PATH: path.join(TMP, 'app.db'), UPLOAD_DIR: path.join(TMP, 'uploads'), ADMIN_EMAILS: 'admin@flows.test', CONTACT_EMAIL: 'account-support@flows.test', NODE_ENV: 'test' };
const LOG = path.join(process.cwd(), 'data', 'notifications.log');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const tag = Date.now().toString(36);
const firmEmail = `firm-${tag}@flows.test`;
const homeEmail = `home-${tag}@flows.test`;
let server;
let firm = '';
let admin = '';

const form = (obj) => new URLSearchParams(obj).toString();
async function waitUp() {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(BASE + '/')).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}
const cookieOf = (res) => (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const req = (method, p, { cookie = '', body, headers = {} } = {}) => fetch(BASE + p, { method, body, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...headers } });
const post = (p, cookie, obj) => req('POST', p, { cookie, body: form(obj), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const loc = (res) => decodeURIComponent(res.headers.get('location') || '');
const lastInLog = (re, needle) => {
  const text = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '';
  const blocks = text.split(/\n(?=\[\d{4}-)/).filter((b) => !needle || b.includes(needle));
  const m = [...blocks.join('\n').matchAll(re)].pop();
  return m && m[1];
};

const rowOf = async (name) => (await (await req('GET', '/dashboard/accounts', { cookie: admin })).text()).split('<tr>').find((r) => r.includes(`<strong>${name}</strong>`)) || '';
const idOf = (row) => /\/dashboard\/accounts\/(\d+)\//.exec(row)[1];
const approve = async (name, action = 'approve', cookie = admin) => post(`/dashboard/accounts/${idOf(await rowOf(name))}/${action}`, cookie, {});

before(async () => {
  spawnSync(process.execPath, ['scripts/seed.js'], { env });
  server = spawn(process.execPath, ['server.js'], { env, stdio: 'ignore' });
  await waitUp();
  const f = await post('/signup', '', { company_name: `Flow Studio ${tag}`, contact_name: 'Flo', email: firmEmail, password: 'Passw0rd!flow', phone: '91234567', property_types: 'HDB', styles: 'Minimalist' });
  firm = cookieOf(f);
  const a = await post('/signup', '', { company_name: `Admin Studio ${tag}`, email: 'admin@flows.test', password: 'Passw0rd!admin' });
  admin = cookieOf(a);
  assert.ok(firm.includes('session=') && admin.includes('session='), 'signups should log in');
  // New firms wait for approval, so nothing is public yet.
  assert.equal((await req('GET', `/designers/flow-studio-${tag}`)).status, 404, 'a new firm is not listed');
  assert.match(loc(await approve(`Flow Studio ${tag}`)), /now listed/);
  assert.match(loc(await approve(`Admin Studio ${tag}`)), /now listed/);
});
after(async () => {
  // Windows keeps the database file locked until the server has really exited.
  if (server && server.exitCode === null) { const gone = new Promise((r) => server.once('exit', r)); server.kill(); await gone; }
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('the public listing confirmation link needs a deliberate POST and the queue is admin-only', async () => {
  const database = new DatabaseSync(env.DB_PATH);
  const token = 'a'.repeat(64);
  try {
    database.prepare(`
      INSERT INTO listing_invites (company_name, firm_key, email, consent_version, token_hash, requested_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('Listing Test Studio', 'listing-test', 'test@listing.test', 'test', hashToken(token), Date.now());
    const p = `/for-designers/invite/${token}`;
    const peek = await req('GET', p);
    assert.equal(peek.status, 200);
    assert.equal(peek.headers.get('referrer-policy'), 'no-referrer');
    assert.match(await peek.text(), /Confirm my request/);
    assert.equal(database.prepare('SELECT confirmed_at FROM listing_invites WHERE email = ?').get('test@listing.test').confirmed_at, null);
    assert.equal((await post(p, '', { action: 'confirm' })).status, 303);
    const privatePath = '/dashboard/listing-invites';
    assert.equal((await req('GET', privatePath)).status, 302);
    assert.equal((await req('GET', privatePath, { cookie: firm })).status, 403);
    assert.match(await (await req('GET', privatePath, { cookie: admin })).text(), /1 of 50.*Listing Test Studio/s);
    assert.equal((await post(p, '', { action: 'withdraw' })).status, 303);
    assert.match(await (await req('GET', privatePath, { cookie: admin })).text(), /0 of 50/);
  } finally {
    database.close();
  }
});

test('profile saves with credentials', async () => {
  const fd = new FormData();
  fd.set('company_name', `Flow Studio ${tag}`); fd.set('bio', 'We design homes.'); fd.set('hdb_licence_no', 'HB12345678'); fd.set('casetrust', 'casetrust');
  fd.append('property_types', 'HDB');
  const r = await req('POST', '/dashboard/profile', { cookie: firm, body: fd });
  assert.equal(r.status, 302);
  assert.match(loc(r), /Profile updated/);
});

test('portfolio: add, edit and delete a project with photos', async () => {
  const fd = new FormData();
  fd.set('title', 'Flow BTO'); fd.set('rights', 'on'); fd.set('photo_credit', 'Photo: Flow');
  fd.append('photos', new Blob([PNG], { type: 'image/png' }), 'a.png');
  fd.append('photos', new Blob([PNG], { type: 'image/png' }), 'b.png');
  const add = await req('POST', '/dashboard/projects', { cookie: firm, body: fd });
  assert.match(loc(add), /Project added/);
  const list = await (await req('GET', '/dashboard/projects', { cookie: firm })).text();
  const id = /\/dashboard\/projects\/(\d+)\/edit/.exec(list)[1];
  assert.match(list, /2 photos/);
  assert.equal((await req('GET', `/dashboard/projects/${id}/edit`, { cookie: firm })).status, 200);

  const edit = new FormData();
  edit.set('title', 'Flow BTO edited'); edit.set('description', 'Edited description');
  const upd = await req('POST', `/dashboard/projects/${id}`, { cookie: firm, body: edit });
  assert.match(loc(upd), /Project updated/);
  const profile = await (await req('GET', `/designers/flow-studio-${tag}`)).text();
  assert.match(profile, /Flow BTO edited/);

  const rejected = new FormData();
  rejected.set('title', 'Bad file'); rejected.set('rights', 'on');
  rejected.append('photos', new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' }), 'x.svg');
  assert.match(loc(await req('POST', '/dashboard/projects', { cookie: firm, body: rejected })), /not accepted/);

  const del = await post(`/dashboard/projects/${id}/delete`, firm, {});
  assert.match(loc(del), /Project removed/);
});

test('articles: draft, submit, admin approves, public page', async () => {
  const body = Array(130).fill('Ask for a written scope and compare itemised quotes carefully.').join(' ');
  const save = await post('/dashboard/articles/save', firm, { title: `Flow article ${tag}`, excerpt: 'A practical note from our studio on hiring well.', body, intent: 'submit' });
  assert.match(loc(save), /Submitted/);
  const queue = await (await req('GET', '/dashboard/blog', { cookie: admin })).text();
  const id = new RegExp(`/dashboard/articles/(\\d+)/approve`).exec(queue)[1];
  assert.match(loc(await post(`/dashboard/articles/${id}/approve`, admin, {})), /published/i);
  const slug = `flow-article-${tag}`;
  const page = await req('GET', `/blog/${slug}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Written by a listed firm/);
});

test('admin verifies a credential and it shows publicly', async () => {
  const list = await (await req('GET', '/dashboard/verification', { cookie: admin })).text();
  const m = new RegExp(`/dashboard/verification/(\\d+)/hdb/verify`).exec(list);
  assert.ok(m, 'verification page should list the firm with an HDB licence');
  assert.equal((await post(`/dashboard/verification/${m[1]}/hdb/verify`, admin, {})).status, 302);
  const page = await (await req('GET', `/designers/flow-studio-${tag}`)).text();
  assert.match(page, /badge-verified/);
});

test('enquiry pages offer optional WhatsApp replies and keep other-firm sharing separate', async () => {
  for (const url of ['/', `/designers/flow-studio-${tag}`, '/services/lighting', '/landed']) {
    const response = await req('GET', url);
    assert.equal(response.status, 200, url);
    const html = await response.text();
    const checkbox = html.match(/<input[^>]+name="whatsapp_ok"[^>]*>/);
    assert.ok(checkbox, url);
    assert.doesNotMatch(checkbox[0], /\b(?:checked|required)\b/, url);
    assert.match(html, /<form[^>]+action="\/leads"/, url);
    if (url === '/') assert.match(html, /<input[^>]+name="share_ok"/, 'sharing is its own option');
    else assert.doesNotMatch(html, /name="share_ok"/, url);
  }
});

test('a money-bait form submission with WhatsApp selected appears only in the spam queue', async () => {
  const email = `held-${tag}@flows.test`;
  const response = await req('POST', '/leads', {
    body: form({
      name: 'Fictional Promotion', email, phone: '81234567', property_type: 'HDB',
      whatsapp_ok: '1', share_ok: '1', message: 'See https://telegra.ph/Win-a-5000-New-Years-jackpot',
    }),
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.11' },
  });
  assert.match(loc(response), /^\/\?ok=Thanks/);
  const queue = await req('GET', '/dashboard/enquiries', { cookie: admin });
  assert.equal(queue.status, 200);
  const held = (await queue.text()).split('<tr>').find((row) => row.includes('Fictional Promotion'));
  assert.match(held, /Telegraph money pitch/);
  assert.match(held, /Not spam/);
  assert.doesNotMatch(held, /wa\.me|telegra\.ph/);
  assert.ok(!(fs.existsSync(LOG) && fs.readFileSync(LOG, 'utf8').includes(email)), 'spam did not generate an email');
});

test('reviews: enquiry, won, invite, one-time review, moderation, public', async () => {
  const lead = await post('/leads', '', { name: 'Home Owner', email: homeEmail, property_type: 'HDB', phone: '81234567', message: 'Need help with a flat.', business: `flow-studio-${tag}` });
  assert.equal(lead.status, 302);
  const leads = await (await req('GET', '/dashboard/leads', { cookie: firm })).text();
  const matchId = /\/dashboard\/leads\/(\d+)"/.exec(leads)[1];
  const detail = await req('GET', `/dashboard/leads/${matchId}`, { cookie: firm });
  assert.equal(detail.status, 200);
  assert.doesNotMatch(await detail.text(), /https:\/\/wa\.me\//, 'providing a number does not opt in');
  assert.match(loc(await post(`/dashboard/leads/${matchId}/review-invite`, firm, {})), /marked|won/i, 'cannot invite before won');
  await post(`/dashboard/leads/${matchId}/status`, firm, { status: 'won' });
  assert.match(loc(await post(`/dashboard/leads/${matchId}/review-invite`, firm, {})), /emailed/);
  const token = lastInLog(/\/review\/([0-9a-f]{48})/g, homeEmail);
  assert.ok(token, 'invite link should be logged for the enquiry email');
  assert.equal((await req('GET', `/review/${token}`)).status, 200);
  const sub = await post(`/review/${token}`, '', { rating: '5', body: 'Lovely team, finished on time and left everything tidy.' });
  assert.equal(sub.status, 200);
  assert.equal((await post(`/review/${token}`, '', { rating: '1', body: 'Trying to submit again right now please.' })).status, 302, 'second use is refused');
  const pubBefore = await (await req('GET', `/designers/flow-studio-${tag}`)).text();
  assert.ok(!/finished on time and left everything tidy/.test(pubBefore), 'hidden until published');
  const queue = await (await req('GET', '/dashboard/reviews', { cookie: admin })).text();
  const rid = /\/dashboard\/reviews\/(\d+)\/publish/.exec(queue)[1];
  await post(`/dashboard/reviews/${rid}/publish`, admin, {});
  const pub = await (await req('GET', `/designers/flow-studio-${tag}`)).text();
  assert.match(pub, /finished on time and left everything tidy/);
});

test('password reset: link works once and the new password logs in', async () => {
  assert.equal((await post('/forgot', '', { email: firmEmail })).status, 302);
  const token = lastInLog(/\/reset\/([0-9a-f]{64})/g, firmEmail);
  assert.ok(token, 'reset link should be logged');
  assert.equal((await req('GET', `/reset/${token}`)).status, 200);
  assert.equal((await post(`/reset/${token}`, '', { password: 'NewPassw0rd!x', confirm: 'NewPassw0rd!x' })).status, 302);
  assert.equal((await req('GET', `/reset/${token}`)).status, 410);
  const bad = await post('/login', '', { email: firmEmail, password: 'Passw0rd!flow' });
  assert.match(loc(bad), /Incorrect/);
  const ok = await post('/login', '', { email: firmEmail, password: 'NewPassw0rd!x' });
  assert.equal(new URL(ok.headers.get('location'), BASE).pathname, '/dashboard');
});

test('admin reset link: admin only, works once, new password logs in', async () => {
  assert.equal((await req('GET', '/dashboard/accounts', { cookie: firm })).status, 403);
  const list = await (await req('GET', '/dashboard/accounts', { cookie: admin })).text();
  const row = list.split('<tr>').find((r) => r.includes(firmEmail));
  const id = Number(row.match(/\/dashboard\/accounts\/(\d+)\/reset/)[1]);
  assert.ok(id > 0, 'firm row should have a reset form');
  assert.equal((await post(`/dashboard/accounts/${id}/reset`, firm, {})).status, 403);
  const made = await post(`/dashboard/accounts/${id}/reset`, admin, {});
  assert.equal(made.status, 200);
  const token = (await made.text()).match(/\/reset\/([0-9a-f]{64})/)[1];
  assert.equal((await req('GET', `/reset/${token}`)).status, 200);
  assert.equal((await post(`/reset/${token}`, '', { password: 'AdminSetPassw0rd!', confirm: 'AdminSetPassw0rd!' })).status, 302);
  assert.equal((await req('GET', `/reset/${token}`)).status, 410);
  const ok = await post('/login', '', { email: firmEmail, password: 'AdminSetPassw0rd!' });
  assert.equal(new URL(ok.headers.get('location'), BASE).pathname, '/dashboard');
  assert.equal((await post('/dashboard/accounts/999999/reset', admin, {})).status, 302);
});

test('blog editor: admin writes and publishes, non-admin is refused', async () => {
  assert.equal((await req('GET', '/dashboard/blog/new', { cookie: admin })).status, 200);
  const save = await post('/dashboard/blog/save', admin, { title: `Editor post ${tag}`, category: 'Guides', body: '## Heading\n\nSome text for the post.', excerpt: 'Short intro', intent: 'publish' });
  assert.equal(save.status, 302);
  assert.equal((await req('GET', `/blog/editor-post-${tag}`)).status, 200);
  const refused = await post('/dashboard/blog/save', firm, { title: 'Nope', body: 'x', intent: 'publish' });
  assert.equal(refused.status, 403);
});

test('masked leads: free plan hides contact details until admin unlocks', async () => {
  const accts = await (await req('GET', '/dashboard/accounts', { cookie: admin })).text();
  const row = accts.split('<tr>').find((r) => r.includes(`<strong>Flow Studio ${tag}</strong>`));
  const id = /\/dashboard\/accounts\/(\d+)\/access/.exec(row)[1];
  assert.match(loc(await post(`/dashboard/accounts/${id}/access`, admin, { plan: 'free', trial_ends: '2020-01-01' })), /saved/i);
  const secret = `masked-${tag}@flows.test`;
  const invalid = await post('/leads', '', { name: 'Invalid Number', email: secret, phone: 'invalid', whatsapp_ok: '1', business: `flow-studio-${tag}` });
  assert.match(loc(invalid), /Enter a valid Singapore number/);
  const sent = await post('/leads', '', { name: 'Mask Tester', email: secret, phone: '+65 8123-4567', whatsapp_ok: '1', property_type: 'HDB', business: `flow-studio-${tag}`, message: `Please WhatsApp 8123 4567 or email ${secret}` });
  assert.match(loc(sent), /unlock it/);
  const list = await (await req('GET', '/dashboard/leads', { cookie: firm })).text();
  const matchId = Math.max(...[...list.matchAll(/\/dashboard\/leads\/(\d+)"/g)].map((m) => Number(m[1])));
  const page = await (await req('GET', `/dashboard/leads/${matchId}`, { cookie: firm })).text();
  assert.ok(!page.includes(secret) && !page.includes('81234567') && !page.includes('8123 4567') && !page.includes('Mask Tester'), 'no contact details in the page');
  assert.match(page, /Contact details are hidden/);
  assert.doesNotMatch(page, /Reply on WhatsApp|wa\.me/);
  assert.equal((await req('GET', `/dashboard/leads/${matchId}`, { cookie: admin })).status, 404);
  assert.ok(!fs.readFileSync(LOG, 'utf8').includes(secret), 'notification email must not carry the contact details');
  assert.match(loc(await post(`/dashboard/leads/${matchId}/review-invite`, firm, {})), /unlock/i);
  await post(`/dashboard/accounts/${id}/leads/${matchId}/unlock`, admin, {});
  const open = await (await req('GET', `/dashboard/leads/${matchId}`, { cookie: firm })).text();
  assert.ok(open.includes(secret), 'unlocked lead shows the contact details');
  const draft = new URL(/href="(https:\/\/wa\.me\/[^"]+)"/.exec(open)[1]);
  assert.equal(draft.pathname, '/6581234567');
  assert.match(draft.searchParams.get('text'), /Thanks for your enquiry on Layered/);
  assert.doesNotMatch(draft.searchParams.get('text'), /Mask Tester|81234567|@flows\.test/);
});

test('admin can delete a duplicate firm; name must match; self-delete refused', async () => {
  const dupEmail = `dup-${tag}@flows.test`;
  const dupName = `Dup Studio ${tag}`;
  await post('/signup', '', { company_name: dupName, email: dupEmail, password: 'Passw0rd!dup1' });
  await approve(dupName);
  const accts = await (await req('GET', '/dashboard/accounts', { cookie: admin })).text();
  const row = accts.split('<tr>').find((r) => r.includes(`<strong>${dupName}</strong>`));
  const id = /\/dashboard\/accounts\/(\d+)\/delete/.exec(row)[1];
  const slug = /\/designers\/([a-z0-9-]+)"/.exec(row)[1];
  assert.equal((await req('GET', `/designers/${slug}`)).status, 200);
  assert.equal((await req('GET', `/dashboard/accounts/${id}/delete`, { cookie: firm })).status, 403, 'non-admin refused');
  assert.match(loc(await post(`/dashboard/accounts/${id}/delete`, admin, { confirm: 'wrong' })), /did not match/);
  assert.equal((await req('GET', `/designers/${slug}`)).status, 200, 'still there after a wrong name');
  assert.match(loc(await post(`/dashboard/accounts/${id}/delete`, admin, { confirm: dupName })), /was deleted/);
  assert.equal((await req('GET', `/designers/${slug}`)).status, 404);
  const adminRow = accts.split('<tr>').find((r) => r.includes(`<strong>Admin Studio ${tag}</strong>`));
  assert.ok(!/\/delete"/.test(adminRow), 'no delete link for your own account');
});

test('signup refuses a second profile for a firm that already has one', async () => {
  const res = await post('/signup', '', { company_name: `FLOW STUDIO ${tag} Interior Pte Ltd`, email: `second-${tag}@flows.test`, password: 'Passw0rd!second' });
  assert.match(loc(res), /already exists/);
  assert.match(loc(res), /layla@layeredsg\.com/);
  assert.ok(!loc(res).includes(env.CONTACT_EMAIL));
  const again = await post('/login', '', { email: `second-${tag}@flows.test`, password: 'Passw0rd!second' });
  assert.ok(!cookieOf(again).includes('session='), 'no account was created');
});

test('google reviews link: only Google hosts, shown on the profile, can be cleared', async () => {
  const save = (url) => {
    const fd = new FormData();
    fd.set('company_name', `Flow Studio ${tag}`); fd.set('bio', 'We design homes.'); fd.set('hdb_licence_no', 'HB12345678'); fd.set('casetrust', 'casetrust');
    fd.set('google_reviews_url', url); fd.append('property_types', 'HDB');
    return req('POST', '/dashboard/profile', { cookie: firm, body: fd });
  };
  assert.match(loc(await save('https://evil.example/maps')), /Google Maps listing/);
  assert.match(loc(await save('javascript:alert(1)')), /Google Maps listing|web address/);
  assert.match(loc(await save('https://maps.app.goo.gl/abc123')), /Profile updated/);
  const page = await (await req('GET', `/designers/flow-studio-${tag}`)).text();
  assert.match(page, /href="https:\/\/maps\.app\.goo\.gl\/abc123"[^>]*rel="noopener nofollow"/);
  assert.match(page, /reviews on Google/);
  assert.match(loc(await save('')), /Profile updated/);
  assert.ok(!/reviews on Google/.test(await (await req('GET', `/designers/flow-studio-${tag}`)).text()), 'cleared link disappears');
});

test('conversion events: enquiry and sign-up redirects carry a GA marker', async () => {
  const lead = await post('/leads', '', { name: 'Event Tester', email: `ev-${tag}@flows.test`, property_type: 'HDB' });
  assert.match(loc(lead), /ga_event=lead&ga_cat=interior-design/);
  const direct = await post('/leads', '', { name: 'Event Tester', email: `ev2-${tag}@flows.test`, business: `flow-studio-${tag}` });
  assert.match(loc(direct), /ga_direct=1/);
  const signup = await post('/signup', '', { company_name: `Event Co ${tag}`, email: `evco-${tag}@flows.test`, password: 'Passw0rd!evco' });
  assert.match(loc(signup), /ga_event=signup&ga_cat=interior-design/);
});

function bigPng() {
  const w = 64, h = 64, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let i = 1; i <= w * 3; i++) raw[y * (w * 3 + 1) + i] = (y * 31 + i * 17 + (i * y) % 251) % 256; }
  const crc = (buf) => { let c, crcv = 0xffffffff; for (const b of buf) { c = (crcv ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcv = (crcv >>> 8) ^ c; } return (crcv ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibDeflate(raw)), chunk('IEND', Buffer.alloc(0))]);
}
import { deflateSync as zlibDeflate } from 'node:zlib';

test('a firm\'s uploaded logo shows on the directory card (uploads live outside public/)', async () => {
  const png = bigPng();
  assert.ok(png.length > 2048, 'test image must be over the minimum logo size');
  const fd = new FormData();
  fd.set('company_name', `Flow Studio ${tag}`); fd.set('bio', 'We design homes.'); fd.append('property_types', 'HDB');
  fd.set('logo_file', new Blob([png], { type: 'image/png' }), 'logo.png');
  const r = await req('POST', '/dashboard/profile', { cookie: firm, body: fd });
  assert.match(loc(r), /Profile updated/);
  const cards = await (await req('GET', '/designers')).text();
  const mine = cards.split('class="dcard"').find((c) => c.includes(`Flow Studio ${tag}`)) || '';
  assert.match(mine, /class="logo-badge"><img src="\/uploads\//, 'logo badge appears on the card');
  const src = /class="logo-badge"><img src="([^"]+)"/.exec(mine)[1];
  assert.equal((await req('GET', src)).status, 200, 'and the file is served');
});

test('a new firm is hidden until an admin approves it, and gets no enquiries meanwhile', async () => {
  // Uses the firm signed up in the conversion-events test: sign-up is limited to 5 an hour per visitor.
  const name = `Event Co ${tag}`;
  const cookie = cookieOf(await post('/login', '', { email: `evco-${tag}@flows.test`, password: 'Passw0rd!evco' }));
  assert.ok(cookie.includes('session='));
  const slug = `event-co-${tag}`;
  const html = async (p, c = '') => (await req('GET', p, { cookie: c })).text();
  assert.equal((await req('GET', `/designers/${slug}`)).status, 404);
  assert.equal((await req('GET', `/designers/${slug}`, { cookie })).status, 200, 'the firm can preview its own profile');
  for (const p of ['/', '/designers', '/interior-designers/hdb', '/sitemap.xml', `/compare?d=${slug}`]) assert.ok(!(await html(p)).includes(name) && !(await html(p)).includes(`/designers/${slug}<`), `${p} must not list it`);
  assert.match(await html('/dashboard', cookie), /Waiting for approval/);
  assert.match(await html('/dashboard/leads', cookie), /Waiting for approval\. Your firm can receive enquiries after Layered approves your profile/);
  const refused = await req('POST', '/leads', { body: form({ name: 'H', email: `nb-${tag}@flows.test`, business: slug }), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.8' } });
  assert.match(loc(refused), /no longer listed/);
  assert.equal((await approve(name, 'approve', cookie)).status, 403, 'a firm cannot approve itself');
  assert.match(loc(await approve(name)), /now listed/);
  assert.equal((await req('GET', `/designers/${slug}`)).status, 200);
  assert.match(await html('/dashboard/leads', cookie), /No leads yet\. Enquiries routed to your firm will appear here/);
  assert.match(loc(await approve(name, 'hide')), /now hidden/);
  assert.equal((await req('GET', `/designers/${slug}`)).status, 404);
  assert.match(loc(await approve('Carpenters 匠', 'hide')), /cannot be hidden/);
  assert.match(loc(await approve(`Admin Studio ${tag}`, 'hide')), /cannot hide/);
});

test('general enquiry: Carpenters first, admin sees the state and can stop sharing', async () => {
  const home = await (await req('GET', '/')).text();
  assert.match(home, /Layered and Carpenters 匠 have the same owner/);
  assert.match(home, /<input type="checkbox" name="share_ok" id="lf-share" value="1">/, 'the box is there and not ticked');
  const profile = await (await req('GET', `/designers/flow-studio-${tag}`)).text();
  assert.ok(!profile.includes('name="share_ok"'), 'no sharing box on one firm\'s own form');
  // Another visitor: enquiries are limited to 5 an hour per address.
  const sent = await req('POST', '/leads', { body: form({ name: 'Zelda Homeowner', email: `zh-${tag}@flows.test`, phone: '91112222', property_type: 'HDB', share_ok: '1' }), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.9' } });
  assert.match(loc(sent), /gone to Carpenters/);
  assert.ok(!(await (await req('GET', '/dashboard/leads', { cookie: firm })).text()).includes('Zelda'), 'other firms do not have it yet');
  assert.equal((await req('GET', '/dashboard/enquiries', { cookie: firm })).status, 403);
  const page = await (await req('GET', '/dashboard/enquiries', { cookie: admin })).text();
  const row = page.split('<tr>').find((r) => r.includes('Zelda H.'));
  assert.match(row, /Carpenters/);
  assert.match(row, /May be shared from/);
  assert.ok(!page.includes(`zh-${tag}`) && !page.includes('91112222'), 'no contact details on the admin list');
  const id = /enquiries\/(\d+)\/stop/.exec(row)[1];
  assert.equal((await post(`/dashboard/enquiries/${id}/stop`, firm, {})).status, 403);
  assert.match(loc(await post(`/dashboard/enquiries/${id}/stop`, admin, {})), /will not be shared/);
  assert.match((await (await req('GET', '/dashboard/enquiries', { cookie: admin })).text()).split('<tr>').find((r) => r.includes('Zelda H.')), /Not shared with other firms/);
});
