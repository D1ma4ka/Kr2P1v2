CREATE TABLE admin_access_links (
 login text PRIMARY KEY CHECK (login ~ '^[a-z0-9][a-z0-9_.-]{2,47}$'),
 account_id uuid NOT NULL,
 kind text NOT NULL CHECK (kind IN ('invitation','recovery')),
 role text NOT NULL CHECK (role IN ('super_admin','administrator','moderator','content_manager','analyst')),
 token_hash char(64) UNIQUE NOT NULL CHECK (token_hash ~ '^[a-f0-9]{64}$'),
 factor text NOT NULL,
 expires_at timestamptz NOT NULL
);
