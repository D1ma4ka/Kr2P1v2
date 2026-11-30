ALTER TABLE discovery_events ADD COLUMN organizer text,
 ADD COLUMN admin_state text CHECK (admin_state IN ('draft','published','cancelled','archived'));

ALTER TABLE kra_wallet_entries ADD COLUMN admin_actor_id uuid REFERENCES admin_accounts(id),
 ADD CHECK (NOT (actor_id IS NOT NULL AND admin_actor_id IS NOT NULL));

ALTER TABLE kra_item_definitions
 ADD COLUMN admin_description text CHECK (length(admin_description)<=2000);
