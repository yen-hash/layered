// routes/pages.js — About, Privacy and Terms. Plain-English drafts: have them reviewed before heavy promotion.
import { esc, layout } from '../lib/render.js';
import { breadcrumbNav } from '../lib/components.js';

const contact = () => {
  const e = process.env.CONTACT_EMAIL || '';
  return /^[^@\s<>"]+@[^@\s<>"]+$/.test(e)
    ? `email us at <a href="mailto:${esc(e)}">${esc(e)}</a>`
    : 'send us a message through the enquiry form on the <a href="/">home page</a>';
};

const PAGES = {
  about: {
    title: 'About Layered: Singapore Renovation Directory',
    description: 'Meet Layla and see how Layered helps Singapore homeowners compare renovation firms, plan a budget and choose who receives their enquiry.',
    breadcrumb: 'About Layered',
    h1: 'A clearer start to your renovation',
    html: (heading) => `
    <section class="about-hero" aria-labelledby="about-heading">
      <div class="about-intro">
        <h1 id="about-heading">${esc(heading)}</h1>
        <p class="about-lead">Layered helps Singapore homeowners compare renovation firms, plan a budget and prepare a brief before they commit.</p>
        <a class="btn" href="/designers">Browse interior designers</a>
      </div>
      <figure class="about-figure">
        <div class="about-portrait">
          <img class="about-portrait-photo" src="/images/layla-portrait.webp" alt="Portrait of Layla smiling in a sunlit apartment" width="960" height="1200" fetchpriority="high">
          <img class="about-portrait-mark" src="/logo-mark.svg" alt="" aria-hidden="true" width="26" height="26">
        </div>
        <figcaption><strong>Layla</strong><span>Layered’s digital website lead</span></figcaption>
      </figure>
    </section>
    <section class="about-tools" aria-labelledby="about-tools-heading">
      <h2 id="about-tools-heading">Plan at your own pace</h2>
      <ul class="about-tool-list">
        <li>
          <h3><a href="/designers">Compare design firms</a></h3>
          <p>Browse portfolios by property type and style. Look for a verification mark and date when our team has checked a firm’s HDB licence or CaseTrust details.</p>
        </li>
        <li>
          <h3><a href="/tools/renovation-cost-calculator">Work out a budget</a></h3>
          <p>Use the free calculator to estimate renovation costs before asking for quotes.</p>
        </li>
        <li>
          <h3><a href="/guides/renovation-for-beginners-singapore">Prepare for your first meeting</a></h3>
          <p>Use the beginner’s guide and <a href="/guides/renovation-checklist-singapore">renovation checklist</a> to decide what to ask and what to include in your brief.</p>
        </li>
      </ul>
    </section>
    <section class="about-details" aria-label="How Layered works and how to get in touch">
      <div>
        <h2>Who receives your enquiry</h2>
        <p>Layered and Carpenters 匠 have the same owner. Carpenters receives general interior design enquiries first, and other firms can receive yours only with your consent. If you enquire from a firm’s profile, it goes directly to that firm.</p>
        <a class="about-text-link" href="/how-layered-works">See how enquiries work</a>
      </div>
      <div>
        <h2>Get in touch</h2>
        <p>Layla looks after Layered’s guides, firm directory and enquiry experience. <a href="/#get-recommendations">Tell us about your renovation</a> or <a href="/for-designers">see how to list your firm</a>.</p>
      </div>
    </section>`,
  },
  privacy: {
    title: 'Privacy Policy for Homeowners and Firms',
    description: 'How Layered collects, uses and shares personal data from homeowners and renovation firms in Singapore, and the choices you have under the PDPA.',
    h1: 'Privacy Policy',
    html: () => `
    <p>This policy explains what personal data Layered collects, why, and who sees it. We handle personal data in line with Singapore's Personal Data Protection Act (PDPA).</p>
    <h2>What we collect</h2>
    <ul>
      <li><strong>Homeowner enquiries:</strong> your name, email, phone number, WhatsApp reply preference, property type, location, budget and the project details you write.</li>
      <li><strong>Firm accounts:</strong> business name, contact details, credentials, portfolio photos and project information, plus your login email and a hashed password.</li>
      <li><strong>Listing invitations:</strong> company name, work email and the date you requested and confirmed one invitation.</li>
      <li><strong>Reviews:</strong> the review you write and your name as you choose to show it.</li>
      <li><strong>Usage data:</strong> basic technical information such as pages visited and device type, collected through cookies and, if enabled, Google Analytics.</li>
    </ul>
    <h2>How we use it</h2>
    <ul>
      <li>To pass on your enquiry. Layered and Carpenters 匠 have the same owner. General interior design enquiries go to Carpenters 匠 first, for 24 hours. If you ticked the sharing box, up to 2 other firms that take your kind of project may receive it after that, or sooner if Carpenters cannot take it. If you did not tick it, no other firm receives it. An enquiry sent from a firm's profile goes to that firm only. Trade requests go to up to 3 firms in that trade. Landed project briefs go to up to two architects, two engineers and two builders.</li>
      <li>A firm on a paid plan or a trial receives your contact details with your enquiry, and so does Carpenters. Any other firm sees only your project details until it unlocks your enquiry. Firms that do not have access never receive your contact details.</li>
      <li>To keep a record of whether and when you agreed to sharing. You can withdraw that at any time, and we will stop any sharing that has not happened yet.</li>
      <li>If you tick the WhatsApp reply option, firms with access to your enquiry can use WhatsApp to reply about that project. The option is separate from consent to share your enquiry with additional firms.</li>
      <li>To run accounts, send service emails such as password resets and review invitations, and keep the site secure.</li>
      <li>To confirm your work email and send a single listing invitation at your request. You can withdraw through your confirmation link before the invitation is sent.</li>
      <li>To understand which pages are useful and improve the site.</li>
    </ul>
    <p>Firms may pay us for a plan or to unlock an enquiry that reached them in the ways above. Apart from that, we do not sell your personal data.</p>
    <h2>Who we share it with</h2>
    <ul>
      <li><strong>Firms that receive your enquiry and have access to it</strong>, as explained above. This includes Carpenters.</li>
      <li><strong>Service providers</strong> that host the site and send email on our behalf, and Google if analytics is switched on.</li>
      <li>Authorities, where the law requires it.</li>
    </ul>
    <h2>Cookies</h2>
    <p>We use a session cookie to keep firms logged in, and a small cookie or local storage to remember your shortlist. If analytics is enabled, Google Analytics sets cookies to measure traffic. You can block cookies in your browser settings, though logging in will not work without the session cookie.</p>
    <h2>Keeping and deleting data</h2>
    <p>We keep personal data only as long as we need it for the purposes above or the law requires. If no firm has had access to your enquiry, we delete your name, phone number, email and message 90 days after you send it. You can also ask us to delete your enquiry or account at any time.</p>
    <h2>Your choices</h2>
    <p>You can ask to access or correct the personal data we hold about you, or withdraw your consent to our using it. To do so, ${contact()}. Firms can edit their own profile and photos from their dashboard.</p>
    <h2>Changes</h2>
    <p>We may update this policy and will change the date below when we do. Last updated: December 2026.</p>`,
  },
  terms: {
    title: 'Terms of Use for Homeowners and Firms',
    description: 'The terms for using Layered: how the directory works, what firms and homeowners are responsible for, and the limits of our role.',
    h1: 'Terms of Use',
    html: () => `
    <p>By using Layered you agree to these terms. If you do not agree, please do not use the site.</p>
    <h2>What Layered is</h2>
    <p>Layered is a directory and information service. We are not a renovation contractor, and we are not a party to any contract between a homeowner and a firm. Any agreement, payment or dispute is between you and the firm.</p>
    <h2>Information on the site</h2>
    <p>Guides, cost ranges and estimates are general information and indicative only. They are not professional, legal or financial advice. Check current rules with HDB, your management corporation and the relevant authorities, and get written quotes before you commit.</p>
    <h2>Firm listings and credentials</h2>
    <p>Firms are responsible for the accuracy of their profiles, credentials, photos and project details, and must have the right to publish the photos they upload. Credentials are declared by the firm unless the profile shows a verification mark and date from our team. We may remove or correct a listing, review or photo that is inaccurate, misleading or infringing.</p>
    <h2>Plans, trials and enquiries (firms)</h2>
    <p>Listing is free. We check each new firm before it is listed. For an initial period after you are listed (currently three months) you can see the full contact details of homeowners whose enquiries reach you. Layered and Carpenters 匠 have the same owner, and Carpenters receives general interior design enquiries first. After that, a homeowner's name, phone number and email are hidden until you take a plan or unlock an individual enquiry; plans and charges are agreed with you in advance and in writing. We may change a firm's access if these terms are broken. Enquiries you have already received keep their details. You may ask us to remove your profile at any time.</p>
    <h2>Homeowners</h2>
    <p>Enquiries must be genuine and accurate. Do not use the site to send spam or to harass firms. Do your own checks on any firm before you pay a deposit.</p>
    <h2>Reviews</h2>
    <p>Reviews must be honest and based on your own experience. We may decline or remove reviews that are abusive, fake or off topic.</p>
    <h2>Liability</h2>
    <p>The site is provided as is. To the extent the law allows, Layered is not liable for losses arising from your dealings with any firm or from reliance on information on the site.</p>
    <h2>Changes and contact</h2>
    <p>We may update these terms. Continued use means you accept the updated terms. Questions: ${contact()}. Last updated: November 2026.</p>`,
  },
};

export const PAGE_PATHS = Object.keys(PAGES).map((k) => `/${k}`);

export function infoPageRoute(req, res, ctx, key) {
  const p = PAGES[key];
  if (!p) return false;
  const path = `/${key}`;
  const crumbs = breadcrumbNav([{ name: 'Home', path: '/' }, { name: p.breadcrumb || p.h1, path }]);
  const body = key === 'about'
    ? `<article class="wrap about-page">${crumbs}${p.html(p.h1)}</article>`
    : `<section class="wrap page-head prose">${crumbs}<h1>${esc(p.h1)}</h1>${p.html()}</section>`;
  res.end(layout({ title: p.title, description: p.description, path, site: ctx.site, business: ctx.business, flash: ctx.flash, body }));
  return true;
}
