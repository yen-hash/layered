// lib/schedule.js — drip publishing. Queued articles are stored with status 'scheduled' and a future
// published_at (UTC); publishDue() flips the ones that are due to 'published'. Scheduled posts are
// hidden everywhere (blog, sitemap, RSS) exactly like drafts, until they flip.
import { db } from '../db.js';
import { purgeStaleLeads } from './leadAccess.js';
import { deliverHeld, releaseDue } from './leadRouting.js';
import { deliverListingInvites } from './listingInvites.js';

export function publishDue() {
  const info = db.prepare("UPDATE posts SET status = 'published', updated_at = datetime('now') WHERE status = 'scheduled' AND published_at <= datetime('now')").run();
  return Number(info.changes || 0);
}

// Hourly is plenty: an article goes live within the hour of its scheduled time.
export function startPublisher() {
  let sendingInvites = false;
  const run = () => {
    try {
      const n = publishDue();
      if (n) console.log(`Published ${n} scheduled article${n === 1 ? '' : 's'}.`);
      const h = deliverHeld(db);
      if (h) console.log(`Delivered ${h} held enquir${h === 1 ? 'y' : 'ies'}.`);
      const r = releaseDue(db);
      if (r) console.log(`Shared ${r} enquir${r === 1 ? 'y' : 'ies'} with other firms after the head start.`);
      const w = purgeStaleLeads(db);
      if (w) console.log(`Wiped contact details from ${w} enquir${w === 1 ? 'y' : 'ies'} nobody unlocked.`);
    } catch (err) { console.error('scheduled publish failed', err); }
    if (!sendingInvites && process.env.RESEND_API_KEY && process.env.LISTING_INVITES_PAUSED !== '1') {
      sendingInvites = true;
      deliverListingInvites(db)
        .then((sent) => { if (sent) console.log(`Accepted ${sent} Layered listing invitations for email delivery.`); })
        .catch((err) => { console.error('Listing invitation delivery paused until the next scheduled run', err.message); })
        .finally(() => { sendingInvites = false; });
    }
  };
  run();
  const t = setInterval(run, 60 * 60 * 1000);
  t.unref();
}
