ALTER TABLE reports DROP CONSTRAINT reports_subject_type_check,
 ADD CHECK (subject_type IN ('user','checkin','comment','venue','position','photo'));

ALTER TABLE moderation_holds DROP CONSTRAINT moderation_holds_subject_type_check,
 ADD CHECK (subject_type IN ('user','checkin','comment','venue','position','photo'));
