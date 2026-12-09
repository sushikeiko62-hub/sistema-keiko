-- Only run on the ephemeral CI database. Uses same V5.11 functions as production.
BEGIN;
UPDATE public.keiko_app_state SET payload=jsonb_set(payload,'{sessions}',jsonb_build_array(jsonb_build_object('id','sa','branchId','central','openedBy','00000000-0000-4000-8000-000000000002','openedAt',now()-interval '1 hour','openingBs',750,'openingUsd',35,'movements','[]'::jsonb))) WHERE id='primary';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$
DECLARE payload jsonb; a jsonb; b jsonb; rejected boolean:=false; id uuid:='10000000-0000-4000-8000-000000000099';
BEGIN
 payload:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','sessionId','sa','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now(),'items','[{"productId":"p","qty":2,"priceCents":1000,"note":"QA"}]'::jsonb,'payments','[{"method":"Efectivo USD","amountEntered":25}]'::jsonb,'quote','{"totalCents":2000,"rate":null,"changeBs":0,"changeUsdCents":500}'::jsonb);
 a:=public.keiko_offline_cash_sale(payload,id);
 b:=public.keiko_offline_cash_sale(payload,id);
 IF a IS DISTINCT FROM b OR a#>>'{result,status}' IS DISTINCT FROM 'approved' OR a#>>'{result,cashierId}' IS DISTINCT FROM auth.uid()::text THEN RAISE EXCEPTION 'Idempotencia o identidad incorrectas'; END IF;
 BEGIN PERFORM public.keiko_offline_cash_sale(jsonb_set(payload,'{quote,changeUsdCents}','600'),id); EXCEPTION WHEN unique_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'No bloqueó reutilización de ID'; END IF;
 rejected:=false;
 BEGIN PERFORM public.keiko_offline_cash_sale(jsonb_set(payload,'{items,0,priceCents}','999'),gen_random_uuid()); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'No bloqueó precio modificado'; END IF;
 rejected:=false;
 BEGIN PERFORM public.keiko_offline_cash_sale(jsonb_set(payload,'{payments,0,method}','"Zelle"'),gen_random_uuid()); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'No bloqueó pago no verificable'; END IF;
END $$;
RESET ROLE;
DO $$ DECLARE st jsonb; BEGIN
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF (st#>>'{ingredients,0,stock}')::numeric IS DISTINCT FROM 9.8 THEN RAISE EXCEPTION 'Descuento de inventario duplicado'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(st->'orders') o WHERE o->>'offlineRequestId'='10000000-0000-4000-8000-000000000099')<>1 THEN RAISE EXCEPTION 'Venta duplicada'; END IF;
 RAISE NOTICE 'PASS: venta atómica, recibo idempotente, precio y medio de pago protegidos';
END $$;
ROLLBACK;
