// lib/websiteLink.js — optional official website link shown on approved firm profiles.
import { esc } from './render.js';

// Returns { value } ('' to clear) or { error }.
export function normaliseWebsiteUrl(raw) {
  const v = String(raw || '').trim();
  if (!v) return { value: '' };
  if (v.length > 300 || /\s/.test(v)) {
    return { error: 'Enter a valid website address (for example, https://example.com.sg).' };
  }
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    return { error: 'That website address does not look valid.' };
  }
  const host = u.hostname.toLowerCase();
  if (
    (u.protocol !== 'https:' && u.protocol !== 'http:') ||
    !host.includes('.') ||
    host === 'localhost' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    u.username ||
    u.password
  ) {
    return { error: 'Use a public http:// or https:// website address (for example, https://example.com.sg).' };
  }
  return { value: u.toString() };
}

export function websiteLinkHtml(b) {
  const { value } = normaliseWebsiteUrl(b?.website_url);
  if (!value) return '';
  const host = new URL(value).hostname.replace(/^www\./, '');
  return `<a class="btn btn-outline btn-sm" href="${esc(value)}" target="_blank" rel="noopener">Visit website (${esc(host)})</a>`;
}
