ALTER TABLE kra_item_definitions
  ADD COLUMN shop_order integer CHECK (shop_order BETWEEN 0 AND 100000),
  ADD COLUMN fits jsonb CHECK (jsonb_typeof(fits) = 'object'),
  ADD COLUMN collectible boolean NOT NULL DEFAULT false,
  ADD COLUMN shelf_slots text[] NOT NULL DEFAULT '{}';

CREATE TABLE kra_event_participation (
  partner_id text NOT NULL,
  event_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id,event_id,user_id)
);

CREATE INDEX kra_partner_campaign_item ON kra_partner_rewards(partner_id,event_id,campaign_id,item_id);
CREATE INDEX kra_redemptions_user_item ON kra_redemptions(user_id,item_id);

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  EXECUTE 'GRANT SELECT ON kra_event_participation TO krapiva_app';
 END IF;
END $$;
