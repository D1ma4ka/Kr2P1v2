CREATE TABLE business_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 applicant_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('venue','brewery')),
 organization_id uuid,
 proposed_name text NOT NULL CHECK(length(btrim(proposed_name)) BETWEEN 1 AND 200),
 city text NOT NULL CHECK(length(btrim(city)) BETWEEN 1 AND 120),
 contact text NOT NULL CHECK(length(btrim(contact)) BETWEEN 1 AND 254),
 evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 1 AND 3000),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
 business_id uuid REFERENCES business_verification_reviews(id) ON DELETE SET NULL,
 decision text,
 created_at timestamptz NOT NULL DEFAULT now(),
 decided_at timestamptz
);
CREATE INDEX business_claim_queue ON business_claims(state,created_at,id);
CREATE INDEX business_claim_applicant ON business_claims(applicant_id,created_at);
CREATE UNIQUE INDEX business_claim_once ON business_claims
 (applicant_id,kind,coalesce(organization_id,'00000000-0000-0000-0000-000000000000'),
  (CASE WHEN organization_id IS NULL THEN catalog_normalize(proposed_name) ELSE '' END),
  (CASE WHEN organization_id IS NULL THEN catalog_normalize(city) ELSE '' END))
 WHERE state='pending';

CREATE TABLE business_members (
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('owner','manager','editor')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 PRIMARY KEY(business_id,user_id)
);
CREATE UNIQUE INDEX business_one_owner ON business_members(business_id) WHERE role='owner' AND revoked_at IS NULL;
CREATE INDEX business_member_user ON business_members(user_id) WHERE revoked_at IS NULL;

CREATE TABLE business_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 inviter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient_email text NOT NULL,
 role text NOT NULL CHECK(role IN ('manager','editor')),
 token_hash text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz
);
CREATE INDEX business_invitation_org ON business_invitations(business_id,created_at DESC);

CREATE TABLE business_transfers (
 business_id uuid PRIMARY KEY REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 owner_version integer NOT NULL,
 recipient_version integer NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '2 days',
 CHECK(owner_id<>recipient_id)
);

CREATE TABLE business_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 admin_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
 action text NOT NULL,
 details jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_audit_org ON business_audit(business_id,id DESC);

ALTER TABLE sessions ADD COLUMN audience text NOT NULL DEFAULT 'consumer' CHECK(audience IN ('consumer','business'));
