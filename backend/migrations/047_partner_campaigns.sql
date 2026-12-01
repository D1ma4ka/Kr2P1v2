CREATE TABLE admin_partner_campaigns (
 id uuid PRIMARY KEY,
 event_id uuid NOT NULL REFERENCES discovery_events(id),
 brewery_id uuid REFERENCES breweries(id),
 venue_id uuid REFERENCES venues(id),
 reward_id text NOT NULL UNIQUE REFERENCES kra_partner_rewards(id),
 item_id text NOT NULL REFERENCES kra_item_definitions(id),
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 CHECK (num_nonnulls(brewery_id,venue_id)=1)
);
CREATE UNIQUE INDEX admin_campaign_brewery ON admin_partner_campaigns(event_id,brewery_id,item_id) WHERE brewery_id IS NOT NULL;
CREATE UNIQUE INDEX admin_campaign_venue ON admin_partner_campaigns(event_id,venue_id,item_id) WHERE venue_id IS NOT NULL;
CREATE INDEX admin_campaign_event ON admin_partner_campaigns(event_id);

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  GRANT SELECT,INSERT,UPDATE(version) ON admin_partner_campaigns TO krapiva_app;
  GRANT INSERT,UPDATE(code_hash,enabled) ON kra_partner_rewards TO krapiva_app;
  GRANT INSERT ON kra_event_participation TO krapiva_app;
 END IF;
END $$;
