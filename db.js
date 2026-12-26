// db.js — SQLite data layer using Node's built-in node:sqlite (no npm dependency).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'app.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS businesses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    company_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone TEXT,
    contact_name TEXT,
    property_types TEXT DEFAULT '',
    styles TEXT DEFAULT '',
    service_areas TEXT DEFAULT 'Islandwide',
    bio TEXT DEFAULT '',
    logo_url TEXT DEFAULT '',
    notify_email INTEGER DEFAULT 1,
    notify_sms INTEGER DEFAULT 0,
    notify_phone TEXT DEFAULT '',
    featured INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    property_type TEXT DEFAULT '',
    style TEXT DEFAULT '',
    description TEXT DEFAULT '',
    cover_image TEXT DEFAULT '',
    images TEXT DEFAULT '[]',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    property_type TEXT,
    style TEXT,
    budget_range TEXT,
    location TEXT,
    message TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS listing_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_name TEXT NOT NULL,
    firm_key TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    consent_version TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    requested_at INTEGER NOT NULL,
    confirmed_at INTEGER,
    withdrawn_at INTEGER,
    batch_day TEXT,
    attempted_at INTEGER,
    sent_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_listing_invites_batch ON listing_invites(batch_day);
  CREATE INDEX IF NOT EXISTS idx_listing_invites_firm ON listing_invites(firm_key);

  CREATE TABLE IF NOT EXISTS lead_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    status TEXT DEFAULT 'new',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    token TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'invited',   -- invited | pending | published | rejected
    rating INTEGER,
    body TEXT DEFAULT '',
    reviewer_name TEXT DEFAULT '',
    invited_at TEXT DEFAULT (datetime('now')),
    submitted_at TEXT,
    moderated_at TEXT,
    UNIQUE (lead_id, business_id)
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    excerpt TEXT DEFAULT '',
    body TEXT DEFAULT '',
    category TEXT DEFAULT 'Guides',
    tags TEXT DEFAULT '',
    focus_keyword TEXT DEFAULT '',
    meta_title TEXT DEFAULT '',
    meta_description TEXT DEFAULT '',
    cover_image TEXT DEFAULT '',
    cover_alt TEXT DEFAULT '',
    author_name TEXT DEFAULT 'Layered Editorial',
    status TEXT DEFAULT 'draft',
    published_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, published_at);

  CREATE INDEX IF NOT EXISTS idx_lead_matches_business ON lead_matches(business_id);
  CREATE INDEX IF NOT EXISTS idx_lead_matches_lead ON lead_matches(lead_id);
