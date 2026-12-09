BEGIN;
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object(
 'sessions',jsonb_build_array(jsonb_build_object('id','sa','branchId','central','openedBy','00000000-0000-4000-8000-000000000002','openedAt',now()-interval '1 hour','openingBs',750,'openingUsd',35,'movements','[]'::jsonb)),
 'orders','[{"id":"k","branchId":"central","status":"approved","version":1},{"id":"d","branchId":"central","status":"ready","origin":"delivery","version":1,"driverId":"00000000-0000-4000-8000-000000000004","deliveryStatus":"assigned"}]'::jsonb) WHERE id='primary';
INSERT INTO public.profiles VALUES ('00000000-0000-4000-8000-000000000007','kitchen',true,'["cocina"]','central','QA cocina');
INSERT INTO keiko_private.work_jornadas VALUES
('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000017','worker','central',(now() AT TIME ZONE 'America/Caracas')::date),
('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000014','worker','central',(now() AT TIME ZONE 'America/Caracas')::date);
SELECT set_config('keiko.qa.opened_at',(SELECT payload#>>'{sessions,0,openedAt}' FROM public.keiko_app_state WHERE id='primary'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$ DECLARE req jsonb; x jsonb; y jsonb; blocked boolean:=false; id uuid:='20000000-0000-4000-8000-000000000001';BEGIN
 req:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now(),'operation','cash_move','payload','{"branchId":"central","sessionId":"sa","type":"out","currency":"USD","amount":5,"reason":"QA movimiento"}'::jsonb,'expected',jsonb_build_object('openedAt',current_setting('keiko.qa.opened_at')));
 x:=public.keiko_offline_action(req,id);y:=public.keiko_offline_action(req,id);
 IF x IS DISTINCT FROM y OR x->>'actorId' IS DISTINCT FROM auth.uid()::text THEN RAISE EXCEPTION 'Recibo incorrecto';END IF;
 BEGIN PERFORM public.keiko_offline_action(jsonb_set(req,'{payload,amount}','6'),id);EXCEPTION WHEN unique_violation THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Reutilización no bloqueada';END IF;
 blocked:=false;
 BEGIN PERFORM public.keiko_offline_action(jsonb_set(req,'{userId}','"00000000-0000-4000-8000-000000000001"'),gen_random_uuid());EXCEPTION WHEN insufficient_privilege THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Identidad no bloqueada';END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000007","session_id":"00000000-0000-4000-8000-000000000017"}',true);
DO $$ DECLARE req jsonb;x jsonb;blocked boolean:=false;BEGIN
 req:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now(),'operation','order_status','payload','{"branchId":"central","orderId":"k","status":"preparing"}'::jsonb,'expected','{"version":1,"status":"approved","deliveryStatus":null}'::jsonb);
 x:=public.keiko_offline_action(req,gen_random_uuid());
 IF x#>>'{result,status}' IS DISTINCT FROM 'preparing' THEN RAISE EXCEPTION 'Estado cocina incorrecto';END IF;
 BEGIN PERFORM public.keiko_offline_action(req,gen_random_uuid());EXCEPTION WHEN raise_exception THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Versión anterior no bloqueada';END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","session_id":"00000000-0000-4000-8000-000000000014"}',true);
DO $$ DECLARE req jsonb;x jsonb;BEGIN
 req:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now(),'operation','delivery_status_v5','payload','{"branchId":"central","orderId":"d","status":"delivered"}'::jsonb,'expected','{"version":1,"status":"ready","deliveryStatus":"assigned"}'::jsonb);
 x:=public.keiko_offline_action(req,gen_random_uuid());
 IF x#>>'{result,deliveryStatus}' IS DISTINCT FROM 'delivered' THEN RAISE EXCEPTION 'Entrega incorrecta';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT jsonb_array_length(payload#>'{sessions,0,movements}') FROM public.keiko_app_state WHERE id='primary')<>1 THEN RAISE EXCEPTION 'Movimiento duplicado';END IF;
 RAISE NOTICE 'PASS: movimiento de caja, recibos, identidad, cocina y delivery';
END $$;
ROLLBACK;
