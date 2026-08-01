-- Dev seed data: the full demo catalog so the customer app has something to browse.
-- Idempotent + non-destructive (upserts): safe to re-run even when bookings already reference
-- services/variants. Slugs match the app's client-side photo registry
-- (frontend/apps/customer/src/features/catalog/catalog.images.ts) — a slug added here needs a
-- matching entry there, or it falls back to the shared default photo.
BEGIN;

-- Three categories, not one: ROADMAP.md's two customer segments (owners of appliances we
-- manufacture; the open market) need the browse screen to say so, not bury everything under one
-- "Home Services" heading with no rhythm. "Appliance Repair" and "Home Maintenance" restore the
-- split PLAN-P0.md originally specified (category("Appliance Repair", ...) /
-- category("Home Maintenance", ...)). "Installation" is new: it is segment 1's other differentiator
-- (ROADMAP.md:14 — "warranty service, installation, AMC") that the old single-category seed never
-- expressed, and it earns its own heading with three services (tv-install, ac-installation,
-- appliance-installation) — enough that the catalog mapper's "drop empty categories" rule
-- (features/catalog/CLAUDE.md) never fires on it.
--
-- NOT a fourth "AMC" category: an annual maintenance CONTRACT is a subscription with multiple
-- future visits, and `bookings` (backend/db/migrations/00006_orders_and_bookings.sql) models one
-- scheduled job, not a plan with a lifecycle of its own. Forcing AMC into a single bookable line
-- item would be a schema-shaped shortcut for a demo, not a real product decision, and — the more
-- immediate reason — no free, non-misleading photo for it turned up either (see
-- catalog.images.ts). Left for a real product pass once Ledger/Subscriptions has a seam for it.
INSERT INTO categories (name, slug, sort_order)
VALUES
  ('Appliance Repair', 'appliance-repair', 1),
  ('Home Maintenance',  'home-maintenance', 2),
  ('Installation',      'installation',     3)
ON CONFLICT (slug) DO UPDATE
  SET name = EXCLUDED.name,
      sort_order = EXCLUDED.sort_order,
      is_active = TRUE;

-- The old single-bucket category is retired, not deleted: bookings may still reference services
-- that (until the UPDATE below re-parents them) point at it, and categories carries no ON DELETE
-- CASCADE from services on purpose. Deactivating removes it from ListActiveCategories without
-- touching a single foreign key.
UPDATE categories SET is_active = FALSE WHERE slug = 'home-services';

-- 16 active services across the three categories above, plus one retired below.
-- assignment_mode follows ROADMAP.md §4.5: repair jobs are AUTO (the offer engine dispatches a
-- technician); installation is MANUAL (an admin assigns deliberately — stock, a vehicle, a
-- staircase). estimated_minutes in minutes.
INSERT INTO services (category_id, name, slug, description, assignment_mode, estimated_minutes)
SELECT c.id, v.name, v.slug, v.description, v.mode, v.mins
FROM categories c
JOIN (
  VALUES
    -- Appliance Repair — repairs for appliances we manufacture and the open market alike.
    ('appliance-repair', 'AC Repair & Service',          'ac-repair',       'Cooling issues, gas refill, and deep clean.',      'AUTO', 60),
    ('appliance-repair', 'Refrigerator Repair',          'refrigerator',    'Cooling, gas refill, and compressor.',             'AUTO', 60),
    ('appliance-repair', 'Washing Machine Repair',       'washing-machine', 'Drainage, spin, and drum issues.',                 'AUTO', 60),
    ('appliance-repair', 'Microwave Repair',             'microwave',       'Heating, turntable, and door fixes.',              'AUTO', 45),
    ('appliance-repair', 'Geyser & Water Heater Repair', 'geyser',          'Heating element, thermostat, and leaks.',          'AUTO', 60),
    ('appliance-repair', 'Water Purifier (RO) Service',  'water-purifier',  'Filter, membrane, and RO service.',                'AUTO', 45),
    ('appliance-repair', 'Kitchen Chimney Service',      'chimney',         'Deep clean, filter, and suction fixes.',           'AUTO', 60),
    ('appliance-repair', 'Inverter & Battery Service',   'inverter',        'Backup, wiring, and battery checks.',              'AUTO', 60),
    -- Home Maintenance — general home upkeep, not tied to an appliance line we manufacture.
    ('home-maintenance', 'Electrical Repair',            'electrical',      'Wiring, switches, fans, and fixtures.',            'AUTO', 45),
    ('home-maintenance', 'Plumbing Repair',               'plumbing',        'Leaks, blockages, taps, and fittings.',            'AUTO', 45),
    ('home-maintenance', 'Ceiling Fan Install & Repair', 'ceiling-fan',     'Install, repair, and regulator fixes.',            'AUTO', 30),
    ('home-maintenance', 'Gas Stove Repair',             'gas-stove',       'Burner, ignition, and leak checks.',               'AUTO', 45),
    ('home-maintenance', 'Handyman',                     'handyman',        'Mounting, fixes, and odd jobs.',                   'AUTO', 60),
    -- Installation — scheduled, logistics-heavy work; a human assigns it deliberately.
    ('installation', 'TV Wall Installation',      'tv-install',            'Wall-mount, setup, and calibration.',                    'MANUAL', 45),
    ('installation', 'AC Installation',           'ac-installation',       'New AC installation and setup, window or split.',        'MANUAL', 90),
    ('installation', 'Appliance Installation',    'appliance-installation','Delivery-day setup for a new appliance we manufacture.', 'MANUAL', 60)
) AS v(cat_slug, name, slug, description, mode, mins) ON c.slug = v.cat_slug
ON CONFLICT (slug) DO UPDATE
  SET category_id = EXCLUDED.category_id,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      assignment_mode = EXCLUDED.assignment_mode,
      estimated_minutes = EXCLUDED.estimated_minutes,
      is_active = TRUE;

