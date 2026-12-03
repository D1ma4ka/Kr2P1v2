ALTER TABLE platform_settings ADD COLUMN business_networks boolean NOT NULL DEFAULT false;

CREATE TABLE business_network_tiers (
 code text PRIMARY KEY,
 max_branches integer NOT NULL CHECK(max_branches BETWEEN 2 AND 40)
);
INSERT INTO business_network_tiers(code,max_branches) VALUES('free',5),('network_preview',20);

CREATE TABLE business_networks (
 id uuid PRIMARY KEY,
 owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=1500),
 active boolean NOT NULL DEFAULT true,
 tier text NOT NULL DEFAULT 'free' REFERENCES business_network_tiers(code),
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE business_network_members (
 network_id uuid NOT NULL REFERENCES business_networks(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('manager','editor')),
 version integer NOT NULL DEFAULT 1,
 revoked_at timestamptz,
 PRIMARY KEY(network_id,user_id)
);
CREATE INDEX business_network_member_lookup ON business_network_members(user_id,network_id) WHERE revoked_at IS NULL;

CREATE TABLE business_network_branches (
 network_id uuid NOT NULL REFERENCES business_networks(id) ON DELETE CASCADE,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
 approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','removed')),
 allow_management boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(network_id,business_id)
);
CREATE UNIQUE INDEX business_network_approved_branch ON business_network_branches(business_id) WHERE state='approved';

CREATE TABLE business_network_menu_templates (
 id uuid PRIMARY KEY,
 network_id uuid NOT NULL REFERENCES business_networks(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 menu jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE business_network_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 network_id uuid NOT NULL REFERENCES business_networks(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL,
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE VIEW business_network_active_branches AS
 SELECT l.network_id,l.business_id,r.venue_id,l.allow_management,l.version,v.name,v.city,v.is_test
 FROM business_network_branches l JOIN business_networks n ON n.id=l.network_id AND n.active
 JOIN business_verification_reviews r ON r.id=l.business_id AND r.state='verified'
 JOIN venues v ON v.id=r.venue_id AND v.status='verified' AND v.duplicate_of IS NULL
 JOIN business_members m ON m.business_id=l.business_id AND m.user_id=l.approved_by AND m.revoked_at IS NULL AND m.role='owner'
 JOIN users u ON u.id=m.user_id AND u.status='active' AND u.email_verified_at IS NOT NULL
  AND (u.access_restricted_until IS NULL OR u.access_restricted_until<=now())
 WHERE l.state='approved';

CREATE VIEW business_network_access AS
 SELECT b.business_id,b.venue_id,b.name,b.is_test,n.owner_id AS user_id,'manager'::text AS role,n.version
 FROM business_network_active_branches b JOIN business_networks n ON n.id=b.network_id
 WHERE b.allow_management AND n.owner_id IS NOT NULL AND
  (SELECT p.business_networks FROM platform_settings p ORDER BY p.version DESC LIMIT 1)
 UNION ALL
 SELECT b.business_id,b.venue_id,b.name,b.is_test,m.user_id,m.role,m.version
 FROM business_network_active_branches b JOIN business_network_members m ON m.network_id=b.network_id AND m.revoked_at IS NULL
 WHERE b.allow_management AND
  (SELECT p.business_networks FROM platform_settings p ORDER BY p.version DESC LIMIT 1);
