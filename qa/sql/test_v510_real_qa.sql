-- Ejecutar únicamente en Supabase QA, dentro de una transacción que se revierte.
INSERT INTO auth.users(id,email,raw_app_meta_data,raw_user_meta_data) VALUES
('00000000-0000-4000-8000-000000051001','owner-v510@example.invalid','{}','{}'),
('00000000-0000-4000-8000-000000051002','kitchen-v510@example.invalid','{}','{}'),
('00000000-0000-4000-8000-000000051003','driver-v510@example.invalid','{}','{}'),
('00000000-0000-4000-8000-000000051004','cash-v510@example.invalid','{}','{}');
INSERT INTO public.profiles(id,username,full_name,role,branch_id,permissions,active) VALUES
('00000000-0000-4000-8000-000000051001','owner-v510@example.invalid','Owner QA','owner','central','[]',true),
('00000000-0000-4000-8000-000000051002','kitchen-v510@example.invalid','Cocina QA','kitchen','central','["cocina"]',true),
('00000000-0000-4000-8000-000000051003','driver-v510@example.invalid','Delivery QA','delivery','central','[]',true),
('00000000-0000-4000-8000-000000051004','cash-v510@example.invalid','Caja QA','cashier','central','["ventas","caja"]',true);
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object(
 'settings',jsonb_build_object('businessName','QA','activeBranchId','central','bsPerUsd',300,'bcvRateMeta',jsonb_build_object('moneda','EUR','consultadoEn',now(),'fuente','QA')),
 'branches','[{"id":"central","name":"A","active":true},{"id":"other","name":"B","active":true}]'::jsonb,
 'products','[{"id":"p","name":"Roll QA","price":10,"available":true,"recipe":[{"ingredientId":"i","quantity":0.1}]}]'::jsonb,
 'ingredients','[{"id":"i","name":"Arroz","stock":10,"unit":"kg","unitCostUsd":2}]'::jsonb,
 'orders','[{"id":"old","branchId":"other","status":"delivered","origin":"local","createdAt":"2026-12-01T00:00:00Z","items":[]},{"id":"d1","branchId":"central","status":"delivered","origin":"delivery","deliveryStatus":"delivered","driverId":"00000000-0000-4000-8000-000000051003","driverCurrency":"VES","driverFeeCents":10000,"cashUsdCents":0,"receivedCents":0,"settled":false},{"id":"d2","branchId":"central","status":"delivered","origin":"delivery","deliveryStatus":"delivered","driverId":"00000000-0000-4000-8000-000000051003","driverCurrency":"VES","driverFeeCents":10000,"cashUsdCents":0,"receivedCents":0,"settled":false}]'::jsonb,
 'sessions','[{"id":"s","branchId":"central","openingBs":10000,"openingUsd":100,"openedAt":"2026-12-01T00:00:00Z","movements":[]}]'::jsonb,
 'employees','[{"id":"e","name":"Sueldo QA","active":true,"payMode":"salary","salaryCents":1000,"payCurrency":"USD","payScheduledDays":7},{"id":"driver-emp","name":"Empleado delivery QA","active":true,"payMode":"delivery"}]'::jsonb,
 'expenses','[]'::jsonb,'suppliers','[]'::jsonb,'stockMovements','[]'::jsonb,'employeeAdvances','[]'::jsonb,'employeePurchases','[]'::jsonb,'attendance','[]'::jsonb,'payroll','[]'::jsonb,'tables','[]'::jsonb,'trips','[]'::jsonb,'fxTrades','[]'::jsonb
) WHERE id='primary';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000051001',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000051001","session_id":"00000000-0000-4000-8000-000000051011","role":"authenticated"}',true);
SELECT public.keiko_select_jornada('worker','central');
DO $$ DECLARE x jsonb; oid text; r bigint;BEGIN
 x:=public.keiko_operate('create_order','{"items":[{"productId":"p","qty":2,"note":"Sin aguacate"}],"branchId":"central","origin":"local"}',gen_random_uuid());
 oid:=x#>>'{result,id}'; IF x#>>'{result,items,0,note}' IS DISTINCT FROM 'Sin aguacate' THEN RAISE EXCEPTION 'Nota perdida';END IF;
 x:=public.keiko_operate('edit_order',jsonb_build_object('orderId',oid,'branchId','central','items','[{"productId":"p","qty":2,"note":"Salsa aparte"}]'::jsonb),gen_random_uuid());
 IF x#>>'{result,items,0,note}' IS DISTINCT FROM 'Salsa aparte' THEN RAISE EXCEPTION 'Edición de nota incorrecta';END IF;
 x:=public.keiko_operate('pay_order',jsonb_build_object('orderId',oid,'branchId','central','payments','[{"method":"Efectivo USD","amountEntered":25}]'::jsonb),gen_random_uuid());
 IF x#>>'{result,items,0,recipeSnapshot,0,name}' IS DISTINCT FROM 'Arroz' OR (x#>>'{result,payments,0,changeUsd}')::numeric IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'Receta o vuelto incorrecto';END IF;
 PERFORM public.keiko_operate('order_status',jsonb_build_object('orderId',oid,'branchId','central','status','preparing'),gen_random_uuid());
 PERFORM public.keiko_operate('order_status',jsonb_build_object('orderId',oid,'branchId','central','status','ready'),gen_random_uuid());
 PERFORM public.keiko_operate('order_status',jsonb_build_object('orderId',oid,'branchId','central','status','delivered'),gen_random_uuid());
 PERFORM set_config('keiko.qa.order',oid,true);
 PERFORM public.keiko_employee_operate('employee_link_driver','{"employeeId":"driver-emp","driverProfileId":"00000000-0000-4000-8000-000000051003","branchId":"central"}',gen_random_uuid());
 r:=(public.keiko_operator_snapshot()->>'revision')::bigint;
 PERFORM public.keiko_finance_write('expense_create','{"type":"purchase","description":"Compra múltiple","currency":"USD","total":5000,"paid":0,"inventoryReceipts":[{"ingredientId":"i","quantity":2.5,"costCents":2000},{"name":"Salmón","unit":"kg","quantity":1.25,"costCents":3000}]}',r);
 PERFORM public.keiko_finance_write('payroll_pay','{"employeeId":"e","period":"2026-S50","absentDays":0,"advanceCents":0,"method":"Pago móvil","reason":"","expectedNet":300000}',r+1);
 PERFORM public.keiko_finance_write('advance_create','{"employeeId":"driver-emp","amount":15000,"method":"Pago móvil","reason":"Vale delivery QA"}',r+2);
 BEGIN PERFORM public.keiko_operate('delivery_settle_batch_v5','{"orderIds":["d1","d2"],"branchId":"central","driverId":"00000000-0000-4000-8000-000000051003","currency":"VES","method":"Efectivo Bs","expectedAdvanceCents":0}',gen_random_uuid());RAISE EXCEPTION 'Descuento omitido';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Cambió el descuento de adelantos; revisa el corte' THEN RAISE;END IF;END;
 PERFORM public.keiko_operate('delivery_settle_batch_v5','{"orderIds":["d1","d2"],"branchId":"central","driverId":"00000000-0000-4000-8000-000000051003","currency":"VES","method":"Efectivo Bs","expectedAdvanceCents":15000}',gen_random_uuid());
