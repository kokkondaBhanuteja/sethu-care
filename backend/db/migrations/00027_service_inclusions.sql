-- What a service actually includes, per service and per language.
--
-- WHY PER SERVICE AND NOT PER VARIANT. Variants are quantity and size — a split AC versus a window one,
-- two units versus five. The inclusions describe the STANDARD OF WORK, which does not change because
-- someone bought more of it. This matches how the category presents it: tiers differ on price and show
-- identical inclusions.
--
-- WHY JSONB AND NOT A TRANSLATIONS TABLE. Three languages, read-heavy, and nothing ever queries INTO the
-- text — no search by inclusion, no join on it, no ordering by it. A translations table would be a join
-- and a second write path to maintain for content that is always read whole and always for one service.
-- The array position IS the display order, so there is no sort column either.
--
-- WHY LOCALISED AT ALL, when services.name and services.description are plain TEXT. Those are content the
-- product deliberately renders as-is. Inclusions are different: they are the promise the customer is
-- deciding on, and this product's pitch is that it works in Hindi and Telugu. A customer reading the app
-- in Telugu who hits four lines of English at the exact moment they commit to a price is being told the
-- guarantee is not really for them.
--
-- SHAPE: [{"en": "...", "hi": "...", "te": "..."}, ...] — one object per bullet, keys are locale codes.
-- Adding a fourth language is a data change, not a migration. A missing locale falls back to `en` in the
-- client, so a half-translated service degrades to English rather than to a blank bullet.

-- +goose Up
ALTER TABLE services
  ADD COLUMN inclusions JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Must be an ARRAY, not an object or a scalar: the client iterates it, and a bad shape would render as
-- nothing with no error anywhere.
ALTER TABLE services
  ADD CONSTRAINT services_inclusions_is_array
  CHECK (jsonb_typeof(inclusions) = 'array');

COMMENT ON COLUMN services.inclusions IS
  'Ordered bullets describing what the service includes. [{"en":..,"hi":..,"te":..}]; array position is display order; missing locales fall back to en.';

-- +goose Down
ALTER TABLE services DROP CONSTRAINT services_inclusions_is_array;
ALTER TABLE services DROP COLUMN inclusions;
