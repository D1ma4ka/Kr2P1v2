ALTER TABLE platform_settings
 ADD COLUMN catalog_submissions boolean NOT NULL DEFAULT true,
 ADD COLUMN shop_sales boolean NOT NULL DEFAULT true,
 ADD COLUMN comments boolean NOT NULL DEFAULT true,
 ADD COLUMN companion_invites boolean NOT NULL DEFAULT true,
 ADD COLUMN organization_follows boolean NOT NULL DEFAULT true;
