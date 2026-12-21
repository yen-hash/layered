import { db } from '../db.js';
import { parseUrlEncoded } from '../lib/body.js';
import { esc, layout } from '../lib/render.js';
import {
  BATCH_SIZE, confirmListingInvite, listingInviteForToken, listingInviteReport,
  listingRequest, LISTING_EMAIL, requestListingInvite, withdrawListingInvite,
} from '../lib/listingInvites.js';
import { dashLayout } from './dashboard.js';

const REQUEST_PATH = '/for-designers/invite';

export const listingInviteForm = `
    <form class="panel" id="listing-invite" method="post" action="${REQUEST_PATH}" aria-labelledby="listing-invite-heading">
      <h2 id="listing-invite-heading">Email me a free listing invite</h2>
      <p>Confirm your work email to join the invite queue. You can also <a href="/signup">create a free profile now</a>.</p>
      <div class="grid grid-2">
        <div class="field">
          <label for="listing-company-name">Company name</label>
          <input id="listing-company-name" type="text" name="company_name" autocomplete="organization" maxlength="120" required>
        </div>
        <div class="field">
          <label for="listing-work-email">Work email</label>
          <input id="listing-work-email" type="email" name="email" autocomplete="email" maxlength="254" required>
        </div>
      </div>
      <div class="hp" aria-hidden="true"><label>Leave this empty<input name="hp_field" tabindex="-1" autocomplete="off"></label></div>
      <div class="field checkbox-row">
        <input type="checkbox" id="listing-opt-in" name="listing_opt_in" value="1" required>
        <label for="listing-opt-in">I agree to receive one free listing invitation by email from Layered.</label>
      </div>
      <button type="submit" class="btn">Request an invite</button>
      <p class="small muted"><a href="/privacy">Privacy policy</a></p>
    </form>`;

const result = (res, key, message) => {
  res.writeHead(303, { Location: `/for-designers?${key}=${encodeURIComponent(message)}#listing-invite` });
  res.end();
};

export async function listingInviteSubmit(req, res) {
  const success = 'If your request is new, check your inbox for the confirmation link. The listing invitation is sent separately.';
  if (!String(req.headers['content-type']).startsWith('application/x-www-form-urlencoded')) {
    return result(res, 'err', 'Use the form below to request your listing invitation.');
  }
  const fields = await parseUrlEncoded(req);
  if (fields.hp_field) return result(res, 'ok', success);
  const request = listingRequest(fields);
  if (!request) return result(res, 'err', 'Enter your company name and work email, then tick the consent box.');
  if (!process.env.RESEND_API_KEY) {
    return result(res, 'err', `Email confirmation is currently unavailable. You can contact ${LISTING_EMAIL} for help.`);
  }
  try {
    await requestListingInvite(db, request);
    return result(res, 'ok', success);
  } catch (err) {
    console.error('Listing confirmation email could not be sent', err.message);
    return result(res, 'err', `We could not send the confirmation. Check your inbox, try again later or contact ${LISTING_EMAIL}.`);
  }
}

export async function listingInviteConfirmRoute(req, res, ctx, token) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  const fields = req.method === 'POST' ? await parseUrlEncoded(req) : null;
  const request = listingInviteForToken(db, token);
  if (fields && request) {
    if (fields.action === 'confirm') confirmListingInvite(db, request);
    if (fields.action === 'withdraw') withdrawListingInvite(db, request);
    res.writeHead(303, { Location: `${REQUEST_PATH}/${token}` });
    res.end();
    return;
  }

  let content = '<p>This link has expired or is invalid. <a href="/for-designers#listing-invite">Request a new invite</a>.</p>';
  if (request) {
    const form = (action, label, style) => `<form method="post"><button class="btn ${style}" name="action" value="${action}">${label}</button></form>`;
    if (request.sent_at !== null) content = '<p>Your listing invitation has been sent. You can <a href="/signup">create your free profile</a> any time.</p>';
    else if (request.withdrawn_at !== null) content = '<p>Your listing invitation request has been withdrawn.</p>';
    else if (request.confirmed_at !== null) {
      content = `<p>Your work email is confirmed. Your invitation will go out with a batch of confirmed firms. You can <a href="/signup">create your profile now</a> if you prefer.</p>
        ${form('withdraw', 'Withdraw request', 'btn-outline')}`;
    } else {
      content = `<p>Confirm that you want to receive one free listing invitation from Layered.</p>
        ${form('confirm', 'Confirm my request', '')}`;
    }
  }
  if (!request) res.statusCode = 404;
  res.end(layout({
    title: 'Free listing invitation', noindex: true, analytics: false, site: ctx.site, business: ctx.business,
    body: `<section class="wrap page-head prose"><h1>Free listing invitation</h1>${content}</section>`,
  }));
}

export function listingInviteAdmin(req, res, ctx) {
  const path = '/dashboard/listing-invites';
  if (!ctx.isAdmin) {
    res.statusCode = 403;
    res.end(dashLayout(path, '<h1>Access restricted</h1><p>Only Layered admins can view listing invitations.</p>', ctx));
    return;
  }
  const report = listingInviteReport(db);
  const confirmed = db.prepare(`
    SELECT company_name, email, confirmed_at
    FROM listing_invites WHERE confirmed_at IS NOT NULL AND withdrawn_at IS NULL AND sent_at IS NULL
    ORDER BY confirmed_at DESC LIMIT 100
  `).all();
  const formatter = new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore', dateStyle: 'medium', timeStyle: 'short', hour12: false,
  });
  const rows = confirmed.map((firm) => `<tr><td>${esc(firm.company_name)}</td><td>${esc(firm.email)}</td>
    <td>${esc(formatter.format(firm.confirmed_at))}</td></tr>`).join('');
  res.end(dashLayout(path, `<h1>Listing invitations</h1>
    <p><strong>${report.ready} of ${BATCH_SIZE}</strong> distinct firms ready for the next daily batch.</p>
    <p>${report.unconfirmed} awaiting email confirmation · ${report.sent} sent · ${report.review} delivery attempts to review</p>
    ${confirmed.length ? `<h2>Confirmed requests awaiting an invitation</h2>
      <table><thead><tr><th>Company</th><th>Work email</th><th>Confirmed (SGT)</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<p>No confirmed requests are waiting.</p>'}`, ctx));
}
