-- Se ejecuta SOLO contra una base de datos desechable de CI.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
END $$;

CREATE OR REPLACE FUNCTION keiko_private.jornada_actual(p_user uuid)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('userId',p_user::text,'branchId','central');
$$;
CREATE OR REPLACE FUNCTION keiko_private.jornada_sede(p_user uuid)
RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'central'::text $$;
CREATE OR REPLACE FUNCTION keiko_private.jornada_drivers(p_branch text)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_array(jsonb_build_object('id','driver-fixture','branchId',p_branch));
$$;

\i qa/sql/egress_optimization_v514.sql

DO $tests$
DECLARE v jsonb;
BEGIN
  IF has_function_privilege('anon','public.keiko_operator_poll()','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute poll';
  END IF;
  IF NOT has_function_privilege('authenticated','public.keiko_operator_poll()','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated cannot execute poll';
  END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  v := public.keiko_operator_poll();
  IF (v->>'revision')::bigint <> 0 OR v->'workSession'->>'branchId' <> 'central'
     OR jsonb_array_length(v->'deliveryDrivers') <> 1 THEN
    RAISE EXCEPTION 'FAIL: revision or authorized session changed: %',v;
  END IF;
  IF v ? 'products' OR v ? 'orders' OR v ? 'images' OR length(v::text)>1500 THEN
    RAISE EXCEPTION 'FAIL: poll returned heavyweight or private data';
  END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
  v := public.keiko_operator_poll();
  IF v->'deliveryDrivers' <> '[]'::jsonb THEN
    RAISE EXCEPTION 'FAIL: driver received confidential drivers list';
  END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  BEGIN
    PERFORM public.keiko_operator_poll();
    RAISE EXCEPTION 'FAIL: inactive user accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub','',true);
  BEGIN
    PERFORM public.keiko_operator_poll();
    RAISE EXCEPTION 'FAIL: anonymous user accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;

  RAISE NOTICE 'Keiko lightweight poll QA passed';
END;
$tests$;
