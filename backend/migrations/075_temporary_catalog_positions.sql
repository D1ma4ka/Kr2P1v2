ALTER TABLE position_proposals
 ADD COLUMN temporary_position_id uuid UNIQUE REFERENCES beer_positions(id);

CREATE TABLE catalog_enrichment_jobs (
 proposal_id uuid PRIMARY KEY REFERENCES position_proposals(id) ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','review','done','failed')),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
 available_at timestamptz NOT NULL DEFAULT now(),
 candidates jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(candidates) = 'array'),
 source text,
 finished_at timestamptz
);
CREATE INDEX catalog_enrichment_due ON catalog_enrichment_jobs(available_at,proposal_id) WHERE state='queued';
CREATE INDEX proposals_submitter_created ON position_proposals(submitter_id,created_at DESC);
