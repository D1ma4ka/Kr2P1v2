CREATE TABLE business_claim_uploads (
 media_id uuid PRIMARY KEY REFERENCES media_assets(id) ON DELETE CASCADE,
 applicant_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_claim_uploads_applicant ON business_claim_uploads(applicant_id,created_at);
ALTER TABLE business_claims ADD COLUMN evidence_image_id uuid REFERENCES business_claim_uploads(media_id) ON DELETE SET NULL;
