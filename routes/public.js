import { HOMES, ROOMS } from '../content/homes.js';
import { TRADE_BY_SLUG, LANDED_PROS, LANDED_COSTS, CATEGORY_BY_SLUG, DEFAULT_CATEGORY, validCategory } from '../content/trades.js';
import { db, PROPERTY_TYPES, STYLES, BUDGET_RANGES } from '../db.js';
import { esc, layout, placeholderIllustration } from '../lib/render.js';
import { deliverLead, routeDesignLead, sqlTime } from '../lib/leadRouting.js';
import { spamCheck } from '../lib/spam.js';
import { singaporeWhatsAppNumber } from '../lib/whatsapp.js';
import { credentialBadges, credentialsPanel } from '../lib/credentials.js';
import { normaliseWebsiteUrl, websiteLinkHtml } from '../lib/websiteLink.js';
import { abs, breadcrumbSchema, organizationSchema, websiteSchema } from '../lib/seo.js';
import { breadcrumbNav } from '../lib/components.js';
import { photoList } from './dashboard.js';
import { uploadFileFor } from '../lib/paths.js';
import { reviewsSection, reviewSchema, ratingBadge, summarise } from '../lib/reviews.js';
import { PROPERTY_PAGES, STYLE_PAGES } from '../content/landing.js';
import { GUIDES } from '../content/guides.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