END $$;
RESET ROLE;
DO $$ DECLARE s jsonb;o jsonb;BEGIN
 SELECT payload INTO s FROM public.keiko_app_state WHERE id='primary';
 SELECT x INTO o FROM jsonb_array_elements(s->'orders') x WHERE x->>'id'=current_setting('keiko.qa.order');
 IF o->>'status'<>'delivered' OR o->>'preparedBy' IS NULL OR o->>'readyBy' IS NULL OR o->>'deliveredAt' IS NULL OR o#>>'{items,0,note}'<>'Salsa aparte' THEN RAISE EXCEPTION 'Historial incompleto';END IF;
 IF (s#>>'{ingredients,0,stock}')::numeric IS DISTINCT FROM 12.3 OR (s#>>'{ingredients,1,stock}')::numeric IS DISTINCT FROM 1.25 OR jsonb_array_length(s->'expenses')<>1 OR (s#>>'{expenses,0,balance}')::numeric<>5000 OR jsonb_array_length(s#>'{expenses,0,inventoryReceipts}')<>2 THEN RAISE EXCEPTION 'Inventario o deuda incorrectos';END IF;
 IF (s#>>'{payroll,0,netBs}')::numeric IS DISTINCT FROM 3000 OR s#>>'{payroll,0,baseSalaryCurrency}'<>'USD' THEN RAISE EXCEPTION 'Conversión salarial incorrecta';END IF;
 IF (s#>>'{employeeAdvances,0,balance}')::numeric IS DISTINCT FROM 0 OR (SELECT sum((x->>'settledNetCents')::numeric) FROM jsonb_array_elements(s->'orders') x WHERE x->>'id' IN ('d1','d2')) IS DISTINCT FROM 5000 OR (SELECT sum((x->>'driverAdvanceCents')::numeric) FROM jsonb_array_elements(s->'orders') x WHERE x->>'id' IN ('d1','d2')) IS DISTINCT FROM 15000 THEN RAISE EXCEPTION 'Liquidación de delivery incorrecta';END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000051002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000051002","session_id":"00000000-0000-4000-8000-000000051012","role":"authenticated"}',true);
SELECT public.keiko_select_jornada('worker','central');
DO $$ DECLARE s jsonb;BEGIN
 s:=public.keiko_operator_snapshot()->'payload';
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s->'comandaHistory') x WHERE x->>'id'=current_setting('keiko.qa.order') AND x->>'status'='delivered' AND NOT(x?'payments')) OR EXISTS(SELECT 1 FROM jsonb_array_elements(s->'comandaHistory') x WHERE x->>'branchId'='other') OR EXISTS(SELECT 1 FROM jsonb_array_elements(s->'orders') x WHERE x->>'status'='delivered') THEN RAISE EXCEPTION 'Historial de cocina no aislado';END IF;
END $$;
RESET ROLE;
