CREATE TABLE business_verification_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 brewery_id uuid UNIQUE REFERENCES breweries(id),
 venue_id uuid UNIQUE REFERENCES venues(id),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 state text NOT NULL CHECK(state IN ('pending','verified','rejected','archived')),
 source text NOT NULL CHECK(length(btrim(source)) BETWEEN 1 AND 1000),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 1 AND 1500),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (num_nonnulls(brewery_id,venue_id)=1)
);

CREATE TABLE business_representative_reviews (
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 proposed_role text NOT NULL CHECK(proposed_role IN ('owner','manager','editor')),
 state text NOT NULL CHECK(state IN ('pending','confirmed','rejected','revoked')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1500),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (business_id,user_id)
);
CREATE INDEX business_representative_user ON business_representative_reviews(user_id);
