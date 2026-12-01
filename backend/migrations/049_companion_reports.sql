ALTER TABLE checkin_companions
 ADD COLUMN id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 ADD COLUMN hidden_at timestamptz;

ALTER TABLE reports DROP CONSTRAINT reports_subject_type_check,
 ADD CHECK (subject_type IN ('user','checkin','comment','venue','position','photo','companion'));

ALTER TABLE moderation_holds DROP CONSTRAINT moderation_holds_subject_type_check,
 ADD CHECK (subject_type IN ('user','checkin','comment','venue','position','photo','companion'));