-- Retired from the demo catalogue: deactivated, never deleted (bookings may hold an FK to it).
-- `listServices`/`listCategories` both filter `WHERE is_active` (backend/db/queries/catalog.sql), so
-- this is enough to remove it from the app without touching booking/ledger history. Dropped rather
-- than kept because no free (non-Unsplash+) hands-on photo of an evaporative cooler being serviced
-- was ever found for it (frontend/apps/customer/src/features/catalog/catalog.images.ts) — after two
-- passes of searching, a thin, unphotographed service is worse than one fewer service.
UPDATE services SET is_active = FALSE WHERE slug = 'air-cooler';

-- One or two variants per service, priced in paise. A second variant appears only where it
-- genuinely changes the job — window vs. split AC installs/repairs cost and take different labour
-- — not invented for symmetry with services that have only one honest price point.
INSERT INTO service_variants (service_id, name, base_price_paise)
SELECT s.id, x.vname, x.price
FROM services s
JOIN (
  VALUES
    ('ac-repair',       'Window AC Service',                    59900),
    ('ac-repair',       'Split AC Service',                      79900),
    ('refrigerator',    'Standard Service',                      59900),
    ('washing-machine', 'Standard Service',                      59900),
    ('microwave',       'Standard Service',                      39900),
    ('geyser',          'Standard Service',                      49900),
    ('water-purifier',  'Standard Service',                      39900),
    ('chimney',         'Deep Clean',                            69900),
    ('inverter',        'Standard Service',                      49900),
    ('electrical',      'Standard Visit',                        49900),
    ('plumbing',        'Standard Visit',                        49900),
    ('ceiling-fan',     'Install / Repair',                      29900),
    ('gas-stove',       'Standard Service',                      39900),
    ('handyman',        'Hourly Visit',                          39900),
    ('tv-install',      'Wall Mount',                            49900),
    ('ac-installation', 'Window AC Installation',                89900),
    ('ac-installation', 'Split AC Installation',                179900),
    ('appliance-installation', 'Standard Installation',          69900)
) AS x(slug, vname, price) ON s.slug = x.slug
ON CONFLICT (service_id, name) DO UPDATE
  SET base_price_paise = EXCLUDED.base_price_paise;

-- ---------------------------------------------------------------------------
-- ADMIN CONSOLE PHASE-2 FIXTURES (additive, idempotent — fixed UUIDs, ON CONFLICT guards).
-- One escalated booking with its live CRITICAL alert, and two technicians with fresh map
-- positions, so a dev database shows the alert feed, the dashboard band and the live map
-- with real rows. Safe to re-run: nothing inserts twice, and an alert a dev already
-- acknowledged stays acknowledged.

INSERT INTO users (id, phone, name, role) VALUES
  ('a1000000-0000-4000-8000-000000000001', '+911100000001', 'Deepa Demo',      'CUSTOMER'),
  ('a1000000-0000-4000-8000-000000000002', '+911100000002', 'Ravi Fieldtech',  'TECHNICIAN'),
  ('a1000000-0000-4000-8000-000000000003', '+911100000003', 'Sana Fieldtech',  'TECHNICIAN')
ON CONFLICT DO NOTHING;

-- Technician rows with a position refreshed to now() on every seed run, so the live map's
-- freshness window always admits them.
INSERT INTO technicians (user_id, city, is_online, last_lat, last_lng, last_location_at) VALUES
  ('a1000000-0000-4000-8000-000000000002', 'Bengaluru', true, 12.9716, 77.5946, now()),
  ('a1000000-0000-4000-8000-000000000003', 'Bengaluru', true, 12.9352, 77.6245, now())
ON CONFLICT (user_id) DO UPDATE
  SET last_lat = EXCLUDED.last_lat,
      last_lng = EXCLUDED.last_lng,
      last_location_at = now(),
      is_online = true;

INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
VALUES ('a2000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
        '14 Demo Lane', 'Bengaluru', '560001', ST_MakePoint(77.6033, 12.9762)::geography)
ON CONFLICT DO NOTHING;

INSERT INTO orders (id, customer_id, status, total_paise)
VALUES ('a3000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'PENDING', 59900)
ON CONFLICT DO NOTHING;

INSERT INTO bookings (id, order_id, customer_id, address_id, state, quoted_total_paise)
VALUES ('a4000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001',
        'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001',
        'ESCALATED', 59900)
ON CONFLICT DO NOTHING;

INSERT INTO booking_items (id, booking_id, service_id, variant_id, quantity, line_total_paise)
SELECT 'a5000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001',
       sv.service_id, sv.id, 1, 59900
FROM service_variants sv
JOIN services s ON s.id = sv.service_id
WHERE s.slug = 'ac-repair' AND sv.name = 'Window AC Service'
ON CONFLICT DO NOTHING;

-- The escalation trail the alert detail's history and trigger read (append-only table;
-- fixed ids keep the re-run a no-op).
INSERT INTO booking_events (id, booking_id, from_state, action, to_state) VALUES
  ('a6000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'DRAFT',     'CONFIRM',  'CONFIRMED'),
  ('a6000000-0000-4000-8000-000000000002', 'a4000000-0000-4000-8000-000000000001', 'CONFIRMED', 'SEARCH',   'SEARCHING'),
  ('a6000000-0000-4000-8000-000000000003', 'a4000000-0000-4000-8000-000000000001', 'SEARCHING', 'ESCALATE', 'ESCALATED')
ON CONFLICT DO NOTHING;

-- The live critical alert the engine would have produced for that escalation.
INSERT INTO alerts (id, kind, severity, subject_kind, subject_id, source_event_id, requires_acknowledgement)
VALUES ('a7000000-0000-4000-8000-000000000001', 'BOOKING_ESCALATED', 'CRITICAL',
        'BOOKING', 'a4000000-0000-4000-8000-000000000001',
        'a6000000-0000-4000-8000-000000000003', true)
ON CONFLICT DO NOTHING;

COMMIT;

-- =============================================================================
-- ADMIN RESCUE CONSOLE DEV DATA (phase 2 — booking actions). ADDITIVE + IDEMPOTENT:
-- fixed UUIDs, every insert guarded, safe to re-run. One ESCALATED booking (with its
-- CONFIRM → SEARCH → ESCALATE event trail) and one online, located technician, so the
-- console's assign / redispatch / cancel screens have a live subject to rescue.
BEGIN;

INSERT INTO users (id, phone, name, role)
VALUES
  ('aa000000-0000-4000-8000-000000000001', '+919000000101', 'Rescue Admin',    'ADMIN'),
  ('cc000000-0000-4000-8000-000000000001', '+919000000102', 'Meera Customer',  'CUSTOMER'),
  ('7e000000-0000-4000-8000-000000000001', '+919000000103', 'Arjun Technician','TECHNICIAN')
ON CONFLICT (id) DO NOTHING;

INSERT INTO technicians (user_id, city, is_online, last_lat, last_lng, last_location_at)
VALUES ('7e000000-0000-4000-8000-000000000001', 'Bengaluru', true, 12.9750, 77.5950, now())
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
VALUES ('ad000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000001',
        '14 Residency Rd', 'Bengaluru', '560025', ST_MakePoint(77.5993, 12.9718)::geography)
ON CONFLICT (id) DO NOTHING;

INSERT INTO orders (id, customer_id, total_paise)
VALUES ('0d000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000001', 59900)
ON CONFLICT (id) DO NOTHING;

-- The escalated booking the console rescues. State written directly ONLY in this dev
-- seed; the application always moves state through the machine.
INSERT INTO bookings (id, order_id, customer_id, address_id, state, quoted_total_paise, duration_minutes, version)
SELECT 'b0000000-0000-4000-8000-000000000001', '0d000000-0000-4000-8000-000000000001',
       'cc000000-0000-4000-8000-000000000001', 'ad000000-0000-4000-8000-000000000001',
       'ESCALATED', 59900, 60, 3
WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE id = 'b0000000-0000-4000-8000-000000000001');

INSERT INTO booking_items (id, booking_id, service_id, variant_id, quantity, line_total_paise)
SELECT 'b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
       v.service_id, v.id, 1, 59900
FROM service_variants v
JOIN services s ON s.id = v.service_id
WHERE s.slug = 'ac-repair' AND v.name = 'Window AC Service'
  AND NOT EXISTS (SELECT 1 FROM booking_items WHERE booking_id = 'b0000000-0000-4000-8000-000000000001');

