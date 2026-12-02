CREATE TABLE business_card_view_epoch (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 first_day date NOT NULL DEFAULT ((statement_timestamp() AT TIME ZONE 'Europe/Moscow')::date)
);
INSERT INTO business_card_view_epoch DEFAULT VALUES;

CREATE TABLE business_card_view_days (
 kind text NOT NULL CHECK (kind IN ('venue', 'brewery')),
 organization_id uuid NOT NULL,
 day date NOT NULL,
 views bigint NOT NULL CHECK (views > 0),
 PRIMARY KEY (kind, organization_id, day)
);
