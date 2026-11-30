CREATE TABLE report_questions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
 question text NOT NULL CHECK (length(btrim(question)) BETWEEN 1 AND 1500),
 answer text CHECK (length(btrim(answer)) BETWEEN 1 AND 1500),
 created_at timestamptz NOT NULL DEFAULT now(),
 answered_at timestamptz,
 CHECK ((answer IS NULL) = (answered_at IS NULL))
);
CREATE INDEX report_questions_history ON report_questions(report_id,created_at DESC,id);
CREATE UNIQUE INDEX report_questions_open ON report_questions(report_id) WHERE answered_at IS NULL;
