-- Existing public profiles stay discoverable. This never changes profile_visibility.
ALTER TABLE user_profiles ADD COLUMN searchable boolean NOT NULL DEFAULT true;
CREATE INDEX users_handle_trgm ON users USING gin(handle gin_trgm_ops) WHERE status='active';

-- pg_trgm cannot extract a trigram from an unanchored two-character pattern.
CREATE FUNCTION people_pairs(nick text, label text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT ARRAY(SELECT DISTINCT substr(word,i,2)
   FROM (VALUES (nick),(public.catalog_normalize(label))) AS words(word)
   CROSS JOIN LATERAL generate_series(1,length(word)-1) AS series(i))
$$;
CREATE INDEX users_people_pairs ON users USING gin(people_pairs(handle,display_name)) WHERE status='active';