-- The event trail behind the escalation, so the timeline, undo windows and attention
-- queue read real history.
INSERT INTO booking_events (id, booking_id, from_state, action, to_state, actor_user_id, created_at)
SELECT * FROM (VALUES
  ('be000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'DRAFT', 'CONFIRM', 'CONFIRMED', 'cc000000-0000-4000-8000-000000000001'::uuid, now() - interval '45 minutes'),
  ('be000000-0000-4000-8000-000000000002'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'CONFIRMED', 'SEARCH', 'SEARCHING', NULL::uuid, now() - interval '44 minutes'),
  ('be000000-0000-4000-8000-000000000003'::uuid, 'b0000000-0000-4000-8000-000000000001'::uuid,
   'SEARCHING', 'ESCALATE', 'ESCALATED', NULL::uuid, now() - interval '30 minutes')
) AS seed(id, booking_id, from_state, action, to_state, actor_user_id, created_at)
WHERE NOT EXISTS (SELECT 1 FROM booking_events WHERE booking_id = 'b0000000-0000-4000-8000-000000000001');

COMMIT;

-- ===========================================================================
-- PROVIDER ADMIN SEED (admin console dev data) — added with migration 00018.
-- A small Hyderabad roster with availability + locations, and three provider
-- applications in the console's designed states (approvable / blocked /
-- awaiting documents). Idempotent: fixed UUIDs + ON CONFLICT DO NOTHING.
-- ===========================================================================
BEGIN;

INSERT INTO users (id, phone, name, role) VALUES
  ('c1000000-0000-4000-8000-000000000001', '+919000100001', 'Ravi Chandra',  'TECHNICIAN'),
  ('c1000000-0000-4000-8000-000000000002', '+919000100002', 'Sunil Goud',    'TECHNICIAN'),
  ('c1000000-0000-4000-8000-000000000003', '+919000100003', 'Imran Shaik',   'TECHNICIAN'),
  ('c1000000-0000-4000-8000-000000000004', '+919000100004', 'Lakshmi Devi',  'TECHNICIAN'),
  ('c1000000-0000-4000-8000-000000000005', '+919000100005', 'Venkat Rao',    'TECHNICIAN')
ON CONFLICT DO NOTHING;

-- Zones are technicians.city. Round-the-clock shifts so the dev roster is dispatchable
-- whenever you happen to be looking at it. Two online with fresh locations, one online
-- but stale (the roster shows it offline), two offline.
INSERT INTO technicians (user_id, city, is_online, shift_start_minute, shift_end_minute,
                         max_concurrent_jobs, last_lat, last_lng, last_location_at) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'Kompally',     true,  0, 1440, 2, 17.5453, 78.4855, now()),
  ('c1000000-0000-4000-8000-000000000002', 'Madhapur',     true,  0, 1440, 2, 17.4483, 78.3915, now()),
  ('c1000000-0000-4000-8000-000000000003', 'Gachibowli',   true,  0, 1440, 2, 17.4401, 78.3489, now() - interval '45 minutes'),
  ('c1000000-0000-4000-8000-000000000004', 'Kukatpally',   false, 0, 1440, 2, NULL, NULL, NULL),
  ('c1000000-0000-4000-8000-000000000005', 'Secunderabad', false, 0, 1440, 2, NULL, NULL, NULL)
ON CONFLICT (user_id) DO NOTHING;

-- The stale row must READ stale: age its update timestamp past the freshness window.
UPDATE technicians SET updated_at = now() - interval '45 minutes'
WHERE user_id = 'c1000000-0000-4000-8000-000000000003'
  AND last_location_at < now() - interval '30 minutes';

INSERT INTO skills (id, code, name) VALUES
  ('c2000000-0000-4000-8000-000000000001', 'AC_REPAIR',  'AC Repair'),
  ('c2000000-0000-4000-8000-000000000002', 'ELECTRICAL', 'Electrical'),
  ('c2000000-0000-4000-8000-000000000003', 'PLUMBING',   'Plumbing')
ON CONFLICT DO NOTHING;

INSERT INTO technician_skills (technician_id, skill_id) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001'),
  ('c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002'),
  ('c1000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000002'),
  ('c1000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000003'),
  ('c1000000-0000-4000-8000-000000000004', 'c2000000-0000-4000-8000-000000000001'),
  ('c1000000-0000-4000-8000-000000000005', 'c2000000-0000-4000-8000-000000000003')
ON CONFLICT DO NOTHING;

-- Applications: one approvable, one blocked on police verification, one awaiting documents.
INSERT INTO provider_applications
  (id, applicant_name, phone, email, address, zone, status, documents_required,
   background_cleared_at, applied_at, documents_requested_at, documents_request_note) VALUES
  ('c3000000-0000-4000-8000-000000000001', 'Anand Joshi', '+919000200001', 'anand@example.in',
   '12 Kompally Main Rd', 'Kompally', 'pending', 3, now() - interval '1 day', now() - interval '30 hours', NULL, ''),
  ('c3000000-0000-4000-8000-000000000002', 'Bhavna Rao', '+919000200002', 'bhavna@example.in',
   '4 Ayyappa Society', 'Madhapur', 'pending', 3, NULL, now() - interval '3 days', NULL, ''),
  ('c3000000-0000-4000-8000-000000000003', 'Chetan Naik', '+919000200003', 'chetan@example.in',
   '77 KPHB Phase 2', 'Kukatpally', 'awaiting_docs', 4, NULL, now() - interval '6 days',
   now() - interval '2 days', 'Please re-upload a readable bank passbook photo.')