`);

// Lightweight migrations for databases created before a column existed.
const businessCols = db.prepare('PRAGMA table_info(businesses)').all().map((c) => c.name);
const projectCols = db.prepare('PRAGMA table_info(projects)').all().map((c) => c.name);
for (const [col, ddl] of [['photo_credit', "TEXT DEFAULT ''"], ['rights_confirmed_at', 'TEXT']]) {
  if (!projectCols.includes(col)) db.exec(`ALTER TABLE projects ADD COLUMN ${col} ${ddl}`);
}
const postCols = db.prepare('PRAGMA table_info(posts)').all().map((c) => c.name);
for (const [col, ddl] of [['author_business_id', 'INTEGER DEFAULT 0'], ['review_note', "TEXT DEFAULT ''"]]) {
  if (!postCols.includes(col)) db.exec(`ALTER TABLE posts ADD COLUMN ${col} ${ddl}`);
}
// Business category (interior design, a renovation trade or a landed specialist) and the category a lead was for.
if (!businessCols.includes('category')) db.exec("ALTER TABLE businesses ADD COLUMN category TEXT NOT NULL DEFAULT 'interior-design'");
const leadCols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
if (!leadCols.includes('category')) db.exec("ALTER TABLE leads ADD COLUMN category TEXT NOT NULL DEFAULT 'interior-design'");
db.exec('CREATE INDEX IF NOT EXISTS idx_businesses_category ON businesses(category)');
if (!businessCols.includes('hdb_licence_no')) db.exec("ALTER TABLE businesses ADD COLUMN hdb_licence_no TEXT DEFAULT ''");
if (!businessCols.includes('casetrust')) db.exec("ALTER TABLE businesses ADD COLUMN casetrust TEXT DEFAULT ''");
// Admin verification: stores *what* was checked and when, so editing the value later voids the mark.
for (const col of ['hdb_verified_value', 'hdb_verified_at', 'casetrust_verified_value', 'casetrust_verified_at']) {
  if (!businessCols.includes(col)) db.exec(`ALTER TABLE businesses ADD COLUMN ${col} TEXT DEFAULT ''`);
}

// Lead access: free vs paid plan, a trial end date, and per-lead unlocks (see lib/leadAccess.js).
// Existing firms and the leads they already received are grandfathered: they get a fresh 3-month trial and keep what they have.
if (!businessCols.includes('plan')) {
  db.exec("ALTER TABLE businesses ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'");
  db.exec("ALTER TABLE businesses ADD COLUMN trial_ends_at TEXT DEFAULT ''");
  db.exec("UPDATE businesses SET trial_ends_at = datetime('now', '+3 months')");
}
const matchCols = db.prepare('PRAGMA table_info(lead_matches)').all().map((c) => c.name);
if (!matchCols.includes('unlocked_at')) {
  db.exec("ALTER TABLE lead_matches ADD COLUMN unlocked_at TEXT DEFAULT ''");
  db.exec("UPDATE lead_matches SET unlocked_at = created_at");
}
if (!leadCols.includes('purged_at')) db.exec('ALTER TABLE leads ADD COLUMN purged_at TEXT');

// Firm approval: a firm that signs up waits (approved = 0) until an admin checks it. Firms already listed stay approved,
// except one junk sign-up that had gone live by itself. house_firm marks Carpenters, which gets design enquiries first
// (see lib/leadRouting.js). Both run once, so later admin decisions are kept.
if (!businessCols.includes('approved')) {
  db.exec('ALTER TABLE businesses ADD COLUMN approved INTEGER NOT NULL DEFAULT 1');
  db.exec("UPDATE businesses SET approved = 0 WHERE slug = 'pyeyripvsr'");
}
if (!businessCols.includes('house_firm')) {
  db.exec('ALTER TABLE businesses ADD COLUMN house_firm INTEGER NOT NULL DEFAULT 0');
  db.exec("UPDATE businesses SET house_firm = 1 WHERE slug = 'carpenters'");
}
// The homeowner's sharing choice and the 24-hour release. Old enquiries count as not ticked.
for (const [col, ddl] of [['share_ok', 'INTEGER NOT NULL DEFAULT 0'], ['whatsapp_ok', 'INTEGER NOT NULL DEFAULT 0'], ['share_ok_at', 'TEXT'], ['release_at', 'TEXT'], ['released_at', 'TEXT'], ['held', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!leadCols.includes(col)) db.exec(`ALTER TABLE leads ADD COLUMN ${col} ${ddl}`);
}

// Junk filter: spam = 1 means held aside (see lib/spam.js); spam_route remembers where it would have gone.
for (const [col, ddl] of [['spam', 'INTEGER NOT NULL DEFAULT 0'], ['spam_why', "TEXT DEFAULT ''"], ['spam_route', "TEXT DEFAULT ''"]]) {
  if (!db.prepare('PRAGMA table_info(leads)').all().some((x) => x.name === col)) db.exec(`ALTER TABLE leads ADD COLUMN ${col} ${ddl}`);
}

if (!businessCols.includes('google_reviews_url')) db.exec("ALTER TABLE businesses ADD COLUMN google_reviews_url TEXT DEFAULT ''");
if (!businessCols.includes('website_url')) db.exec("ALTER TABLE businesses ADD COLUMN website_url TEXT DEFAULT ''");

export const PROPERTY_TYPES = ['HDB', 'Condo', 'Landed', 'Commercial'];
export const STYLES = ['Minimalist', 'Scandinavian', 'Industrial', 'Modern', 'Contemporary', 'Classic'];
export const BUDGET_RANGES = ['Below $20k', '$20k - $50k', '$50k - $100k', 'Above $100k'];

export function slugify(str) {
  const base = str.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  let slug = base || 'business';
  let n = 1;
  while (db.prepare('SELECT id FROM businesses WHERE slug = ?').get(slug)) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
}

import { ensureTable as ensurePasswordResets } from './lib/passwordReset.js';
ensurePasswordResets(db);