function initials(name) {
  return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

// A logo is usable if it's an external URL, or a local file that exists and isn't
// suspiciously tiny (a blank/transparent export is only a couple of KB).
const MIN_LOGO_BYTES = 2048;
function usableLogo(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  try {
    // Files firms upload live in UPLOAD_DIR (a persistent disk in production), not in public/. Files bundled with
    // the repo under public/uploads are still found as a fallback.
    const bare = decodeURIComponent(url.split('?')[0]);
    const bundled = path.join(PUBLIC_DIR, bare);
    const candidates = [uploadFileFor(bare), bundled.startsWith(PUBLIC_DIR) ? bundled : ''].filter(Boolean);
    for (const file of candidates) {
      try { if (fs.statSync(file).size >= MIN_LOGO_BYTES) return url; } catch { /* try the next location */ }
    }
    return '';
  } catch { return ''; }
}

function publishedReviews(businessId) {
  return db.prepare("SELECT rating, body, reviewer_name, submitted_at FROM reviews WHERE business_id = ? AND status = 'published' ORDER BY moderated_at DESC").all(businessId);
}

// The category record for a business (interior design when unset or unknown).
export const categoryOf = (b) => CATEGORY_BY_SLUG[b.category] || CATEGORY_BY_SLUG[DEFAULT_CATEGORY];

const coverStmt = db.prepare("SELECT title, property_type, style, cover_image FROM projects WHERE business_id = ? AND cover_image != '' ORDER BY created_at DESC LIMIT 1");

export function designerCard(b) {
  const tags = [...(b.property_types || '').split(',').filter(Boolean), ...(b.styles || '').split(',').filter(Boolean)];
  const logo = usableLogo(b.logo_url);
  // Lead with a real project photo; the firm's logo sits small in the corner. Falls back to the illustration.
  const project = coverStmt.get(b.id);
  const cover = project
    ? `<img class="cover" src="${esc(project.cover_image)}" alt="${esc([project.title, [project.property_type, project.style].filter(Boolean).join(' '), 'by', b.company_name].filter(Boolean).join(' – '))}" loading="lazy" width="600" height="450">`
    : `<img class="cover" src="${esc(placeholderIllustration(b.id))}" alt="" loading="lazy" width="600" height="450">`;
  const badge = logo ? `<span class="logo-badge"><img src="${esc(logo)}" alt="${esc(b.company_name)} logo" loading="lazy" width="48" height="48"></span>` : '';
  const img = cover + badge;
  return `
  <div class="dcard">
  <button type="button" class="save-btn" data-save="${esc(b.slug)}" aria-pressed="false" aria-label="Save ${esc(b.company_name)} to shortlist" title="Save to shortlist"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 21s-7-4.6-9.3-9A5.4 5.4 0 0 1 12 6.3 5.4 5.4 0 0 1 21.3 12C19 16.4 12 21 12 21z"/></svg></button>
  <a class="card designer-card" href="/designers/${esc(b.slug)}">
    <div class="thumb">${b.featured ? '<span class="pill-featured">Featured</span>' : ''}${img}</div>
    <div class="body">
      <h3>${esc(b.company_name)}</h3>
      <div class="muted">${esc(b.service_areas || 'Singapore')}</div>
      ${credentialBadges(b)}
      ${ratingBadge(summarise(publishedReviews(b.id)))}
      <div class="tag-row">${tags.slice(0, 4).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    </div>
  </a>
  </div>`;
}

function chipGroup(name, options, checkedList = []) {
  return `<div class="chip-group">${options.map((o) => `
    <label><input type="checkbox" name="${name}" value="${esc(o)}" ${checkedList.includes(o) ? 'checked' : ''}> ${esc(o)}</label>
  `).join('')}</div>`;
}

// Shown wherever it matters, and kept in one place so the pages cannot drift apart.
export const OWNER_NOTE = '';
const ACCESS_NOTE = 'A firm on a plan or trial sees your phone number and email when it receives your enquiry. Other firms see them only once they unlock it.';
const PRIVACY_LINK = 'See our <a href="/privacy">privacy policy</a>.';
export const CONTACT_NOTE = `${ACCESS_NOTE} If no firm has had access, we delete your contact details after 90 days. ${PRIVACY_LINK}`;

// Two quiet checks on every enquiry form: a field only a bot fills in, and the time the page was made.
export const antiSpamFields = () => `<div class="hp" aria-hidden="true"><label>Leave this empty<input type="text" name="hp_field" tabindex="-1" autocomplete="off"></label></div><input type="hidden" name="shown" value="${Date.now()}">`;

export const whatsappReplyField = (id) => `<div class="field checkbox-row">
    <input type="checkbox" id="${id}" name="whatsapp_ok" value="1">
    <label for="${id}" style="margin:0;">Reply by WhatsApp. The firms that receive my enquiry can message this Singapore number about my project.</label>
  </div>`;

export function leadFormHtml(prefill = {}, toBusiness = null) {
  const sel = (v, want) => (v === want ? ' selected' : '');
  return `
  <div class="lead-form-section" id="get-recommendations">
    <h2>${toBusiness ? `Send an enquiry to ${esc(toBusiness.company_name)}` : 'Tell us about your renovation'}</h2>
    <p class="section-sub">${toBusiness ? 'Tell them about your project. Your enquiry goes to this firm only.' : 'Tell us about your project. You choose whether other firms may see it.'}</p>
    <form class="panel wide" method="post" action="/leads">
      ${antiSpamFields()}
      <input type="hidden" name="category" value="interior-design">
      ${toBusiness ? `<input type="hidden" name="business" value="${esc(toBusiness.slug)}">` : ''}
      <div class="two-col">
        <div class="field"><label for="lf-name">Your name</label><input id="lf-name" type="text" name="name" autocomplete="name" required></div>
        <div class="field"><label for="lf-email">Email</label><input id="lf-email" type="email" name="email" autocomplete="email" required></div>
      </div>
      <div class="two-col">
        <div class="field"><label for="lf-phone">Phone</label><input id="lf-phone" type="tel" name="phone" autocomplete="tel"></div>
        <div class="field"><label for="lf-location">Location / estate</label><input id="lf-location" type="text" name="location" placeholder="e.g. Punggol, Tampines"></div>
      </div>
      <div class="two-col">
        <div class="field">
          <label for="lf-type">Property type</label>
          <select id="lf-type" name="property_type">
            <option value="">Select one</option>
            ${PROPERTY_TYPES.map((p) => `<option value="${esc(p)}"${sel(prefill.propertyType, p)}>${esc(p)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="lf-budget">Budget</label>
          <select id="lf-budget" name="budget_range">
            <option value="">Select a range</option>
            ${BUDGET_RANGES.map((r) => `<option value="${esc(r)}"${sel(prefill.budget, r)}>${esc(r)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label for="lf-style">Preferred style (optional)</label>
        <select id="lf-style" name="style">
          <option value="">No preference</option>
          ${STYLES.map((s) => `<option value="${esc(s)}"${sel(prefill.style, s)}>${esc(s)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="lf-message">Tell us about your project</label>
        <textarea id="lf-message" name="message" placeholder="e.g. 4-room HDB resale, looking to renovate kitchen and living room, hoping to start in 2 months">${esc(prefill.message || '')}</textarea>
      </div>
      ${whatsappReplyField('lf-whatsapp')}
      ${toBusiness ? `<p class="muted small">${toBusiness.house_firm && OWNER_NOTE ? `${OWNER_NOTE} ` : ''}${CONTACT_NOTE}</p>` : `<p class="small">Your enquiry and contact details go to the first firm that receives it.</p>
      <div class="field checkbox-row"><input type="checkbox" name="share_ok" id="lf-share" value="1"><label for="lf-share" style="margin:0;">If needed, also share my project and contact details with up to 2 other firms. This happens after 24 hours, or sooner if the first firm cannot take it.</label></div>
      <p class="muted small">Leave it unticked and only the first firm receives your enquiry. If you tick it: ${ACCESS_NOTE} You can ask us to stop before it is shared. ${PRIVACY_LINK}</p>`}
      <button class="btn btn-block" type="submit">Send my enquiry</button>
    </form>
  </div>`;
}

// A short quote request for a renovation trade (or the landed team), routed by category.
export function quoteFormHtml(category, heading, intro = '', toBusiness = null) {
  return `
  <div class="lead-form-section" id="request">
    <h2>${esc(heading)}</h2>
    ${intro ? `<p class="section-sub">${esc(intro)}</p>` : ''}
    <form class="panel wide" method="post" action="/leads">
      ${antiSpamFields()}
      <input type="hidden" name="category" value="${esc(category)}">
      ${toBusiness ? `<input type="hidden" name="business" value="${esc(toBusiness.slug)}">` : ''}
      <div class="two-col">
        <div class="field"><label for="qf-name">Your name</label><input id="qf-name" type="text" name="name" autocomplete="name" required></div>
        <div class="field"><label for="qf-email">Email</label><input id="qf-email" type="email" name="email" autocomplete="email" required></div>
      </div>
      <div class="two-col">
        <div class="field"><label for="qf-phone">Phone</label><input id="qf-phone" type="tel" name="phone" autocomplete="tel"></div>
        <div class="field"><label for="qf-location">Location / estate</label><input id="qf-location" type="text" name="location" placeholder="e.g. Punggol, Tampines"></div>
      </div>
      <div class="field"><label for="qf-type">Property type</label><select id="qf-type" name="property_type"><option value="">Select</option>${PROPERTY_TYPES.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="qf-message">What do you need?</label><textarea id="qf-message" name="message" placeholder="Describe the job, sizes or quantities, and when you need it done"></textarea></div>
      ${whatsappReplyField('qf-whatsapp')}
      <p class="muted small">${CONTACT_NOTE}</p>
      <button class="btn btn-block" type="submit">Request quotes</button>
    </form>
  </div>`;
}

export async function homeRoute(req, res, ctx) {
  const featured = db.prepare("SELECT * FROM businesses WHERE category = 'interior-design' AND approved = 1 ORDER BY featured DESC, created_at DESC LIMIT 6").all();
  const site = ctx.site;
  // The cost tools link here with ?type=...&budget=... (and the room planner with &brief=...) so the brief form starts filled in.
  const q = new URL(req.url, 'http://x').searchParams;
  const budgetLanding = q.get('start') === 'budget';
  const prefill = {
    propertyType: PROPERTY_TYPES.includes(q.get('type')) ? q.get('type') : undefined,
    budget: BUDGET_RANGES.includes(q.get('budget')) ? q.get('budget') : undefined,
    message: (q.get('brief') || '').slice(0, 1000) || undefined,
  };

  const opt = (value, text, want) => `<option value="${esc(value)}"${value === want ? ' selected' : ''}>${esc(text)}</option>`;
  const homeTypes = [['HDB', 'an HDB flat'], ['Condo', 'a condo'], ['Landed', 'a landed home'], ['Commercial', 'a commercial space']];
  const roomName = Object.fromEntries(ROOMS);
  const pic = (h, sizes, lazy = true) => `<img src="/images/homes/${h.file}-s.webp" srcset="/images/homes/${h.file}-s.webp 720w, /images/homes/${h.file}.webp ${h.w}w" sizes="${sizes}" width="${h.w}" height="${h.h}" alt="${esc(roomName[h.room])} in a ${esc(h.place)} home"${lazy ? ' loading="lazy" decoding="async"' : ''}>`;
  const ask = (h) => `/?brief=${encodeURIComponent(`I like the ${h.room === 'living' ? 'living room' : h.room} in the ${h.place} home on your site.`)}#get-recommendations`;
  const tile = (h, sizes) => `<a href="${ask(h)}" rel="nofollow" data-room="${h.room}">${pic(h, sizes)}<span>${esc(h.place)}</span></a>`;
  const [cover, ...homes] = HOMES;
  // A strip that mixes rooms, then the full wall in a mixed order too (round-robin by room).
  const byRoom = ROOMS.map(([k]) => homes.filter((h) => h.room === k));
  const mixed = [];
  for (let i = 0; mixed.length < homes.length; i += 1) for (const list of byRoom) if (list[i]) mixed.push(list[i]);
  const enquiry = `<section class="wrap ev-form">${leadFormHtml(prefill)}</section>`;
  const body = `
  <section class="ev-hero${budgetLanding ? ' ev-hero-budget' : ''}">
    ${pic(cover, '100vw', false).replace('<img ', '<img class="ev-cover" fetchpriority="high" ')}
    <div class="ev-copy">
      ${budgetLanding ? `
      <h1>Make your reno budget go further.</h1>
      <p class="ev-budget-detail">Tell us what you want to change, what you can keep and what you plan to spend.</p>
      <div class="ev-budget-actions">
        <a class="btn" href="#get-recommendations">Ask about my renovation</a>
        <a href="/tools/renovation-budget-planner">Plan my budget first</a>
      </div>` : `<h1>Find the home you want to come back to.</h1>
      <form class="ev-start" action="/#get-recommendations" method="get">
        <label>I have <select name="type" aria-label="Property type">${homeTypes.map(([v, t]) => opt(v, t, prefill.propertyType)).join('')}</select></label>
        <label>and about <select name="budget" aria-label="Budget">${BUDGET_RANGES.map((r) => opt(r, r.replace('Below', 'below').replace('Above', 'above'), prefill.budget || '$50k - $100k')).join('')}</select></label>
        <span>to spend.</span>
        <button type="submit">Start</button>
      </form>`}
    </div>
  </section>
  ${budgetLanding ? enquiry : ''}
  <div class="ev-strip" tabindex="0" role="region" aria-label="Homes, scroll sideways">${mixed.slice(0, 12).map((h) => tile(h, '280px')).join('')}</div>
  <section class="ev-homes" id="homes">
    <div class="ev-bar"><h2>Homes you can ask about</h2>
      <div class="ev-rooms" role="group" aria-label="Show rooms"><button type="button" data-show="" aria-pressed="true">All homes</button>${ROOMS.map(([k, t]) => `<button type="button" data-show="${k}" aria-pressed="false">${t}</button>`).join('')}</div></div>
    <div class="ev-wall">${mixed.slice(0, 41).map((h) => tile(h, '(max-width: 720px) 50vw, 33vw')).join('')}</div>
    <p class="ev-note">Homes by listed firms. Tap a home to ask about it.</p>
  </section>
  <script>(function(){var w=document.querySelector('.ev-wall'),bs=document.querySelectorAll('.ev-rooms button');bs.forEach(function(b){b.addEventListener('click',function(){var r=b.dataset.show;bs.forEach(function(x){x.setAttribute('aria-pressed',String(x===b))});w.classList.toggle('filtered',!!r);w.querySelectorAll('a').forEach(function(a){a.hidden=!!r&&a.dataset.room!==r})})})})();</script>
  ${budgetLanding ? '' : enquiry}
  <section class="wrap">
    <h2>Designers on Layered</h2>
    <p class="section-sub">Compare their work, and check their HDB licence and CaseTrust details.</p>
    <div class="grid grid-3">${featured.map(designerCard).join('') || '<p class="muted">No designers listed yet.</p>'}</div>
    <p style="margin-top:20px"><a href="/designers">Browse the full directory</a></p>
  </section>
  <section class="wrap">
    <h2>Plan it yourself first</h2>
    <p class="section-sub">Free tools that work together, so what you draw and price becomes a clear brief.</p>
    <div class="steps">
      <div class="step"><h3>Draw your layout</h3><p>Place rooms, wardrobes and kitchen cabinets to scale. Layered works out the floor area and carpentry foot runs.</p><a href="/tools/room-planner">Open the room planner</a></div>
      <div class="step"><h3>Price the plan</h3><p>See an itemised range from 2026 unit rates, with a buffer, before any firm has quoted.</p><a href="/tools/renovation-cost-estimator">Open the cost estimator</a></div>
      <div class="step"><h3>Quick budget</h3><p>Estimate an HDB, condo, kitchen and bathroom or office budget from 2026 price ranges.</p><a href="/tools/renovation-cost-calculator">Open the cost calculator</a></div>
    </div>
  </section>
  <section class="wrap">
    <h2>By type of home</h2>
    <div class="ev-links">${Object.entries(PROPERTY_PAGES).map(([k, p]) => `<a href="/interior-designers/${k}">${esc(p.propertyType === 'HDB' ? 'HDB flats' : p.propertyType === 'Condo' ? 'Condos' : p.propertyType === 'Landed' ? 'Landed homes' : 'Commercial')}</a>`).join('')}<a href="/landed">Landed A&amp;A and rebuild</a><a href="/services">Lighting, aircon, movers and more</a></div>
  </section>
  <section class="wrap">
    <h2>Renovation guides</h2>
    <p class="section-sub">Costs, permits and how to pick the right firm, explained in plain English.</p>
    <div class="grid grid-3">
      ${GUIDES.slice(0, 3).map((g) => `<a class="card guide-card" href="/guides/${g.slug}"><div class="body"><h3>${esc(g.title)}</h3><p>${esc(g.summary)}</p></div></a>`).join('')}
    </div>
    <p style="margin-top:20px"><a href="/guides">All renovation guides</a></p>
  </section>
  `;
  res.end(layout({
    fullTitle: 'Interior Designers & Renovation in Singapore | Layered',
    description: 'Find and compare trusted interior designers and renovation firms in Singapore for HDB, condo, landed and commercial projects. Enquire free.',
    path: '/', site, theme: 'evening home',
    body, business: ctx.business, flash: ctx.flash,
    jsonLd: [organizationSchema(site), websiteSchema(site)],
  }));
}

export async function directoryRoute(req, res, ctx, url) {
  const propertyType = url.searchParams.get('property_type') || '';
  const style = url.searchParams.get('style') || '';
  const credential = url.searchParams.get('credential') || '';
  let sql = "SELECT * FROM businesses WHERE category = 'interior-design' AND approved = 1";
  const params = [];
  if (propertyType) { sql += " AND (',' || property_types || ',') LIKE ?"; params.push(`%,${propertyType},%`); }
  if (style) { sql += " AND (',' || styles || ',') LIKE ?"; params.push(`%,${style},%`); }
  if (credential === 'hdb') sql += " AND hdb_licence_no != ''";
  else if (credential === 'casetrust') sql += " AND casetrust != ''";
  else if (credential === 'gold') sql += " AND casetrust = 'casetrust_gold'";
  else if (credential === 'verified') sql += " AND ((hdb_licence_no != '' AND hdb_verified_value = hdb_licence_no AND hdb_verified_at >= datetime('now', '-365 days')) OR (casetrust != '' AND casetrust_verified_value = casetrust AND casetrust_verified_at >= datetime('now', '-365 days')))";
  sql += ' ORDER BY featured DESC, created_at DESC';
  const list = db.prepare(sql).all(...params);

  // Canonical: a single known property-type or style filter points at its landing page;
  // any other filtered view is a thin variation of /designers, so keep it out of the index.
  const validType = Object.entries(PROPERTY_PAGES).find(([, p]) => p.propertyType === propertyType);
  const validStyle = Object.entries(STYLE_PAGES).find(([, st]) => st.style === style);
  const filterCount = [propertyType, style, credential].filter(Boolean).length;
  let path = '/designers';
  let robots;
  if (filterCount === 1 && propertyType && validType) path = `/interior-designers/${validType[0]}`;
  else if (filterCount === 1 && style && validStyle) path = `/interior-designers/style/${validStyle[0]}`;
  else if (filterCount > 0) robots = 'noindex,follow';

  const body = `
  <section class="wrap page-head">
    ${breadcrumbNav([{ name: 'Home', path: '/' }, { name: 'Interior designers', path: '/designers' }])}
    <h1>Interior designers and renovation firms in Singapore</h1>
    <p class="section-sub">${list.length} firm${list.length === 1 ? '' : 's'} found. Filter by property type, style and credentials, or jump to <a href="/interior-designers/hdb">HDB</a>, <a href="/interior-designers/condo">condo</a>, <a href="/interior-designers/landed">landed</a> and <a href="/interior-designers/commercial">commercial</a> designers.</p>
  </section>
  <section class="wrap">
    <form class="panel wide filter-bar" method="get" action="/designers">
      <div class="two-col">
        <div class="field">
          <label for="f-type">Property type</label>
          <select id="f-type" name="property_type" onchange="this.form.submit()">
            <option value="">Any</option>
            ${PROPERTY_TYPES.map((p) => `<option value="${esc(p)}" ${p === propertyType ? 'selected' : ''}>${esc(p)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="f-style">Style</label>
          <select id="f-style" name="style" onchange="this.form.submit()">
            <option value="">Any</option>
            ${STYLES.map((s) => `<option value="${esc(s)}" ${s === style ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label for="f-credential">Credentials</label>
        <select id="f-credential" name="credential" onchange="this.form.submit()">
          <option value="">Any</option>
          <option value="hdb" ${credential === 'hdb' ? 'selected' : ''}>HDB licensed</option>
          <option value="casetrust" ${credential === 'casetrust' ? 'selected' : ''}>CaseTrust accredited (any)</option>
          <option value="gold" ${credential === 'gold' ? 'selected' : ''}>CaseTrust Gold</option>
          <option value="verified" ${credential === 'verified' ? 'selected' : ''}>Checked by Layered</option>
        </select>
      </div>
    </form>
    <h2 class="sr-only">Designers</h2>
    <div class="grid grid-3">${list.map(designerCard).join('') || '<p class="muted">No designers match those filters yet.</p>'}</div>
  </section>`;
  res.end(layout({
    theme: 'evening',
    title: 'Interior Designers in Singapore: Compare Firms',
    description: 'Browse interior designers and renovation firms in Singapore. Filter by HDB, condo, landed or commercial, by style, and by HDB licence and CaseTrust credentials.',
    path, robots, site: ctx.site, body, business: ctx.business, flash: ctx.flash,
    jsonLd: breadcrumbSchema(ctx.site, [{ name: 'Home', path: '/' }, { name: 'Interior designers', path: '/designers' }]),
  }));
}

export async function designerProfileRoute(req, res, ctx, slug) {
  const site = ctx.site;
  const b = db.prepare('SELECT * FROM businesses WHERE slug = ?').get(slug);
  // A firm waiting for approval is visible only to itself and to admins.
  if (!b || (!b.approved && !ctx.isAdmin && ctx.business?.id !== b.id)) {
    res.statusCode = 404;
    res.end(layout({ title: 'Designer not found', noindex: true, site, body: '<div class="wrap" style="padding:60px 0;"><h1>Designer not found</h1><p><a href="/designers">Browse all designers</a></p></div>', business: ctx.business }));
    return;
  }
  const projects = db.prepare('SELECT * FROM projects WHERE business_id = ? ORDER BY created_at DESC').all(b.id);
  const types = (b.property_types || '').split(',').filter(Boolean);
  const styles = (b.styles || '').split(',').filter(Boolean);
  const tags = [...types, ...styles];
  const path = `/designers/${b.slug}`;
  const cat = categoryOf(b);
  const isDesigner = cat.slug === DEFAULT_CATEGORY;
  const trail = isDesigner
    ? [{ name: 'Home', path: '/' }, { name: 'Interior designers', path: '/designers' }, { name: b.company_name, path }]
    : cat.path === '/landed'
      ? [{ name: 'Home', path: '/' }, { name: 'Landed A&A and rebuild', path: '/landed' }, { name: b.company_name, path }]
      : [{ name: 'Home', path: '/' }, { name: 'Renovation services', path: '/services' }, { name: cat.plural, path: cat.path }, { name: b.company_name, path }];

  const logo = usableLogo(b.logo_url);
  const bioText = (b.bio || '').replace(/\s+/g, ' ').trim();
  const fallbackDesc = isDesigner
    ? `${b.company_name} is an interior design and renovation firm in Singapore${types.length ? ` taking on ${types.join(', ')} projects` : ''}${styles.length ? ` in ${styles.join(', ')} styles` : ''}. View projects and credentials, then request a quote.`
    : `${b.company_name}: ${cat.name.toLowerCase()} in Singapore${b.service_areas ? `, serving ${b.service_areas}` : ''}. View their work and details, then request a quote on Layered.`;
  // A short bio makes a too-short meta description, so a short one is extended with the standard sentence.
  const description = (bioText.length >= 110
    ? bioText
    : bioText.length >= 60
      ? `${bioText.replace(/[.\s]+$/, '')}. ${fallbackDesc}`
    : isDesigner
      ? `${b.company_name} is an interior design and renovation firm in Singapore${types.length ? ` taking on ${types.join(', ')} projects` : ''}${styles.length ? ` in ${styles.join(', ')} styles` : ''}. View projects and credentials, then request a quote.`
      : `${b.company_name}: ${cat.name.toLowerCase()} in Singapore${b.service_areas ? `, serving ${b.service_areas}` : ''}. View their work and details, then request a quote on Layered.`
  ).slice(0, 155).replace(/\s+\S*$/, (m) => (bioText.length > 155 ? '…' : m));

  const extra = (p) => photoList(p).filter((u) => u !== p.cover_image).slice(0, 11);
  const caption = (p) => [p.title, p.photo_credit].filter(Boolean).join(' · ');
  const projectAlt = (p) => [p.title, [p.property_type, p.style].filter(Boolean).join(' '), 'interior design by', b.company_name, 'Singapore'].filter(Boolean).join(' – ').replace(/ – interior design by – /, ' – interior design by ');

  const safeWebsite = normaliseWebsiteUrl(b.website_url).value;
  const localBusiness = {
    '@context': 'https://schema.org',
    '@type': 'HomeAndConstructionBusiness',
    '@id': abs(site, path) + '#business',
    name: b.company_name,
    url: abs(site, path),
    ...(safeWebsite ? { sameAs: [safeWebsite] } : {}),
    description,
    areaServed: { '@type': 'Country', name: 'Singapore' },
    address: { '@type': 'PostalAddress', addressCountry: 'SG' },
    knowsAbout: isDesigner ? [...types.map((t) => `${t} interior design`), ...styles.map((t) => `${t} interior design`)] : [cat.name],
    image: [logo, ...projects.slice(0, 5).map((p) => p.cover_image)].filter(Boolean).map((u) => abs(site, u)),
  };
  // Credentials are deliberately left out of structured data: they are self-declared and
  // unverified, so we don't assert them to search engines.

  const reviews = publishedReviews(b.id);
  Object.assign(localBusiness, reviewSchema(reviews) || {});

  const banner = projects.find((p) => p.cover_image)?.cover_image || '';
  const body = `
  <div class="profile-hero"${banner ? ` style="background-image:url('${esc(banner)}')"` : ''}>
    <div class="wrap row">
      <div class="logo-circle" style="${logo ? `background-image:url('${esc(logo)}')` : ''}" role="img" aria-label="${esc(b.company_name)} logo">${logo ? '' : esc(initials(b.company_name))}</div>
      <div>
        ${b.featured ? '<span class="pill-featured">Featured</span>' : ''}
        <h1>${esc(b.company_name)}</h1>
        <p class="muted" style="margin:0 0 8px;">${isDesigner ? 'Interior design &amp; renovation' : esc(cat.name)} · ${esc(b.service_areas || 'Singapore')}</p>
        ${credentialBadges(b)}
        <p style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><button type="button" class="btn btn-outline btn-sm" data-save="${esc(b.slug)}" aria-pressed="false">Save to shortlist</button>${websiteLinkHtml(b)}</p>
        <div class="tag-row">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      </div>
    </div>
  </div>
  <div class="wrap">${breadcrumbNav(trail)}</div>
  <section class="wrap">
    <div class="grid grid-2 profile-grid">
      <div>
        ${credentialsPanel(b)}
        ${b.house_firm && OWNER_NOTE ? `<p class="muted small">${esc(OWNER_NOTE)}</p>` : ''}
        <h2>About ${esc(b.company_name)}</h2>
        <p>${esc(b.bio) || '<span class="muted">This business hasn\'t added a bio yet.</span>'}</p>
        <h2>Projects (${projects.length})</h2>
        <div class="project-grid${projects.length >= 3 ? ' gallery' : ''}">
          ${projects.map((p) => {
            const src = p.cover_image || placeholderIllustration(p.id);
            const alt = p.cover_image ? projectAlt(p) : '';
            return `
          <div class="card project-card">
            <div class="thumb">${p.cover_image
              ? `<button type="button" class="lb-open" data-src="${esc(src)}" data-caption="${esc(caption(p))}" aria-label="View larger: ${esc(p.title)}"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" width="600" height="450" onerror="this.onerror=null;this.src='${esc(placeholderIllustration(p.id))}'"></button>`
              : `<img src="${esc(src)}" alt="" loading="lazy" width="600" height="450">`}</div>
            ${extra(p).length ? `<div class="thumb-strip">${extra(p).map((u, i) => `<button type="button" class="lb-open" data-src="${esc(u)}" data-caption="${esc(caption(p))}" aria-label="View photo ${i + 2} of ${esc(p.title)}"><img src="${esc(u)}" alt="${esc(`${projectAlt(p)} – photo ${i + 2}`)}" loading="lazy" width="120" height="90"></button>`).join('')}</div>` : ''}
            <div class="body">
              <h3>${esc(p.title)}</h3>
              <div class="tag-row">${[p.property_type, p.style].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
              ${p.description ? `<p class="muted small project-desc">${esc(p.description.length > 150 ? p.description.slice(0, 147).trimEnd() + '…' : p.description)}</p>` : ''}
              ${p.photo_credit ? `<p class="muted small photo-credit">${esc(p.photo_credit)}</p>` : ''}
            </div>
          </div>`;
          }).join('') || '<p class="muted">No projects uploaded yet.</p>'}
        </div>
      </div>
      <div>${isDesigner ? leadFormHtml({}, b) : quoteFormHtml(cat.path === '/landed' ? 'landed' : cat.slug, cat.path === '/landed' ? 'Send a landed project brief' : `Request quotes from ${cat.plural.toLowerCase()}`, '', b)}</div>
    </div>
  </section>
  <section class="wrap" id="reviews">${reviewsSection(b, reviews)}</section>
  <dialog class="lightbox" id="lightbox" aria-label="Project photo"><button type="button" class="lb-close" aria-label="Close">×</button><figure><img src="" alt="" width="1200" height="800"><figcaption></figcaption></figure></dialog>
  <script>(function(){var d=document.getElementById('lightbox');if(!d||!d.showModal)return;var img=d.querySelector('img'),cap=d.querySelector('figcaption');
  document.querySelectorAll('.lb-open').forEach(function(b){b.addEventListener('click',function(){img.src=b.dataset.src;img.alt=b.querySelector('img').alt;cap.textContent=b.dataset.caption;d.showModal()})});
  d.querySelector('.lb-close').addEventListener('click',function(){d.close()});d.addEventListener('click',function(e){if(e.target===d)d.close()});})();</script>`;
  res.end(layout({
    theme: 'evening',
    fullTitle: (`${b.company_name} | Interior Designer in Singapore`.length <= 62 ? `${b.company_name} | Interior Designer in Singapore` : `${b.company_name} | Interior Designer`).slice(0, 62),
    description, path, site,
    image: projects.find((p) => p.cover_image)?.cover_image || logo || undefined,
    body, business: ctx.business, flash: ctx.flash,
    jsonLd: [localBusiness, breadcrumbSchema(site, trail)],
  }));
}

// Where a landed or trade request goes: up to two each of architects, engineers and builders, or up to three firms in
// that trade. General interior design enquiries go through lib/leadRouting.js instead (Carpenters first).
export const MAX_TRADE_FIRMS = 3;
export function matchLead(category) {
  if (category === 'landed') {
    return LANDED_PROS.flatMap((p) => db.prepare('SELECT * FROM businesses WHERE category = ? AND approved = 1 ORDER BY featured DESC, created_at DESC LIMIT 2').all(p.slug));
  }
  if (category !== DEFAULT_CATEGORY) {
    return db.prepare('SELECT * FROM businesses WHERE category = ? AND approved = 1 ORDER BY featured DESC, created_at DESC LIMIT ?').all(category, MAX_TRADE_FIRMS);
  }
  return [];
}

export async function submitLeadRoute(req, res, ctx, fields) {
  const category = fields.category === 'landed' ? 'landed' : validCategory(fields.category);
  const back = category === 'landed' ? '/landed' : category === DEFAULT_CATEGORY ? '/' : `/services/${category}`;
  const name = (fields.name || '').trim();
  const email = (fields.email || '').trim();
  if (!name || !email) {
    res.writeHead(302, { Location: back + '?err=' + encodeURIComponent('Please provide at least your name and email.') });
    res.end();
    return;
  }

  const whatsappOk = fields.whatsapp_ok === '1';
  const whatsappNumber = whatsappOk ? singaporeWhatsAppNumber(fields.phone) : '';
  if (whatsappOk && !whatsappNumber) {
    res.writeHead(302, { Location: back + '?err=' + encodeURIComponent('Enter a valid Singapore number to get your reply by WhatsApp.') });
    res.end();
    return;
  }

  let message = String(fields.message || '');
  let propertyType = fields.property_type || '';
  if (category === 'landed') {
    const scope = { aa: 'Addition and alteration (A&A)', rebuild: 'Reconstruction / rebuild', new: 'New erection' }[fields.scope] || '';
    const house = (LANDED_COSTS.rebuild[fields.house_type] || {}).label || '';
    message = [scope && `Scope: ${scope}.`, house && `House: ${house}.`, message].filter(Boolean).join(' ');
    propertyType = 'Landed';
  }

  // An enquiry sent from one firm's profile goes to that firm only. If that firm is gone or waiting for approval, say so
  // rather than passing the homeowner's details to firms they did not choose.
  const direct = fields.business ? db.prepare('SELECT * FROM businesses WHERE slug = ? AND approved = 1').get(String(fields.business)) : null;
  if (fields.business && !direct) {
    res.writeHead(302, { Location: back + '?err=' + encodeURIComponent('That firm is no longer listed on Layered, so your enquiry was not sent.') });
    res.end();
    return;
  }
  const general = !direct && category === DEFAULT_CATEGORY;
  const shareOk = general && fields.share_ok === '1';

  const insertLead = db.prepare(`INSERT INTO leads (name, email, phone, property_type, style, budget_range, location, message, category, share_ok, share_ok_at, whatsapp_ok)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const info = insertLead.run(name, email, whatsappOk ? '+' + whatsappNumber : fields.phone || '', propertyType, fields.style || '', fields.budget_range || '', fields.location || '', message.slice(0, 5000), category, shareOk ? 1 : 0, shareOk ? sqlTime(new Date()) : null, whatsappOk ? 1 : 0);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(info.lastInsertRowid);

  // Junk is kept aside for an admin to check. The sender sees the same thank-you, so a bot learns nothing.
  const verdict = spamCheck({ ...fields, name, message: String(fields.message || '') }, { isLanded: category === 'landed', siteHost: new URL(ctx.site || 'https://layeredsg.com').hostname });
  if (verdict.spam) {
    db.prepare('UPDATE leads SET spam = 1, spam_why = ?, spam_route = ? WHERE id = ?').run(`${verdict.why} (score ${verdict.score})`, direct ? `direct:${direct.slug}` : general ? 'house' : category, lead.id);
    res.writeHead(302, { Location: back + '?ok=' + encodeURIComponent(`Thanks ${name}! We've received your request.`) });
    res.end();
    return;
  }

  const matches = direct ? [direct] : general ? [] : matchLead(category);
  for (const business of matches) deliverLead(db, lead, business);
  const sentToHouse = general && routeDesignLead(db, lead) === 'house';

  const noun = category === 'landed' ? 'professional' : 'firm';
  const msg = general
    ? (sentToHouse
      ? `Thanks ${name}! Your enquiry has been received and the first firm will reply. ${shareOk ? 'If needed, we may then share it with up to 2 other firms, as you agreed.' : 'It will not be shared with other firms.'}`
      : `Thanks ${name}! We've received your request and will pass it on soon.`)
    : matches.length
    ? (direct
      ? `Thanks ${name}! Your enquiry has been sent to ${direct.company_name}. They see your contact details now if they are on a plan or trial, or once they unlock it.`
      : `Thanks ${name}! We've sent your request to ${matches.length} matching ${noun}${matches.length === 1 ? '' : 's'}. A firm sees your contact details now if it is on a plan or trial, or once it unlocks your enquiry.`)
    : `Thanks ${name}! We've received your request. No firms in this category are listed yet, so we'll pass it on as soon as suitable firms join.`;
  // ga_* tell the next page to report one GA4 conversion event (no personal data); see gaSnippet in lib/render.js.
  const ga = `&ga_event=lead&ga_cat=${encodeURIComponent(category)}${direct ? '&ga_direct=1' : ''}`;
  res.writeHead(302, { Location: back + '?ok=' + encodeURIComponent(msg) + (matches.length || sentToHouse ? ga : '') });
  res.end();
}
