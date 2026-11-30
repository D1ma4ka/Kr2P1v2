CREATE TABLE organization_subscriptions (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 venue_id uuid REFERENCES venues(id) ON DELETE CASCADE,
 brewery_id uuid REFERENCES breweries(id) ON DELETE CASCADE,
 followed_at timestamptz NOT NULL DEFAULT now(),
 news boolean NOT NULL DEFAULT true,
 events boolean NOT NULL DEFAULT true,
 updates boolean NOT NULL DEFAULT true,
 CHECK (num_nonnulls(venue_id, brewery_id) = 1),
 UNIQUE (user_id, venue_id),
 UNIQUE (user_id, brewery_id)
);
CREATE INDEX organization_subscriptions_venue ON organization_subscriptions(venue_id) WHERE venue_id IS NOT NULL;
CREATE INDEX organization_subscriptions_brewery ON organization_subscriptions(brewery_id) WHERE brewery_id IS NOT NULL;

ALTER TABLE user_profiles ADD COLUMN organization_notifications boolean NOT NULL DEFAULT true;
ALTER TABLE discovery_events ADD COLUMN published_at timestamptz;

CREATE FUNCTION stamp_discovery_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.published AND (TG_OP = 'INSERT' OR NOT OLD.published) THEN
  NEW.published_at := coalesce(NEW.published_at, now());
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER discovery_event_publication BEFORE INSERT OR UPDATE ON discovery_events
 FOR EACH ROW EXECUTE FUNCTION stamp_discovery_publication();
