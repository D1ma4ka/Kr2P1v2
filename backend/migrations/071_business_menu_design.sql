ALTER TABLE platform_settings ADD COLUMN business_menu_design boolean NOT NULL DEFAULT false;

CREATE TABLE business_menu_design_presets (
 id text PRIMARY KEY CHECK(id ~ '^[a-z][a-z0-9-]{1,39}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 version integer NOT NULL DEFAULT 1,
 published boolean NOT NULL DEFAULT true,
 style jsonb NOT NULL
);
INSERT INTO business_menu_design_presets(id,name,style) VALUES
 ('krapiva','Крапива','{"primary":"#e9f4dc","accent":"#c7eb8a","background":"#122d23","font":"sans","density":"extended","category":"line","texture":"plain"}'),
 ('craft','Крафт','{"primary":"#32251a","accent":"#854a26","background":"#f5e8ce","font":"serif","density":"extended","category":"card","texture":"stripe"}'),
 ('minimal','Монохром','{"primary":"#191919","accent":"#424242","background":"#f7f7f7","font":"sans","density":"compact","category":"plain","texture":"plain"}'),
 ('midnight','Ночной бар','{"primary":"#e9f3f5","accent":"#9de2ed","background":"#101d27","font":"condensed","density":"extended","category":"line","texture":"grid"}'),
 ('garden','Зелёный сад','{"primary":"#184034","accent":"#276044","background":"#eef8f0","font":"serif","density":"compact","category":"card","texture":"grid"}');

CREATE TABLE business_menu_designs (
 venue_id uuid PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 active boolean NOT NULL DEFAULT true,
 preset_id text REFERENCES business_menu_design_presets(id),
 style jsonb NOT NULL,
 fields text[] NOT NULL,
 logo_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
 photos boolean NOT NULL DEFAULT false
);
