-- READ ONLY. Describes the public schema (no row data) as one JSON value.
SELECT jsonb_pretty(jsonb_build_object(
  'columns', (SELECT jsonb_agg(jsonb_build_object('t', c.relname, 'kind', c.relkind, 'n', a.attname,
      'type', format_type(a.atttypid, a.atttypmod), 'notnull', a.attnotnull, 'generated', a.attgenerated,
      'default', pg_get_expr(d.adbin, d.adrelid), 'comment', col_description(c.oid, a.attnum)) ORDER BY c.relname, a.attnum)
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p')),
  'constraints', (SELECT jsonb_agg(jsonb_build_object('t', conrelid::regclass::text, 'n', conname, 'def', pg_get_constraintdef(oid)) ORDER BY conrelid::regclass::text, conname)
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> 0),
  'indexes', (SELECT jsonb_agg(indexdef ORDER BY tablename, indexname) FROM pg_indexes WHERE schemaname = 'public'),
  'rls', (SELECT jsonb_object_agg(relname, relrowsecurity) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')),
  'policies', (SELECT jsonb_agg(to_jsonb(p)) FROM pg_policies p WHERE schemaname = 'public'),
  'grants', (SELECT jsonb_agg(jsonb_build_object('t', table_name, 'to', grantee, 'p', privs)) FROM (
    SELECT table_name, grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) privs
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'service_role') GROUP BY 1, 2) g),
  'functions', (SELECT jsonb_agg(jsonb_build_object('def', pg_get_functiondef(p.oid), 'acl', p.proacl::text))
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.objid = p.oid AND x.deptype = 'e')),
  'triggers', (SELECT jsonb_agg(pg_get_triggerdef(t.oid)) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal),
  'event_triggers', (SELECT jsonb_agg(jsonb_build_object('n', evtname, 'event', evtevent, 'fn', evtfoid::regproc::text, 'tags', evttags)) FROM pg_event_trigger),
  'views', (SELECT jsonb_agg(jsonb_build_object('n', c.relname, 'options', c.reloptions, 'def', pg_get_viewdef(c.oid)))
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm')),
  'realtime', (SELECT jsonb_agg(tablename) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'),
  'extensions', (SELECT jsonb_agg(extname || ' ' || extversion) FROM pg_extension)
)) AS live_schema;
