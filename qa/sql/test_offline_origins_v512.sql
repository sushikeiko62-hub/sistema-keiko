BEGIN;
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object('orders','[]'::jsonb,'tables','[{"id":"t","active":true,"branchId":"central"},{"id":"foreign","active":true,"branchId":"other"}]'::jsonb,'sessions',jsonb_build_array(jsonb_build_object('id','sa','branchId','central','openedBy','00000000-0000-4000-8000-000000000002','openedAt',now()-interval '1 hour','openingBs',0,'openingUsd',35,'movements','[]'::jsonb))) WHERE id='primary';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$ DECLARE base jsonb;a jsonb;blocked boolean:=false;BEGIN
 base:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','sessionId','sa','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now(),'items','[{"productId":"p","qty":2,"priceCents":1000}]'::jsonb,'payments','[{"method":"Efectivo USD","amountEntered":25}]'::jsonb,'quote','{"totalCents":2000,"rate":null,"changeBs":0,"changeUsdCents":500}'::jsonb);
 BEGIN PERFORM public.keiko_offline_cash_sale(base||'{"origin":"local","tableId":"foreign"}',gen_random_uuid());EXCEPTION WHEN raise_exception THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Mesa de otra sede aceptada';END IF;
 a:=public.keiko_offline_cash_sale(base||'{"origin":"local","tableId":"t"}',gen_random_uuid());
 IF a#>>'{result,tableId}' IS DISTINCT FROM 't' THEN RAISE EXCEPTION 'Mesa perdida';END IF;
 a:=public.keiko_offline_cash_sale(base||'{"origin":"delivery","customer":"QA","address":"Dirección QA","phone":"0000"}',gen_random_uuid());
 IF a#>>'{result,origin}' IS DISTINCT FROM 'delivery' OR a#>>'{result,customer}' IS DISTINCT FROM 'QA' OR (a#>>'{result,cashUsdCents}')::numeric<>0 THEN RAISE EXCEPTION 'Delivery pagado incorrecto';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT jsonb_array_length(payload->'orders') FROM public.keiko_app_state WHERE id='primary')<>2 THEN RAISE EXCEPTION 'Pedidos incorrectos';END IF;
 RAISE NOTICE 'PASS: mesa de la sede y delivery directo prepagado';
END $$;
ROLLBACK;