ON CONFLICT DO NOTHING;

INSERT INTO provider_application_categories (application_id, name, years_claimed) VALUES
  ('c3000000-0000-4000-8000-000000000001', 'AC Repair', 5),
  ('c3000000-0000-4000-8000-000000000001', 'Electrical', 2),
  ('c3000000-0000-4000-8000-000000000002', 'Plumbing', 3),
  ('c3000000-0000-4000-8000-000000000003', 'Electrical', 6)
ON CONFLICT DO NOTHING;

INSERT INTO provider_application_documents
  (application_id, document_type, validation, uploaded_at, expires_at, detail, ocr_read, ocr_expected) VALUES
  -- Anand: everything filed and valid — the Approve button is live.
  ('c3000000-0000-4000-8000-000000000001', 'AADHAAR',             'validated', now() - interval '30 hours', now() + interval '3 years', '', '', ''),
  ('c3000000-0000-4000-8000-000000000001', 'PAN',                 'validated', now() - interval '30 hours', NULL, '', 'ABCDE1234F', 'ABCDE1234F'),
  ('c3000000-0000-4000-8000-000000000001', 'POLICE_VERIFICATION', 'validated', now() - interval '28 hours', now() + interval '1 year', '', '', ''),
  -- Bhavna: police verification never filed — approval is blocked, server-side.
  ('c3000000-0000-4000-8000-000000000002', 'AADHAAR',             'validated', now() - interval '3 days', now() + interval '2 years', '', '', ''),
  ('c3000000-0000-4000-8000-000000000002', 'PAN',                 'failed',    now() - interval '3 days', NULL, '', 'BXYZQ0000Z', 'BXYZK0001Z'),
  ('c3000000-0000-4000-8000-000000000002', 'POLICE_VERIFICATION', 'missing',   NULL, NULL, '', '', ''),
  -- Chetan: passbook was requested and is still missing.
  ('c3000000-0000-4000-8000-000000000003', 'AADHAAR',             'validated', now() - interval '6 days', now() + interval '4 years', '', '', ''),
  ('c3000000-0000-4000-8000-000000000003', 'ELECTRICAL_CERTIFICATE', 'validated', now() - interval '6 days', now() + interval '2 years', 'Cert IE-2231', '', ''),
  ('c3000000-0000-4000-8000-000000000003', 'POLICE_VERIFICATION', 'validated', now() - interval '5 days', now() + interval '1 year', '', '', ''),
  ('c3000000-0000-4000-8000-000000000003', 'BANK_PASSBOOK',       'missing',   NULL, NULL, '', '', '')
ON CONFLICT DO NOTHING;

COMMIT;

-- ── Admin console dev sign-in ────────────────────────────────────────────────
-- The Demo Admin the console's designed dev login uses: ops@setucare.in / password123
-- (bcrypt below), linked to the +919000000008 ADMIN user. Pair with
-- SETHU_DEMO_PHONE=+919000000008 and SETHU_DEMO_OTP=123456 in the environment so the
-- second factor accepts the static demo code in dev (identity.WithDemoAccount).
-- Idempotent, like everything above.
BEGIN;

INSERT INTO users (phone, name, role)
VALUES ('+919000000008', 'Demo Admin', 'ADMIN')
ON CONFLICT (phone) DO UPDATE
  SET name = 'Demo Admin',
      role = 'ADMIN';

INSERT INTO admin_accounts (user_id, email, password_hash, display_name)
SELECT id, 'ops@setucare.in', '$2a$10$pebuZ9l1HMt3R2veiCRx4OSsbST2J4WIHF84YjJsdxhwN7faGXgXu', 'Demo Admin'
  FROM users
 WHERE phone = '+919000000008'
ON CONFLICT (email) DO UPDATE
  SET password_hash = EXCLUDED.password_hash,
      display_name = EXCLUDED.display_name,
      is_disabled = false,
      failed_login_attempts = 0,
      locked_until = NULL;

-- ---------------------------------------------------------------------------
-- Service areas. Seeding ANY row switches the gate on: from here the roster is
-- authoritative and a booking outside it is refused at creation. An empty table
-- would instead serve everywhere (00025_service_areas.sql), so these rows are
-- what makes the dev environment behave like production.
--
-- Both seeded addresses above (560001, 560025) are covered, so the demo funnel
-- runs end to end. 560100 is here to have something in the roster that no seeded
-- address uses, and 999999 is deliberately absent so the unserviceable path can
-- be exercised by hand.
-- ---------------------------------------------------------------------------
INSERT INTO service_areas (pincode, city) VALUES
  ('560001', 'Bengaluru'),
  ('560025', 'Bengaluru'),
  ('560100', 'Bengaluru')
