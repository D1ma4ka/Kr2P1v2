ALTER TABLE kra_wallet_entries DROP CONSTRAINT kra_wallet_entries_reason_check;
ALTER TABLE kra_wallet_entries ADD CHECK (reason IN
  ('starter','checkin','purchase','checkin_removal','admin','save_venue','wishlist'));

CREATE INDEX kra_wallet_activity_daily ON kra_wallet_entries(user_id,created_at)
  WHERE reason IN ('checkin','save_venue','wishlist') AND amount > 0;

-- Apply the new award policy prospectively, keeping earlier transactions and policy versions intact.
INSERT INTO kra_economy(version,reward,opening_balance,daily_limit,removal_policy)
SELECT version + 1, 2, opening_balance, least(coalesce(daily_limit,2),2), removal_policy
FROM kra_economy ORDER BY version DESC LIMIT 1;
