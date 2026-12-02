ALTER TABLE platform_settings
 ADD COLUMN android_update jsonb CHECK(android_update IS NULL OR jsonb_typeof(android_update)='object');
