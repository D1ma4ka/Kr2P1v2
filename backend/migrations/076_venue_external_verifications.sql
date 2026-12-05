CREATE TABLE venue_external_verifications (
 provider text NOT NULL,
 external_id text NOT NULL,
 venue_id uuid NOT NULL REFERENCES venues(id),
 source_url text NOT NULL,
 checked_on date NOT NULL,
 verification_status text NOT NULL CHECK (verification_status IN ('verified','unverified')),
 PRIMARY KEY (provider,external_id)
);
