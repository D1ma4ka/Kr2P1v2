CREATE TABLE platform_hourly_metrics (
 hour timestamptz NOT NULL,
 metric text NOT NULL CHECK (metric ~ '^[a-z_]{3,48}$'),
 events bigint NOT NULL CHECK (events > 0),
 failures bigint NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND events),
 elapsed_ms bigint NOT NULL DEFAULT 0 CHECK (elapsed_ms >= 0),
 max_ms integer NOT NULL DEFAULT 0 CHECK (max_ms >= 0),
 PRIMARY KEY (hour,metric)
);

CREATE TABLE platform_job_status (
 name text PRIMARY KEY CHECK (name IN ('account_erasure')),
 result text NOT NULL CHECK (result IN ('success','failed')),
 finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE kra_active_days (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 day date NOT NULL,
 PRIMARY KEY (day,user_id)
);
CREATE INDEX kra_active_days_user ON kra_active_days(user_id);
