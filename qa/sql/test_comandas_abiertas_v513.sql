
-- Pruebas aisladas; no ejecutar contra la base productiva.
BEGIN;
INSERT INTO public.profiles VALUES ('00000000-0000-4000-8000-000000000007','kitchen',true,'["cocina"]','central','Cocina QA');
INSERT INTO keiko_private.work_jornadas VALUES ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000017','worker','central',(now() AT TIME ZONE 'America/Caracas')::date);
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object('orders','[]'::jsonb,
 'tables','[{"id":"t1","name":"Mesa 1","active":true,"branchId":"central","qrToken":"50000000-0000-4000-8000-000000000001"}]'::jsonb,
 'stockMovements','[]'::jsonb) WHERE id='primary';
SET LOCAL ROLE anon;
DO $$ DECLARE a jsonb; b jsonb; c jsonb; BEGIN
 a:=public.keiko_public_submit_service('50000000-0000-4000-8000-000000000001','[{"productId":"p","qty":1,"note":"Sin camarones"},{"productId":"p","qty":1,"note":"Sin picante"}]','50000000-0000-4000-8000-000000000002');
 b:=public.keiko_public_submit_service('50000000-0000-4000-8000-000000000001','[{"productId":"p","qty":1}]','50000000-0000-4000-8000-000000000002');
 IF a IS DISTINCT FROM b OR a?'items' THEN RAISE EXCEPTION 'Recibo QR no idempotente o devuelve datos ajenos'; END IF;
 c:=public.keiko_public_submit_service('50000000-0000-4000-8000-000000000001','[{"productId":"p","qty":1,"note":"Para llevar"}]','50000000-0000-4000-8000-000000000003');
 IF a->>'id' IS DISTINCT FROM c->>'id' OR a->>'batchId'=c->>'batchId' THEN RAISE EXCEPTION 'No acumuló en una cuenta'; END IF;
 PERFORM set_config('keiko.qa.service',a->>'id',true);
 PERFORM set_config('keiko.qa.batch1',a->>'batchId',true);
 PERFORM set_config('keiko.qa.batch2',c->>'batchId',true);
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000006","session_id":"00000000-0000-4000-8000-000000000016"}',true);
DO $$ DECLARE b text; blocked boolean; BEGIN
 FOREACH b IN ARRAY ARRAY['central','other'] LOOP
  blocked:=false;
  BEGIN
   PERFORM public.keiko_operate('service_add',jsonb_build_object('orderId',current_setting('keiko.qa.service'),'branchId',b,'items','[{"productId":"p","qty":1}]'::jsonb),gen_random_uuid());
  EXCEPTION WHEN raise_exception OR insufficient_privilege THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Otra sede pudo modificar una cuenta ajena'; END IF;
 END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$ DECLARE o jsonb; oid text:=current_setting('keiko.qa.service'); blocked boolean:=false; BEGIN
 BEGIN PERFORM public.keiko_operate('pay_order',jsonb_build_object('orderId',oid,'branchId','central','version',2,'payments','[{"method":"Efectivo USD","amountEntered":30}]'::jsonb),gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Cobro antes de entrega'; END IF;
 o:=public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',current_setting('keiko.qa.batch1'),'status','approved'),gen_random_uuid())->'result';
 IF o->>'paidAt' IS NOT NULL OR o->>'status'<>'pending' OR o#>>'{items,0,note}'<>'Sin camarones' OR o#>>'{items,1,note}'<>'Sin picante' OR o#>>'{serviceBatches,1,status}'<>'pending' THEN RAISE EXCEPTION 'Tanda o notas incorrectas'; END IF;
 PERFORM public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',current_setting('keiko.qa.batch2'),'status','approved'),gen_random_uuid());
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000007","session_id":"00000000-0000-4000-8000-000000000017"}',true);
DO $$ DECLARE bid text; BEGIN
 FOREACH bid IN ARRAY ARRAY[current_setting('keiko.qa.batch1'),current_setting('keiko.qa.batch2')] LOOP
  PERFORM public.keiko_operate('service_status',jsonb_build_object('orderId',current_setting('keiko.qa.service'),'branchId','central','batchId',bid,'status','preparing'),gen_random_uuid());
  PERFORM public.keiko_operate('service_status',jsonb_build_object('orderId',current_setting('keiko.qa.service'),'branchId','central','batchId',bid,'status','ready'),gen_random_uuid());
 END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$ DECLARE bid text; o jsonb; oid text:=current_setting('keiko.qa.service'); req jsonb; id uuid:=gen_random_uuid(); add_id uuid:=gen_random_uuid(); result jsonb; blocked boolean; BEGIN
 FOREACH bid IN ARRAY ARRAY[current_setting('keiko.qa.batch1'),current_setting('keiko.qa.batch2')] LOOP
  o:=public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',bid,'status','delivered'),gen_random_uuid())->'result';
 END LOOP;
 IF o->>'status'<>'pending' OR o->>'paidAt' IS NOT NULL THEN RAISE EXCEPTION 'Cuenta cerrada antes del cobro'; END IF;
 -- La caja agrega una nueva ronda después de entregar las dos anteriores.
 req:=jsonb_build_object('orderId',oid,'branchId','central','items','[{"productId":"p","qty":1,"note":"Extra para llevar","price":1}]'::jsonb);
 result:=public.keiko_operate('service_add',req,add_id);
 IF result IS DISTINCT FROM public.keiko_operate('service_add',req,add_id) THEN RAISE EXCEPTION 'Adición de caja no idempotente'; END IF;
 o:=result->'result';
 IF jsonb_array_length(o->'serviceBatches')<>3 OR o#>>'{serviceBatches,0,status}'<>'delivered' OR o#>>'{serviceBatches,1,status}'<>'delivered' OR (o#>>'{items,3,price}')::numeric<>10 THEN RAISE EXCEPTION 'Tanda adicional sobrescribe estados o confía precio'; END IF;
 bid:=o#>>'{serviceBatches,2,id}';
 PERFORM public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',bid,'status','approved'),gen_random_uuid());
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',true);
 PERFORM set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000007","session_id":"00000000-0000-4000-8000-000000000017"}',true);
 PERFORM public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',bid,'status','preparing'),gen_random_uuid());
 PERFORM public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',bid,'status','ready'),gen_random_uuid());
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 PERFORM set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
 o:=public.keiko_operate('service_status',jsonb_build_object('orderId',oid,'branchId','central','batchId',bid,'status','delivered'),gen_random_uuid())->'result';
 req:=jsonb_build_object('orderId',oid,'branchId','central','version',o->'version','payments','[{"method":"Efectivo USD","amountEntered":35},{"method":"Zelle","amountEntered":10}]'::jsonb);
 blocked:=false;
 BEGIN PERFORM public.keiko_operate('pay_order',jsonb_set(req,'{version}','1'),gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Cobro con versión anterior'; END IF;
 result:=public.keiko_operate('pay_order',req,id);
 IF result#>>'{result,status}'<>'delivered' OR result#>>'{result,paidAt}' IS NULL OR result#>>'{result,payMethod}'<>'Mixto' OR (result#>>'{result,payments,0,changeUsd}')::numeric<>5 OR result IS DISTINCT FROM public.keiko_operate('pay_order',req,id) THEN RAISE EXCEPTION 'Cobro final mixto o idempotencia incorrectos'; END IF;
 blocked:=false;
 BEGIN PERFORM public.keiko_operate('pay_order',req,gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Segundo cobro con recibo distinto'; END IF;
 result:=public.keiko_operate('close_shift','{"sessionId":"sa","branchId":"central","countedBs":750,"countedUsd":65}'::jsonb,gen_random_uuid())->'result';
 IF (result->>'expectedUsd')::numeric<>65 OR (result->>'expectedBs')::numeric<>750 THEN RAISE EXCEPTION 'Conciliación de caja incorrecta'; END IF;
 blocked:=false;
 BEGIN PERFORM public.keiko_operate('service_add',jsonb_build_object('orderId',oid,'branchId','central','items','[{"productId":"p","qty":1}]'::jsonb),gen_random_uuid()); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Adición posterior al pago'; END IF;
END $$;
RESET ROLE;
DO $$ DECLARE st jsonb; BEGIN
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF (st#>>'{ingredients,0,stock}')::numeric<>9.6 OR jsonb_array_length(st->'stockMovements')<>4 OR jsonb_array_length(st->'orders')<>1 THEN RAISE EXCEPTION 'Duplicación de inventario o cuenta'; END IF;
 RAISE NOTICE 'PASS: observaciones, QR y caja idempotentes, tandas después de entrega, sedes aisladas, inventario único y conciliación de pago mixto';
END $$;
ROLLBACK;
