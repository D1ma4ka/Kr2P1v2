ALTER TABLE media_assets ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE media_assets
 ADD COLUMN admin_owner_id uuid REFERENCES admin_accounts(id),
 ADD CHECK (num_nonnulls(owner_id,admin_owner_id)=1);
