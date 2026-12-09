BEGIN;
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object(
 'orders','[{"id":"online","branchId":"central","origin":"local","status":"pending","version":4,"items":[{"productId":"p","qty":2,"price":10,"name":"Roll QA"}]}]'::jsonb,
 'sessions',jsonb_build_array(jsonb_build_object('id','sa','branchId','central','openedBy','00000000-0000-4000-8000-000000000002','openedAt',now()-interval '1 hour','openingBs',0,'openingUsd',35,'movements','[]'::jsonb))) WHERE id='primary';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$ DECLARE req jsonb;a jsonb;b jsonb;blocked boolean:=false;id uuid:='50000000-0000-4000-8000-000000000001';BEGIN
 req:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now(),'operation','submitted_payment','payload','{"branchId":"central","orderId":"online","payments":[{"method":"Efectivo USD","amountEntered":25}]}'::jsonb,'expected','{"version":4,"shiftId":"sa","rate":null}'::jsonb);
 BEGIN PERFORM public.keiko_offline_action(jsonb_set(req,'{expected,version}','3'),gen_random_uuid());EXCEPTION WHEN raise_exception THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'No rechazó versión obsoleta';END IF;
 a:=public.keiko_offline_action(req,id);b:=public.keiko_offline_action(req,id);
 IF a IS DISTINCT FROM b OR a#>>'{result,id}' IS DISTINCT FROM 'online' OR a#>>'{result,status}' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Cobro no idempotente';END IF;
 blocked:=false;
 BEGIN PERFORM public.keiko_offline_action(jsonb_set(req,'{payload,payments,0,amountEntered}','30'),id);EXCEPTION WHEN unique_violation THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'ID reutilizado';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT (payload#>>'{ingredients,0,stock}')::numeric FROM public.keiko_app_state WHERE id='primary')<>9.8 THEN RAISE EXCEPTION 'Descuento de stock incorrecto';END IF;
 RAISE NOTICE 'PASS: cobro enviado, pérdida de respuesta, versión y recibo único';
END $$;
ROLLBACK;
