ALTER TABLE platform_settings ADD COLUMN business_trials boolean NOT NULL DEFAULT false;

ALTER TABLE business_plan_assignments ADD COLUMN assignment_kind text NOT NULL DEFAULT 'test'
 CHECK(assignment_kind IN ('test','trial'));
ALTER TABLE business_plan_assignments ADD COLUMN trial_revision integer NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX business_one_trial ON business_plan_assignments(business_id) WHERE assignment_kind='trial';

CREATE TABLE business_trial_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 default_days integer NOT NULL CHECK(default_days BETWEEN 1 AND 180),
 version integer NOT NULL DEFAULT 1
);
INSERT INTO business_trial_policy(default_days) VALUES(30);
INSERT INTO business_plan_versions(code,version,name,publications,analytics_export,posts_per_day,pending_proposals)
 VALUES('trial',1,'Расширенный пробный',true,true,45,48);
