import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseWebsiteUrl, websiteLinkHtml } from '../lib/websiteLink.js';

test('normaliseWebsiteUrl accepts valid public http/https URLs and bare domains', () => {
  assert.deepEqual(normaliseWebsiteUrl(''), { value: '' });
  assert.deepEqual(normaliseWebsiteUrl('https://carpenters.com.sg'), { value: 'https://carpenters.com.sg/' });
  assert.deepEqual(normaliseWebsiteUrl('carpenters.com.sg/condo-interior-design'), { value: 'https://carpenters.com.sg/condo-interior-design' });
  assert.deepEqual(normaliseWebsiteUrl('http://studio.example.sg/work'), { value: 'http://studio.example.sg/work' });
});

test('normaliseWebsiteUrl rejects unsafe or invalid URLs', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com', 'https://localhost/test', 'https://127.0.0.1/', 'not a url', 'example']) {
    const res = normaliseWebsiteUrl(bad);
    assert.ok(res.error, `expected error for ${bad}`);
  }
});

test('websiteLinkHtml renders clean link for valid website and omits invalid/blank', () => {
  const html = websiteLinkHtml({ website_url: 'https://www.carpenters.com.sg/' });
  assert.match(html, /href="https:\/\/www\.carpenters\.com\.sg\/"/);
  assert.match(html, /Visit website \(carpenters\.com\.sg\)/);
  assert.match(html, /rel="noopener"/);
  assert.equal(websiteLinkHtml({ website_url: '' }), '');
  assert.equal(websiteLinkHtml({ website_url: 'javascript:alert(1)' }), '');
});
