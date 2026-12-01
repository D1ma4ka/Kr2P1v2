CREATE TABLE business_analytics_epoch (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 started_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO business_analytics_epoch DEFAULT VALUES;

CREATE TABLE business_follower_days (
 kind text NOT NULL CHECK(kind IN ('venue','brewery')),
 organization_id uuid NOT NULL,
 day date NOT NULL,
 followed bigint NOT NULL DEFAULT 0 CHECK(followed>=0),
 unfollowed bigint NOT NULL DEFAULT 0 CHECK(unfollowed>=0),
 PRIMARY KEY(kind,organization_id,day)
);

CREATE FUNCTION business_record_follower_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE subscription organization_subscriptions;
BEGIN
 IF TG_OP='INSERT' THEN subscription=NEW; ELSE subscription=OLD; END IF;
 INSERT INTO business_follower_days(kind,organization_id,day,followed,unfollowed)
 VALUES(CASE WHEN subscription.venue_id IS NULL THEN 'brewery' ELSE 'venue' END,
  coalesce(subscription.venue_id,subscription.brewery_id),(statement_timestamp() AT TIME ZONE 'Europe/Moscow')::date,
  (TG_OP='INSERT')::int,(TG_OP='DELETE')::int)
 ON CONFLICT(kind,organization_id,day) DO UPDATE SET
  followed=business_follower_days.followed+excluded.followed,
  unfollowed=business_follower_days.unfollowed+excluded.unfollowed;
 RETURN NULL;
END;
$$;
CREATE TRIGGER business_record_follower_change AFTER INSERT OR DELETE ON organization_subscriptions
 FOR EACH ROW EXECUTE FUNCTION business_record_follower_change();

CREATE TABLE business_plan_versions (
 code text NOT NULL CHECK(code ~ '^[a-z][a-z0-9_]{1,39}$'),
 version integer NOT NULL CHECK(version>0),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80),
 publications boolean NOT NULL,
 analytics_export boolean NOT NULL,
 posts_per_day integer NOT NULL CHECK(posts_per_day BETWEEN 0 AND 100),
 pending_proposals integer NOT NULL CHECK(pending_proposals BETWEEN 0 AND 100),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(code,version)
);
INSERT INTO business_plan_versions(code,version,name,publications,analytics_export,posts_per_day,pending_proposals)
 VALUES('free',1,'Бесплатный',true,true,20,24);

CREATE TABLE business_plan_assignments (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id),
 plan_code text NOT NULL,
 plan_version integer NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(),
 ends_at timestamptz NOT NULL,
 ended_at timestamptz,
 FOREIGN KEY(plan_code,plan_version) REFERENCES business_plan_versions(code,version),
 CHECK(ends_at>started_at)
);
CREATE INDEX business_plan_org ON business_plan_assignments(business_id,started_at DESC);
CREATE UNIQUE INDEX business_one_plan ON business_plan_assignments(business_id) WHERE ended_at IS NULL;
