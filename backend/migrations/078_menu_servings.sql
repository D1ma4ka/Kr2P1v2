-- The primary serving stays in the original columns. Additional servings belong to
-- the same versioned item and are replaced atomically with the menu snapshot.
ALTER TABLE venue_menu_items ADD COLUMN extra_offers jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK (jsonb_typeof(extra_offers) = 'array' AND jsonb_array_length(extra_offers) <= 15);
