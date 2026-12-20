import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { nameKey } from './duplicates.js';
import { sendEmail } from './notify.js';
import { hashToken } from './passwordReset.js';

const HOUR = 3_600_000;
const TOKEN_LIFETIME = 7 * 24 * HOUR;
const SINGAPORE_OFFSET = 8 * HOUR;
const SITE = 'https://layeredsg.com';
export const LISTING_EMAIL = 'layla@layeredsg.com';
export const BATCH_SIZE = 50;
export const CONSENT_VERSION = '2026-12-19';

export function listingRequest(fields) {
  const companyName = typeof fields.company_name === 'string' ? fields.company_name.trim() : '';
  const email = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : '';
  const firmKey = nameKey(companyName) || companyName.normalize('NFKC').toLowerCase();
  if (!/[\p{L}\p{N}]/u.test(companyName) || companyName.length > 120 || /[\x00-\x1f\x7f]/.test(companyName)
      || email.length > 254 || /[\x00-\x1f\x7f]/.test(email) || !/^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(email)
      || fields.listing_opt_in !== '1') return null;
  return { companyName, firmKey, email };
}

async function sendFromLayla(send, options) {
  return send({
    ...options, from: `Layla at Layered <${LISTING_EMAIL}>`,
    replyTo: LISTING_EMAIL, deliveryRequired: true,
  });
}

export async function requestListingInvite(db, request, { now = Date.now(), send = sendEmail } = {}) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  // A resubmission can replace an unconfirmed link after the cooldown. It cannot reopen consent
  // that was already confirmed or withdrawn, or send several confirmations to the same address.
  const result = db.prepare(`
    INSERT INTO listing_invites (company_name, firm_key, email, consent_version, token_hash, requested_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET company_name = excluded.company_name, firm_key = excluded.firm_key,
      token_hash = excluded.token_hash, requested_at = excluded.requested_at, consent_version = excluded.consent_version
    WHERE listing_invites.confirmed_at IS NULL AND listing_invites.withdrawn_at IS NULL
      AND listing_invites.requested_at <= ?
  `).run(request.companyName, request.firmKey, request.email, CONSENT_VERSION, tokenHash, now, now - HOUR);
  if (!result.changes) return false;
  await sendFromLayla(send, {
    to: request.email,
    subject: 'Confirm your Layered free listing request',
    text: [
      'A request was made to receive a free Layered listing invitation at this address.',
      '',
      'Open this link to confirm your request.',
      `${SITE}/for-designers/invite/${token}`,
      '',
      'This link is valid for seven days. If you did not request an invitation, you can ignore this email.',
      '',
      'Layla · Layered',
    ].join('\n'),
    idempotencyKey: `listing-confirmation/${tokenHash}`,
  });
  return true;
}

export function listingInviteForToken(db, token, now = Date.now()) {
  const row = db.prepare('SELECT id, requested_at, confirmed_at, withdrawn_at, sent_at FROM listing_invites WHERE token_hash = ?')
    .get(hashToken(token));
  return row && (row.confirmed_at !== null || row.requested_at > now - TOKEN_LIFETIME) ? row : null;
}

export function confirmListingInvite(db, row, now = Date.now()) {
  return db.prepare(`
    UPDATE listing_invites SET confirmed_at = ?
    WHERE id = ? AND confirmed_at IS NULL AND withdrawn_at IS NULL AND requested_at > ?
  `).run(now, row.id, now - TOKEN_LIFETIME).changes === 1;
}

export function withdrawListingInvite(db, row, now = Date.now()) {
  return db.prepare('UPDATE listing_invites SET withdrawn_at = ? WHERE id = ? AND withdrawn_at IS NULL AND sent_at IS NULL')
    .run(now, row.id).changes === 1;
}

const singaporeDay = (now) => new Date(now + SINGAPORE_OFFSET).toISOString().slice(0, 10);

