import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  BATCH_SIZE, confirmListingInvite, deliverListingInvites, listingInviteForToken,
  listingInviteReport, listingRequest, requestListingInvite, withdrawListingInvite,
} from '../lib/listingInvites.js';

process.env.DB_PATH = ':memory:';
const { db } = await import('../db.js');
const now = Date.parse('2026-12-20T01:00:00Z');
const day = 86_400_000;
const noWait = async () => {};

beforeEach(() => db.exec('DELETE FROM listing_invites; DELETE FROM businesses;'));
after(() => db.close());

const fields = { company_name: 'North Studio', email: ' Studio@Example.test ', listing_opt_in: '1' };

function seed(number, { confirmed = true, firm = `firm${number}` } = {}) {
  db.prepare(`
    INSERT INTO listing_invites (company_name, firm_key, email, consent_version, token_hash, requested_at, confirmed_at)
    VALUES (?, ?, ?, 'test', ?, ?, ?)
  `).run(`Firm ${number}`, firm, `firm${number}@example.test`, `token${number}`, now, confirmed ? now : null);
}

const run = (clock, send) => deliverListingInvites(db, { clock: () => clock, send, pace: noWait });

test('affirmative consent and exactly one work email are required', () => {
  assert.deepEqual(listingRequest(fields), {
    companyName: 'North Studio', firmKey: 'north', email: 'studio@example.test',
  });
  assert.equal(listingRequest({ ...fields, listing_opt_in: undefined }), null);
  assert.equal(listingRequest({ ...fields, email: 'a@x.test, b@x.test' }), null);
  assert.equal(listingRequest({ ...fields, company_name: ['A', 'B'] }), null);
});

test('a request needs mailbox confirmation and can be withdrawn', async (t) => {
  const messages = [];
  const previousKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 'test';
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
  });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.match(options.headers['Idempotency-Key'], /^listing-confirmation\//);
    messages.push(JSON.parse(options.body));
    return { ok: true };
  });
  const request = listingRequest(fields);
  assert.ok(await requestListingInvite(db, request, { now }));
  assert.equal(await requestListingInvite(db, request, { now: now + 1 }), false);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].from, 'Layla at Layered <layla@layeredsg.com>');
  assert.equal(messages[0].reply_to, 'layla@layeredsg.com');
  const token = /\/invite\/([a-f0-9]{64})/.exec(messages[0].text)[1];
  const unverified = listingInviteForToken(db, token, now);
  assert.equal(unverified.confirmed_at, null);
  assert.equal(listingInviteForToken(db, token, now + 8 * day), null);
  assert.equal(listingInviteReport(db, now).ready, 0);
  assert.ok(confirmListingInvite(db, unverified, now + 1));
  assert.equal(confirmListingInvite(db, unverified, now + 2), false);
  assert.equal(listingInviteReport(db, now + 2).ready, 1);
  assert.ok(withdrawListingInvite(db, unverified, now + 3));
  assert.equal(listingInviteReport(db, now + 3).ready, 0);
  assert.equal(await requestListingInvite(db, request, { now: now + day }), false);
});

test('a Singapore day gets one batch of 50 distinct confirmed firms, with remainders held', async () => {
  for (let i = 1; i < BATCH_SIZE; i++) seed(i);
  seed(100, { confirmed: false });
  seed(101, { firm: 'firm1' });
  const messages = [];
  const send = async (mail) => messages.push(mail);
  assert.equal(await run(now, send), 0);
  for (let i = 50; i < 100; i++) seed(i);
  seed(102);
  assert.equal(await run(now - 4 * 3_600_000, send), 0, 'sending stays in Singapore business hours');
  assert.equal(await run(now, send), 50);
  assert.equal(await run(now + 3_600_000, send), 0);
  assert.equal(await run(now + day, send), 50);
  assert.equal(messages.length, 100);
  assert.equal(new Set(messages.map((m) => m.to)).size, 100);
  assert.ok(messages.every((m) => m.from.includes('layla@layeredsg.com') && m.text.includes('https://layeredsg.com/signup')));
  assert.ok(!messages.some((m) => m.to === 'firm100@example.test' || m.to === 'firm101@example.test'));
});

test('same-day retries keep their delivery key and unresolved attempts do not resend the next day', async () => {
  for (let i = 1; i <= BATCH_SIZE; i++) seed(i);
  const keys = [];
  const fail = async ({ idempotencyKey }) => { keys.push(idempotencyKey); throw new Error('Email temporarily unavailable'); };
  await assert.rejects(run(now, fail), /temporarily unavailable/);
  await assert.rejects(run(now + 3_600_000, fail), /temporarily unavailable/);
  assert.equal(keys[0], keys[1]);
  assert.equal(await run(now + day, fail), 0);
  const report = listingInviteReport(db, now + day);
  assert.equal(report.review, 1);
  assert.equal(report.ready, 49);
});
