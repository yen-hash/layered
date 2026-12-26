// scripts/seed.js — populates a few sample designer businesses & projects so the
// directory and homepage aren't empty on first run. Safe to re-run (skips if data exists).
import { db, slugify } from '../db.js';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/auth.js';

// Demo firms. In production they must not share a password that is written in the repository:
// use SEED_PASSWORD if set, otherwise a random one nobody knows. Set SEED_DEMO=0 to skip demo firms entirely.
const PRODUCTION = process.env.NODE_ENV === 'production';
const DEMO_PASSWORD = PRODUCTION ? (process.env.SEED_PASSWORD || crypto.randomBytes(24).toString('hex')) : 'password123';

// Contact details and the login hash of the real Carpenters listing are NOT kept in this repository (it is public).
// Set them as environment variables (secret store): CARPENTERS_EMAIL, CARPENTERS_PHONE and, optionally,
// CARPENTERS_PASSWORD_HASH. In production the real listing is only created when CARPENTERS_EMAIL is set;
// outside production a placeholder address is used so local runs and tests work.
const CARPENTERS_EMAIL = process.env.CARPENTERS_EMAIL || (PRODUCTION ? '' : 'carpenters@example.test');
const CARPENTERS_PHONE = process.env.CARPENTERS_PHONE || '';
const CARPENTERS_PASSWORD_HASH = process.env.CARPENTERS_PASSWORD_HASH || '';

// The original Carpenters logo export was blank; point existing databases at the replacement.
db.prepare("UPDATE businesses SET logo_url = '/uploads/carpenters/logo.png' WHERE logo_url = '/uploads/carpenters/logo.webp'").run();
db.prepare("UPDATE businesses SET website_url = 'https://carpenters.com.sg/' WHERE slug = 'carpenters' AND (website_url IS NULL OR website_url = '')").run();

const existing = db.prepare('SELECT COUNT(*) c FROM businesses').get().c;

const sample = [
  {
    real: true, company_name: 'Carpenters 匠', email: CARPENTERS_EMAIL, contact_name: 'Carpenters Team',
    phone: CARPENTERS_PHONE, property_types: 'HDB,Condo,Landed,Commercial', styles: 'Minimalist,Industrial,Contemporary',
    service_areas: 'Islandwide (East & West showrooms)', featured: 1,
    bio: 'Carpenters blends generations of carpentry knowledge with a contemporary design practice — we have renovated over 3,500 homes since the 1950s, working out of our own in-house carpentry facility. We take on HDB, condo, landed and commercial projects, with a focus on bespoke joinery, Japandi and minimalist-industrial interiors, and considered detailing from concept through completion.',
    passwordHash: CARPENTERS_PASSWORD_HASH,
    logoUrl: '/uploads/carpenters/logo.png',
    websiteUrl: 'https://carpenters.com.sg/',
    projects: [
      { title: 'Tampines North Drive HDB', property_type: 'HDB', style: 'Contemporary', description: 'Full renovation with custom joinery and a warm, minimal palette.', cover_image: '/uploads/carpenters/project1.webp' },
      { title: 'Plantation Crescent Condo', property_type: 'Condo', style: 'Minimalist', description: 'Open-plan living with bespoke storage and a soft, neutral finish.', cover_image: '/uploads/carpenters/project2.webp' },
      { title: 'Tampines Street 64 HDB', property_type: 'HDB', style: 'Minimalist', description: 'Considered detailing throughout, from entryway to bedroom.', cover_image: '/uploads/carpenters/project3.webp' },
      { title: 'Parc Clematis Condo', property_type: 'Condo', style: 'Contemporary', description: 'Bright, functional layout with custom cabinetry.', cover_image: '/uploads/carpenters/project4.jpg' },
      { title: 'Burghley Drive Landed', property_type: 'Landed', style: 'Industrial', description: 'A landed-home renovation blending industrial accents with warm wood tones.', cover_image: '/uploads/carpenters/project5.jpg' },
    ],
  },
  {
    company_name: 'Northgate Design Studio', email: 'hello@northgate.example', contact_name: 'Wei Ming',
    phone: '+65 8123 4567', property_types: 'HDB,Condo', styles: 'Minimalist,Scandinavian',
    service_areas: 'Islandwide', featured: 1,
    bio: 'We specialize in clean, functional renovations for HDB and condo homeowners who want a calm, clutter-free space.',
    logoUrl: '/images/northgate1.jpg',
    projects: [
      { title: '4-Room HDB, Punggol', property_type: 'HDB', style: 'Minimalist', description: 'Full renovation with open-concept kitchen.', cover_image: '/images/northgate1.jpg' },
      { title: 'Condo Reno, Bishan', property_type: 'Condo', style: 'Scandinavian', description: 'Light wood tones and built-in storage throughout.', cover_image: '/images/northgate2.jpg' },
    ],
  },
  {
    company_name: 'Ironline Interiors', email: 'studio@ironline.example', contact_name: 'Sarah Tan',
    phone: '+65 8234 5678', property_types: 'Condo,Landed,Commercial', styles: 'Industrial,Modern',
    service_areas: 'Islandwide', featured: 1,
    bio: 'Bold, material-driven interiors for condos, landed homes and commercial fit-outs.',
    logoUrl: '/images/ironline1.jpg',
    projects: [
      { title: 'Landed Home, Bukit Timah', property_type: 'Landed', style: 'Industrial', description: 'Exposed brick and black steel accents.', cover_image: '/images/ironline1.jpg' },
      { title: 'Cafe Fit-out, Tiong Bahru', property_type: 'Commercial', style: 'Industrial', description: 'Warm industrial cafe interior.', cover_image: '/images/ironline2.jpg' },
    ],
  },
  {
    company_name: 'Warmhaus Living', email: 'contact@warmhaus.example', contact_name: 'Daniel Goh',
    phone: '+65 8345 6789', property_types: 'HDB,Condo,Landed', styles: 'Contemporary,Classic',
    service_areas: 'Islandwide',
    bio: 'Timeless, comfortable interiors that age well — a mix of contemporary and classic details.',
    logoUrl: '/images/warmhaus1.jpg',
    projects: [
      { title: '5-Room HDB, Tampines', property_type: 'HDB', style: 'Contemporary', description: 'Family-friendly layout with a reading nook.', cover_image: '/images/warmhaus1.jpg' },
    ],
  },
  {
    company_name: 'Studio Aster', email: 'team@studioaster.example', contact_name: 'Mei Lin',
    phone: '+65 8456 7890', property_types: 'Condo', styles: 'Modern,Minimalist',
    service_areas: 'East & Central',
    bio: 'Modern condo interiors with a focus on natural light and smart storage.',
    logoUrl: '/images/studioaster1.jpg',
    projects: [
      { title: 'Condo, Marine Parade', property_type: 'Condo', style: 'Modern', description: 'Floor-to-ceiling windows, minimal palette.', cover_image: '/images/studioaster1.jpg' },
    ],
  },
];

