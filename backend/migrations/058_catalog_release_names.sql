ALTER TABLE beer_releases
 ADD COLUMN original_name text CHECK (original_name IS NULL OR length(btrim(original_name)) BETWEEN 1 AND 200),
 ADD COLUMN alternative_names text[] NOT NULL DEFAULT '{}' CHECK (cardinality(alternative_names)<=20),
 ADD COLUMN substyle text CHECK (substyle IS NULL OR length(btrim(substyle)) BETWEEN 1 AND 120);

CREATE FUNCTION catalog_transliterate(value text) RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE pair text;
BEGIN
 FOREACH pair IN ARRAY ARRAY['жzh','хkh','цts','чch','шsh','щshch','юyu','яya']
 LOOP
  value := replace(value,left(pair,1),substr(pair,2));
 END LOOP;
 RETURN translate(value,'абвгдезийклмнопрстуфыэъь','abvgdeziyklmnoprstufye');
END $$;

CREATE OR REPLACE FUNCTION catalog_refresh(ids uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM catalog_search WHERE position_id=ANY(ids);
 INSERT INTO catalog_search(position_id,name_key,search_text,brewery_id,style_id,packaging,abv,created_at)
 SELECT p.id,catalog_normalize(r.name),
  concat_ws(' ',n.words,nullif(catalog_transliterate(n.words),n.words)),
  r.brewery_id,r.style_id,p.packaging,coalesce(r.abv,-1),p.created_at
 FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id JOIN breweries b ON b.id=r.brewery_id
 LEFT JOIN styles s ON s.id=r.style_id
 CROSS JOIN LATERAL (SELECT catalog_normalize(concat_ws(' ',r.name,b.name,s.name,r.original_name,
  array_to_string(r.alternative_names,' '),r.substyle)) AS words) n
 WHERE p.id=ANY(ids) AND p.status='verified' AND b.verification_status='verified';
END $$;

UPDATE catalog_search
 SET search_text=concat_ws(' ',search_text,catalog_transliterate(search_text))
 WHERE catalog_transliterate(search_text)<>search_text;