function reserveBatch(db, day) {
  db.prepare(`
    WITH candidates AS MATERIALIZED (
      SELECT candidate.id, ROW_NUMBER() OVER (
        PARTITION BY candidate.firm_key ORDER BY candidate.confirmed_at, candidate.id
      ) AS firm_position
      FROM listing_invites candidate
      WHERE candidate.confirmed_at IS NOT NULL AND candidate.withdrawn_at IS NULL
        AND candidate.attempted_at IS NULL AND (candidate.batch_day IS NULL OR candidate.batch_day < :day)
        AND NOT EXISTS (SELECT 1 FROM businesses WHERE email = candidate.email)
        AND NOT EXISTS (SELECT 1 FROM listing_invites previous
          WHERE previous.firm_key = candidate.firm_key AND previous.attempted_at IS NOT NULL)
    ), batch AS MATERIALIZED (
      SELECT id FROM candidates WHERE firm_position = 1 ORDER BY id LIMIT :size
    )
    UPDATE listing_invites SET batch_day = :day WHERE id IN (SELECT id FROM batch)
      AND (SELECT COUNT(*) FROM batch) = :size
      AND NOT EXISTS (SELECT 1 FROM listing_invites WHERE batch_day = :day)
  `).run({ day, size: BATCH_SIZE });
}

export async function deliverListingInvites(db, {
  clock = Date.now, send = sendEmail, pace = () => delay(1000, undefined, { ref: false }),
} = {}) {
  const start = clock();
  if (new Date(start + SINGAPORE_OFFSET).getUTCHours() < 6) return 0;
  const day = singaporeDay(start);
  reserveBatch(db, day);
  const batch = db.prepare(`
    SELECT id, email, company_name FROM listing_invites
    WHERE batch_day = ? AND sent_at IS NULL AND withdrawn_at IS NULL ORDER BY id
  `).all(day);
  let sent = 0;
  for (const invite of batch) {
    const now = clock();
    if (singaporeDay(now) !== day) break;
    const claim = db.prepare(`
      UPDATE listing_invites SET attempted_at = COALESCE(attempted_at, ?)
      WHERE id = ? AND sent_at IS NULL AND withdrawn_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM businesses WHERE email = listing_invites.email)
    `).run(now, invite.id);
    if (!claim.changes) continue;
    // Retries use the identical message and key within the same SGT day. The provider keeps
    // idempotency keys for 24 hours. An unresolved attempt moves to review the following day.
    await sendFromLayla(send, {
      to: invite.email,
      subject: 'Your free business listing on Layered',
      text: [
        `Hi ${invite.company_name},`,
        '',
        'Here is the free Layered listing invitation you requested. Create a profile and add a project gallery so homeowners can see your work, preferred styles and the properties you design for.',
        '',
        'Enquiries from your profile go to your dashboard. You can submit your HDB licence and CaseTrust details for verification and invite eligible homeowners to leave a review.',
        '',
        'Create your free profile using this link.',
        `${SITE}/signup`,
        '',
        'Review the listing benefits and terms.',
        `${SITE}/for-designers`,
        '',
        'We review new profiles before they go live. Reply to this email if you would like help.',
        '',
        'Layla · Layered',
      ].join('\n'),
      idempotencyKey: `listing-invite/${invite.id}/${day}`,
    });
    db.prepare('UPDATE listing_invites SET sent_at = ? WHERE id = ? AND sent_at IS NULL').run(clock(), invite.id);
    sent++;
    await pace();
  }
  return sent;
}

export function listingInviteReport(db, now = Date.now()) {
  const day = singaporeDay(now);
  return db.prepare(`
    SELECT
      COUNT(DISTINCT CASE WHEN confirmed_at IS NOT NULL AND withdrawn_at IS NULL AND sent_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM businesses WHERE email = listing_invites.email)
        AND (attempted_at IS NULL OR batch_day = :day)
        AND NOT EXISTS (SELECT 1 FROM listing_invites other WHERE other.firm_key = listing_invites.firm_key
          AND other.id <> listing_invites.id AND other.attempted_at IS NOT NULL) THEN firm_key END) AS ready,
      COUNT(CASE WHEN confirmed_at IS NULL AND withdrawn_at IS NULL AND requested_at > :expiry THEN 1 END) AS unconfirmed,
      COUNT(CASE WHEN sent_at IS NOT NULL THEN 1 END) AS sent,
      COUNT(CASE WHEN attempted_at IS NOT NULL AND sent_at IS NULL AND withdrawn_at IS NULL
        AND batch_day < :day THEN 1 END) AS review
    FROM listing_invites
  `).get({ day, expiry: now - TOKEN_LIFETIME });
}
