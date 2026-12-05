BEGIN;
REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM krapiva_app;
GRANT SELECT ON TABLE public.schema_migrations TO krapiva_app;
COMMIT;
