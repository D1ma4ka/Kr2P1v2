CREATE TABLE business_communication_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 news boolean NOT NULL DEFAULT true,
 marketing boolean NOT NULL DEFAULT false
);
INSERT INTO business_communication_policy DEFAULT VALUES;

CREATE TABLE business_posts (
 id uuid PRIMARY KEY,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id),
 author_id uuid REFERENCES users(id) ON DELETE SET NULL,
 kind text NOT NULL CHECK(kind IN ('news','position_update','menu_update')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 160),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
 image_id uuid REFERENCES media_assets(id),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','withdrawn')),
 version integer NOT NULL DEFAULT 1,
 published_at timestamptz,
 hidden_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(state<>'published' OR published_at IS NOT NULL)
);
CREATE INDEX business_posts_org ON business_posts(business_id,created_at DESC);
CREATE INDEX business_posts_visible ON business_posts(business_id,published_at DESC) WHERE state='published' AND hidden_at IS NULL;

CREATE TABLE business_post_comments (
 id uuid PRIMARY KEY,
 post_id uuid NOT NULL REFERENCES business_posts(id),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 2000),
 hidden_at timestamptz,
 deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_comments_post ON business_post_comments(post_id,created_at DESC);
CREATE TABLE business_post_reactions (
 post_id uuid NOT NULL REFERENCES business_posts(id),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('like','cheers')),
 PRIMARY KEY(post_id,user_id)
);

CREATE TABLE business_proposals (
 id uuid PRIMARY KEY,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id),
 kind text NOT NULL CHECK(kind IN ('event','reward')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 120),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 4000),
 specification jsonb NOT NULL CHECK(jsonb_typeof(specification)='object'),
 image_id uuid REFERENCES media_assets(id),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
 event_id uuid REFERENCES discovery_events(id),
 campaign_id uuid REFERENCES admin_partner_campaigns(id),
 decision text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_proposals_org ON business_proposals(business_id,created_at DESC);

ALTER TABLE reports DROP CONSTRAINT reports_subject_type_check,
 ADD CHECK(subject_type IN ('user','checkin','comment','venue','position','photo','companion','business_post','business_comment'));
ALTER TABLE moderation_holds DROP CONSTRAINT moderation_holds_subject_type_check,
 ADD CHECK(subject_type IN ('user','checkin','comment','venue','position','photo','companion','business_post','business_comment'));
