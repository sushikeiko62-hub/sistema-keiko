#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == localhost && "${PGDATABASE:-}" == keiko_offline_qa && "${GITHUB_ACTIONS:-}" == true ]]
psql -X -v ON_ERROR_STOP=1 <<'SQL'
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object('orders','[]'::jsonb,'stockMovements','[]'::jsonb,'sessions',jsonb_build_array(
jsonb_build_object('id','sa','branchId','central','openedBy','00000000-0000-4000-8000-000000000002','openedAt',now()-interval '1 hour','openingBs',0,'openingUsd',100,'movements','[]'::jsonb),
jsonb_build_object('id','sb','branchId','other','openedBy','00000000-0000-4000-8000-000000000006','openedAt',now()-interval '1 hour','openingBs',0,'openingUsd',100,'movements','[]'::jsonb))),revision=0 WHERE id='primary';
SQL
work=$(mktemp -d);trap 'rm -rf "$work"' EXIT
cat > "$work/sale.sql" <<'SQL'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',:'actor',true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',:'actor','session_id',:'session')::text,true);
SELECT public.keiko_offline_cash_sale(jsonb_build_object('userId',:'actor','branchId',:'branch','sessionId',:'shift','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now()-interval '1 minute','items',jsonb_build_array(jsonb_build_object('productId','p','qty',2,'priceCents',1000,'note','QA offline')),'payments','[{"method":"Efectivo USD","amountEntered":25}]'::jsonb,'quote','{"totalCents":2000,"rate":null,"changeBs":0,"changeUsdCents":500}'::jsonb),:'req'::uuid);
SELECT pg_sleep(:'pause'::numeric);
COMMIT;
SQL
sale(){
 local branch="$1" actor="$2" session="$3" shift="$4" req="$5" pause="$6"
 PGAPPNAME="offline-$branch" psql -X -v ON_ERROR_STOP=1 -v actor="$actor" -v session="$session" -v branch="$branch" -v shift="$shift" -v req="$req" -v pause="$pause" -f "$work/sale.sql"
}
sale central 00000000-0000-4000-8000-000000000002 00000000-0000-4000-8000-000000000012 sa 30000000-0000-4000-8000-000000000001 8 >"$work/a" 2>&1 &
a=$!
for i in $(seq 1 60);do [[ "$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE application_name='offline-central' AND wait_event='PgSleep'")" == 1 ]] && break;sleep .1;done
[[ "$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE application_name='offline-central' AND wait_event='PgSleep'")" == 1 ]] || { cat "$work/a";exit 1; }
sale other 00000000-0000-4000-8000-000000000006 00000000-0000-4000-8000-000000000016 sb 30000000-0000-4000-8000-000000000002 0 >"$work/b" 2>&1 &
b=$!
observed=0
for i in $(seq 1 40);do if [[ "$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE application_name='offline-other' AND wait_event_type='Lock'")" == 1 ]];then observed=1;break;fi;sleep .1;done
wait "$a" || { cat "$work/a";exit 1; }
wait "$b" || { cat "$work/b";exit 1; }
[[ "$observed" == 1 ]]
psql -X -v ON_ERROR_STOP=1 <<'SQL'
DO $$ DECLARE st jsonb; BEGIN
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF (st#>>'{ingredients,0,stock}')::numeric IS DISTINCT FROM 9.6 THEN RAISE EXCEPTION 'Inventario concurrente incorrecto';END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(st->'orders') o WHERE o->>'status'='approved')<>2 OR (SELECT count(DISTINCT o->>'branchId') FROM jsonb_array_elements(st->'orders') o)<>2 THEN RAISE EXCEPTION 'Ventas concurrentes incorrectas';END IF;
END $$;
-- Create insufficient inventory, verify that a rejected sale creates neither order nor receipt.
UPDATE public.keiko_app_state SET payload=jsonb_set(payload,'{ingredients,0,stock}','0.1') WHERE id='primary';
SQL
if sale central 00000000-0000-4000-8000-000000000002 00000000-0000-4000-8000-000000000012 sa 30000000-0000-4000-8000-000000000003 0 >"$work/c" 2>&1;then echo "FAIL: oversold";exit 1;fi
grep -qi 'Inventario insuficiente' "$work/c" || { cat "$work/c";exit 1; }
psql -X -v ON_ERROR_STOP=1 <<'SQL'
DO $$ DECLARE st jsonb; BEGIN
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF (st#>>'{ingredients,0,stock}')::numeric IS DISTINCT FROM 0.1 OR jsonb_array_length(st->'orders')<>2 OR EXISTS(SELECT 1 FROM keiko_private.operation_receipts WHERE request_id='30000000-0000-4000-8000-000000000003') THEN RAISE EXCEPTION 'Venta rechazada alteró estado';END IF;
 RAISE NOTICE 'PASS: dos ventas offline concurrentes, bloqueo real, inventario compartido y rollback por insuficiencia';
END $$;
SQL
