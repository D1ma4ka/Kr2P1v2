ALTER TABLE user_profiles
 ADD COLUMN taste_visibility text NOT NULL DEFAULT 'nobody'
 CHECK (taste_visibility IN ('friends','nobody'));

ALTER TABLE platform_settings
 ADD COLUMN taste_compatibility boolean NOT NULL DEFAULT false;