const insertBusiness = db.prepare(`INSERT INTO businesses (slug, company_name, email, password_hash, phone, contact_name, property_types, styles, service_areas, bio, logo_url, featured, notify_phone, house_firm, website_url)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const insertProject = db.prepare(`INSERT INTO projects (business_id, title, property_type, style, description, cover_image) VALUES (?, ?, ?, ?, ?, ?)`);

function seedFirm(s) {
  const slug = slugify(s.company_name);
  const passwordHash = s.passwordHash || hashPassword(DEMO_PASSWORD);
  const info = insertBusiness.run(
    slug, s.company_name, s.email, passwordHash, s.phone, s.contact_name,
    s.property_types, s.styles, s.service_areas, s.bio, s.logoUrl || '', s.featured ? 1 : 0, s.phone, s.real ? 1 : 0, s.websiteUrl || ''
  );
  for (const p of s.projects) {
    insertProject.run(info.lastInsertRowid, p.title, p.property_type, p.style, p.description, p.cover_image || null);
  }
  console.log(`Seeded ${s.company_name} (login: ${s.email}${s.passwordHash || PRODUCTION ? '' : ' / password123'})`);
}

// Real firms (marked `real`) are always present, whatever SEED_DEMO says, and are added if they are missing
// even when other businesses already exist. Their data lives in this file, so a database that is reset on
// deploy gets them back.
for (const s of sample.filter((f) => f.real)) {
  if (!s.email) { console.log(`Skipping ${s.company_name}: CARPENTERS_EMAIL is not set.`); continue; }
  if (!db.prepare('SELECT 1 FROM businesses WHERE email = ?').get(s.email)) seedFirm(s);
}

if (process.env.SEED_DEMO === '0') {
  console.log('Skipping sample firms (SEED_DEMO=0).');
} else if (existing > 0) {
  console.log(`Skipping sample firms: ${existing} business(es) already in the database.`);
} else {
  for (const s of sample.filter((f) => !f.real)) seedFirm(s);
}

console.log('Done.');
