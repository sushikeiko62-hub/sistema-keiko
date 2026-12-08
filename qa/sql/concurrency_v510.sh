#!/usr/bin/env bash
set -euo pipefail
# Refuse to run anywhere other than the disposable CI service.
[[ "${PGHOST:-}" == localhost && "${PGDATABASE:-}" == keiko_concurrency && "${GITHUB_ACTIONS:-}" == true ]]
psql -X -v ON_ERROR_STOP=1 -f qa/sql/fixture_v5.sql
psql -X -v ON_ERROR_STOP=1 -f qa/sql/concurrency_v510_fixture.sql
# Install the exact new operation function and its helper definitions, not the old V5 function.
sed '/^CREATE OR REPLACE FUNCTION public.keiko_operator_snapshot()/,$d' qa/sql/comandas_v510.sql | psql -X -v ON_ERROR_STOP=1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/a.sql" <<'SQL'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
SELECT public.keiko_operate('pay_order','{"orderId":"a","branchId":"central","payments":[{"method":"Efectivo USD","amountEntered":20}]}','10000000-0000-4000-8000-000000000001');
-- Hold the transaction open so a second backend demonstrably waits on the row.
SELECT pg_sleep(8);
COMMIT;
SQL
cat > "$work/b.sql" <<'SQL'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000006","session_id":"00000000-0000-4000-8000-000000000016"}',true);
SELECT public.keiko_operate('pay_order','{"orderId":"b","branchId":"other","payments":[{"method":"Efectivo USD","amountEntered":20}]}','10000000-0000-4000-8000-000000000002');
COMMIT;
SQL
PGAPPNAME=keiko-qa-a psql -X -v ON_ERROR_STOP=1 -f "$work/a.sql" > "$work/a.log" 2>&1 &
a=$!
for i in $(seq 1 60); do
  [[ "$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE application_name='keiko-qa-a' AND wait_event='PgSleep'")" == 1 ]] && break
  sleep .1
done
[[ "$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE application_name='keiko-qa-a' AND wait_event='PgSleep'")" == 1 ]]
PGAPPNAME=keiko-qa-b psql -X -v ON_ERROR_STOP=1 -f "$work/b.sql" > "$work/b.log" 2>&1 &
b=$!
observed=0
for i in $(seq 1 40); do
  if [[ "$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE application_name='keiko-qa-b' AND wait_event_type='Lock'")" == 1 ]]; then observed=1; break; fi
  sleep .1
done
wait "$a" || { cat "$work/a.log"; exit 1; }
wait "$b" || { cat "$work/b.log"; exit 1; }
[[ "$observed" == 1 ]] || { echo "FAIL: actual lock overlap not observed"; exit 1; }
psql -X -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE st jsonb; rev bigint; blocked boolean:=false;
BEGIN
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary';
 IF (st#>>'{ingredients,0,stock}')::numeric IS DISTINCT FROM 9.6 OR rev<>2 THEN RAISE EXCEPTION 'FAIL: lost update on shared inventory'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(st->'orders') o WHERE o->>'status'='approved')<>2 THEN RAISE EXCEPTION 'FAIL: missing payment'; END IF;
 IF (SELECT count(DISTINCT o->>'cashierId') FROM jsonb_array_elements(st->'orders') o)<>2 THEN RAISE EXCEPTION 'FAIL: cashier identity'; END IF;
 IF (SELECT count(DISTINCT m->>'branchId') FROM jsonb_array_elements(st->'stockMovements') m)<>2 THEN RAISE EXCEPTION 'FAIL: branch audit'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 PERFORM set_config('request.jwt.claims','{"session_id":"00000000-0000-4000-8000-000000000012"}',true);
 BEGIN
  PERFORM public.keiko_operate('pay_order','{"orderId":"a","branchId":"central","payments":[{"method":"Efectivo USD","amountEntered":20}]}',gen_random_uuid());
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Pedido ya pagado o inexistente' THEN blocked:=true; ELSE RAISE; END IF;
 END;
 IF NOT blocked THEN RAISE EXCEPTION 'FAIL: duplicate accepted'; END IF;
 IF (SELECT revision FROM public.keiko_app_state WHERE id='primary')<>2 THEN RAISE EXCEPTION 'FAIL: duplicate changed state'; END IF;
 RAISE NOTICE 'PASS: actual concurrent PostgreSQL sessions; two cashiers, two branches, two payments, shared inventory 10 -> 9.6, duplicate rejected';
END $$;
SQL