ON CONFLICT (pincode) DO NOTHING;
-- ---------------------------------------------------------------------------
-- What each service includes, in all three languages.
--
-- PER SERVICE, not per variant: variants are size and quantity, and the standard of work does not
-- change because someone booked a bigger unit. The bullets are deliberately service-specific — a
-- customer comparing two services has to be able to see a difference, and a list that reads the same
-- everywhere teaches them it is boilerplate and to stop reading it.
--
-- Written in en/hi/te together because these are the promise a customer decides on. Hitting four lines
-- of English at the moment of commitment tells a Telugu reader the guarantee is not really for them.
--
-- NOTE FOR REVIEW: the hi/te here are a first pass and want a native speaker's eye before launch, like
-- the `live` namespace. The mechanism does not depend on them — a missing locale falls back to English.
--
-- Safety lines are not decoration: the gas-stove and geyser entries name the leak and pressure checks
-- explicitly, because those are the two services where skipping one is dangerous rather than shoddy.
-- ---------------------------------------------------------------------------
UPDATE services s
   SET inclusions = v.bullets
  FROM (VALUES
    ('ac-repair', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Indoor and outdoor unit deep clean", "hi": "इनडोर और आउटडोर यूनिट की गहरी सफाई", "te": "ఇండోర్ మరియు అవుట్‌డోర్ యూనిట్ లోతైన శుభ్రత"}, {"en": "Gas pressure check and drainage flush", "hi": "गैस प्रेशर जाँच और ड्रेनेज फ्लश", "te": "గ్యాస్ ప్రెషర్ తనిఖీ మరియు డ్రైనేజీ ఫ్లష్"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('electrical', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Switches, sockets and fixture wiring checked", "hi": "स्विच, सॉकेट और फिटिंग की वायरिंग जाँच", "te": "స్విచ్‌లు, సాకెట్లు మరియు ఫిక్చర్ వైరింగ్ తనిఖీ"}, {"en": "Earthing and load safety check", "hi": "अर्थिंग और लोड सुरक्षा जाँच", "te": "ఎర్తింగ్ మరియు లోడ్ భద్రత తనిఖీ"}, {"en": "Work area cleaned before we leave", "hi": "जाने से पहले काम की जगह साफ", "te": "వెళ్ళే ముందు పని ప్రదేశం శుభ్రం"}]'::jsonb),
    ('plumbing', '[{"en": "Leak diagnosis across taps, joints and pipes", "hi": "नल, जोड़ और पाइप में रिसाव की जाँच", "te": "కుళాయిలు, జాయింట్లు మరియు పైపులలో లీక్ నిర్ధారణ"}, {"en": "Standard washers and sealants included", "hi": "सामान्य वॉशर और सीलेंट शामिल", "te": "సాధారణ వాషర్లు మరియు సీలెంట్లు కలిపి"}, {"en": "Work area cleaned before we leave", "hi": "जाने से पहले काम की जगह साफ", "te": "వెళ్ళే ముందు పని ప్రదేశం శుభ్రం"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('ceiling-fan', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Mounting, balancing and blade alignment", "hi": "माउंटिंग, बैलेंसिंग और ब्लेड संरेखण", "te": "మౌంటింగ్, బ్యాలెన్సింగ్ మరియు బ్లేడ్ అమరిక"}, {"en": "Regulator and capacitor check", "hi": "रेगुलेटर और कैपेसिटर की जाँच", "te": "రెగ్యులేటర్ మరియు కెపాసిటర్ తనిఖీ"}, {"en": "Work area cleaned before we leave", "hi": "जाने से पहले काम की जगह साफ", "te": "వెళ్ళే ముందు పని ప్రదేశం శుభ్రం"}]'::jsonb),
    ('chimney', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Filters, mesh and oil collector degreased", "hi": "फिल्टर, जाली और ऑयल कलेक्टर की सफाई", "te": "ఫిల్టర్లు, మెష్ మరియు ఆయిల్ కలెక్టర్ శుభ్రత"}, {"en": "Suction and duct airflow check", "hi": "सक्शन और डक्ट एयरफ्लो जाँच", "te": "సక్షన్ మరియు డక్ట్ గాలి ప్రవాహ తనిఖీ"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('gas-stove', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Gas leak check on hose and regulator", "hi": "होज़ और रेगुलेटर पर गैस लीक जाँच", "te": "హోస్ మరియు రెగ్యులేటర్‌పై గ్యాస్ లీక్ తనిఖీ"}, {"en": "Burners and ignition cleaned and tested", "hi": "बर्नर और इग्निशन की सफाई और जाँच", "te": "బర్నర్లు మరియు ఇగ్నిషన్ శుభ్రత మరియు పరీక్ష"}, {"en": "Work area cleaned before we leave", "hi": "जाने से पहले काम की जगह साफ", "te": "వెళ్ళే ముందు పని ప్రదేశం శుభ్రం"}]'::jsonb),
    ('geyser', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Heating element and thermostat tested", "hi": "हीटिंग एलिमेंट और थर्मोस्टेट की जाँच", "te": "హీటింగ్ ఎలిమెంట్ మరియు థర్మోస్టాట్ పరీక్ష"}, {"en": "Pressure valve and leak safety check", "hi": "प्रेशर वाल्व और रिसाव सुरक्षा जाँच", "te": "ప్రెషర్ వాల్వ్ మరియు లీక్ భద్రత తనిఖీ"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('handyman', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Mounting, fixing and minor carpentry", "hi": "माउंटिंग, मरम्मत और छोटी बढ़ईगीरी", "te": "మౌంటింగ్, మరమ్మతు మరియు చిన్న వడ్రంగి పని"}, {"en": "Standard fixings and fasteners included", "hi": "सामान्य फिटिंग और फास्टनर शामिल", "te": "సాధారణ ఫిక్సింగ్‌లు మరియు ఫాస్టెనర్లు కలిపి"}, {"en": "Work area cleaned before we leave", "hi": "जाने से पहले काम की जगह साफ", "te": "వెళ్ళే ముందు పని ప్రదేశం శుభ్రం"}]'::jsonb),
    ('inverter', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Battery water, terminals and charge tested", "hi": "बैटरी वॉटर, टर्मिनल और चार्ज की जाँच", "te": "బ్యాటరీ నీరు, టెర్మినల్స్ మరియు ఛార్జ్ పరీక్ష"}, {"en": "Backup load and wiring check", "hi": "बैकअप लोड और वायरिंग जाँच", "te": "బ్యాకప్ లోడ్ మరియు వైరింగ్ తనిఖీ"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('microwave', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Heating, turntable and door interlock tested", "hi": "हीटिंग, टर्नटेबल और डोर लॉक की जाँच", "te": "హీటింగ్, టర్న్‌టేబుల్ మరియు డోర్ లాక్ పరీక్ష"}, {"en": "Cavity cleaned and vents cleared", "hi": "कैविटी की सफाई और वेंट साफ", "te": "కేవిటీ శుభ్రత మరియు వెంట్లు క్లియర్"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('refrigerator', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Cooling, compressor and gas level checked", "hi": "कूलिंग, कंप्रेसर और गैस स्तर की जाँच", "te": "కూలింగ్, కంప్రెసర్ మరియు గ్యాస్ స్థాయి తనిఖీ"}, {"en": "Door seal and defrost drain cleared", "hi": "डोर सील और डीफ्रॉस्ट ड्रेन साफ", "te": "డోర్ సీల్ మరియు డీఫ్రాస్ట్ డ్రెయిన్ క్లియర్"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('tv-install', '[{"en": "Wall survey before drilling", "hi": "ड्रिलिंग से पहले दीवार की जाँच", "te": "డ్రిల్లింగ్‌కు ముందు గోడ పరిశీలన"}, {"en": "Bracket mounting and levelling", "hi": "ब्रैकेट माउंटिंग और लेवलिंग", "te": "బ్రాకెట్ మౌంటింగ్ మరియు లెవలింగ్"}, {"en": "Cable routing and picture setup", "hi": "केबल रूटिंग और पिक्चर सेटअप", "te": "కేబుల్ రూటింగ్ మరియు పిక్చర్ సెటప్"}, {"en": "Work area cleaned before we leave", "hi": "जाने से पहले काम की जगह साफ", "te": "వెళ్ళే ముందు పని ప్రదేశం శుభ్రం"}]'::jsonb),
    ('washing-machine', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Drain, inlet and spin cycle tested", "hi": "ड्रेन, इनलेट और स्पिन साइकिल की जाँच", "te": "డ్రెయిన్, ఇన్‌లెట్ మరియు స్పిన్ సైకిల్ పరీక్ష"}, {"en": "Drum and filter cleaned", "hi": "ड्रम और फिल्टर की सफाई", "te": "డ్రమ్ మరియు ఫిల్టర్ శుభ్రత"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('water-purifier', '[{"en": "Full diagnosis before any work begins", "hi": "काम शुरू करने से पहले पूरी जाँच", "te": "పని ప్రారంభించే ముందు పూర్తి తనిఖీ"}, {"en": "Filter and RO membrane condition checked", "hi": "फिल्टर और आरओ मेम्ब्रेन की स्थिति जाँच", "te": "ఫిల్టర్ మరియు RO మెంబ్రేన్ స్థితి తనిఖీ"}, {"en": "TDS reading taken before and after", "hi": "पहले और बाद में टीडीएस रीडिंग", "te": "ముందు మరియు తరువాత TDS రీడింగ్"}, {"en": "30-day service warranty", "hi": "30 दिन की सर्विस वारंटी", "te": "30 రోజుల సర్వీస్ వారంటీ"}]'::jsonb),
    ('ac-installation', '[{"en": "Site survey before installation", "hi": "इंस्टॉलेशन से पहले साइट सर्वे", "te": "ఇన్‌స్టాలేషన్‌కు ముందు సైట్ సర్వే"}, {"en": "Standard mounting kit and stabiliser wiring included", "hi": "मानक माउंटिंग किट और स्टेबलाइज़र वायरिंग शामिल", "te": "ప్రామాణిక మౌంటింగ్ కిట్ మరియు స్టెబిలైజర్ వైరింగ్ చేర్చబడింది"}, {"en": "Gas charge and cooling check after fitting", "hi": "फिटिंग के बाद गैस चार्ज और कूलिंग जाँच", "te": "ఫిట్టింగ్ తర్వాత గ్యాస్ ఛార్జ్ మరియు కూలింగ్ తనిఖీ"}, {"en": "30-day installation warranty", "hi": "30 दिन की इंस्टॉलेशन वारंटी", "te": "30 రోజుల ఇన్‌స్టాలేషన్ వారంటీ"}]'::jsonb),
    ('appliance-installation', '[{"en": "Unboxing, levelling and placement", "hi": "अनबॉक्सिंग, लेवलिंग और सही जगह रखना", "te": "అన్‌బాక్సింగ్, లెవలింగ్ మరియు సరైన స్థానంలో అమర్చడం"}, {"en": "Power and plumbing connection check", "hi": "पावर और प्लंबिंग कनेक्शन की जाँच", "te": "పవర్ మరియు ప్లంబింగ్ కనెక్షన్ తనిఖీ"}, {"en": "First-use demo of every mode and setting", "hi": "हर मोड और सेटिंग का पहला डेमो", "te": "ప్రతి మోడ్ మరియు సెట్టింగ్ యొక్క మొదటి డెమో"}, {"en": "30-day installation warranty", "hi": "30 दिन की इंस्टॉलेशन वारंटी", "te": "30 రోజుల ఇన్‌స్టాలేషన్ వారంటీ"}]'::jsonb)
  ) AS v(slug, bullets)
 WHERE s.slug = v.slug;

COMMIT;

-- ---------------------------------------------------------------------------
-- The quiet subscription's plan catalogue (docs/superpowers/specs/2026-08-01-quiet-
-- subscription-design.md). Ops picks from this small, curated set when closing a deal — the
-- design's own reasoning for the catalogue existing at all: "without it, ops invents thirty-
-- seven different ad-hoc discount rates with no shared vocabulary and nothing to report on."
--
-- Fixed UUIDs (never gen_random_uuid() here — see this file's own header) with ON CONFLICT (id)
-- DO UPDATE, so re-running this file is safe even after a rate is deliberately renegotiated —
-- existing grants are unaffected either way, since customer_subscriptions.discount_bps is a
-- SNAPSHOT taken at grant time and never re-read from this table afterwards.
--
-- Three tiers matching the design's own target customers (a hostel owner, a PG operator, "a
-- small landlord with fifteen units"), escalating discount with escalating commitment length —
-- the deeper the term, the deeper the rate, which is the shape a real negotiation actually takes:
--   - Hostel Partner  — 10% / 90 days.  The entry tier for a hostel owner who books constantly
--     but has not committed to a full year; short enough that ops re-confirms the relationship
--     every quarter rather than granting a rate that outlives the deal it was struck for.
--   - PG Partner      — 15% / 180 days. A PG operator running several units is worth a deeper cut
--     for a half-year commitment — enough volume to justify it, short enough to renegotiate twice
--     a year as occupancy and season change.
--   - Landlord Partner — 20% / 365 days. The "fifteen units" landlord the design names by
--     example: the highest volume, the longest and most stable relationship, and the rate closes
--     a full-year deal rather than something renewed every quarter.
BEGIN;

INSERT INTO subscription_plans (id, name, discount_bps, duration_days)
VALUES
  ('a4f1e0f0-2e4d-4c1a-9b6a-1f7c2b8d9001', 'Hostel Partner',   1000,  90),
  ('a4f1e0f0-2e4d-4c1a-9b6a-1f7c2b8d9002', 'PG Partner',       1500, 180),
  ('a4f1e0f0-2e4d-4c1a-9b6a-1f7c2b8d9003', 'Landlord Partner', 2000, 365)
ON CONFLICT (id) DO UPDATE
   SET name          = EXCLUDED.name,
       discount_bps  = EXCLUDED.discount_bps,
       duration_days = EXCLUDED.duration_days,
       is_active     = TRUE,
       updated_at    = now();

COMMIT;
