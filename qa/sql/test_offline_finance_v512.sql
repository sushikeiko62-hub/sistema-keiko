BEGIN;
UPDATE public.profiles SET permissions='["ventas","caja","gastos","vales","nomina","sucursal"]' WHERE id='00000000-0000-4000-8000-000000000002';
UPDATE public.keiko_app_state SET payload=payload||jsonb_build_object(
 'orders','[]'::jsonb,'stockMovements','[]'::jsonb,'payroll','[]'::jsonb,'employeeAdvances','[]'::jsonb,'employeePurchases','[]'::jsonb,
 'expenses','[{"id":"debt","type":"purchase","currency":"VES","total":2000,"paid":0,"balance":2000,"status":"pending","payments":[]}]'::jsonb,
 'employees','[{"id":"e","active":true,"payMode":"salary","payCurrency":"VES","salaryCents":70000,"payScheduledDays":7}]'::jsonb,
 'sessions',jsonb_build_array(jsonb_build_object('id','sa','branchId','central','openedBy','00000000-0000-4000-8000-000000000002','openedAt',now()-interval '1 hour','openingBs',7500,'openingUsd',35,'movements','[]'::jsonb))) WHERE id='primary';
SELECT set_config('keiko.qa.opened_at',(SELECT payload#>>'{sessions,0,openedAt}' FROM public.keiko_app_state WHERE id='primary'),true);
SELECT set_config('keiko.qa.rate',(SELECT payload#>>'{settings,bsPerUsd}' FROM public.keiko_app_state WHERE id='primary'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
DO $$ DECLARE base jsonb; req jsonb; x jsonb; y jsonb; blocked boolean:=false; emp jsonb:='{"payMode":"salary","payCurrency":"VES","salaryCents":70000,"payScheduledDays":7,"driverProfileId":null}'; BEGIN
 base:=jsonb_build_object('userId',auth.uid()::text,'branchId','central','workDay',(now() AT TIME ZONE 'America/Caracas')::date,'capturedAt',now());
 req:=base||'{"operation":"finance_expense_create","payload":{"branchId":"central","financeData":{"type":"purchase","currency":"VES","total":2000,"paid":0,"description":"Compra QA","invoice":"QA-512","inventoryReceipts":[{"ingredientId":"i","quantity":2,"costCents":1000}]}},"expected":{"ingredients":[{"id":"i","unit":"kg"}]}}'::jsonb;
 x:=public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000001');y:=public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000001');
 IF x IS DISTINCT FROM y THEN RAISE EXCEPTION 'Duplicación gasto';END IF;
 BEGIN PERFORM public.keiko_offline_action(req,gen_random_uuid());EXCEPTION WHEN raise_exception THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Factura duplicada no bloqueada';END IF;
 req:=base||'{"operation":"finance_expense_pay","payload":{"branchId":"central","financeData":{"expenseId":"debt","amount":1000,"method":"Efectivo Bs","cashBranchId":"central"}},"expected":{"balance":2000,"currency":"VES","shiftId":"sa"}}'::jsonb;
 PERFORM public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000002');
 blocked:=false;
 BEGIN PERFORM public.keiko_offline_action(req,gen_random_uuid());EXCEPTION WHEN raise_exception THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Deuda modificada no detectada';END IF;
 blocked:=false;
 BEGIN PERFORM public.keiko_offline_action(jsonb_set(req,'{payload,financeData,method}','"Pago móvil"'),gen_random_uuid());EXCEPTION WHEN raise_exception THEN blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'Pago electrónico no bloqueado';END IF;
 req:=base||jsonb_build_object('operation','finance_payroll_pay','payload','{"branchId":"central","financeData":{"employeeId":"e","period":"2026-S49","absentDays":0,"advanceCents":0,"expectedNet":70000,"method":"Efectivo Bs","cashBranchId":"central"}}'::jsonb,'expected',jsonb_build_object('employee',emp,'shiftId','sa','rate',current_setting('keiko.qa.rate')::numeric,'advances','[]'::jsonb,'purchases','[]'::jsonb));
 PERFORM public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000003');
 req:=base||jsonb_build_object('operation','finance_advance_create','payload','{"branchId":"central","financeData":{"employeeId":"e","amount":1000,"method":"Efectivo Bs","cashBranchId":"central","reason":"Vale QA"}}'::jsonb,'expected',jsonb_build_object('employee',emp,'shiftId','sa'));
 PERFORM public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000004');
 req:=base||jsonb_build_object('operation','close_shift','payload','{"branchId":"central","sessionId":"sa","countedBs":6780,"countedUsd":35}'::jsonb,'expected',jsonb_build_object('openedAt',current_setting('keiko.qa.opened_at')));
 PERFORM public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000005');
 req:=base||'{"operation":"open_shift","payload":{"branchId":"central","openingBs":6780,"openingUsd":35},"expected":{"noOpenShift":true}}'::jsonb;
 PERFORM public.keiko_offline_action(req,'40000000-0000-4000-8000-000000000006');
END $$;
RESET ROLE;
DO $$ DECLARE st jsonb;BEGIN
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF jsonb_array_length(st->'expenses')<>2 OR (SELECT (x->>'balance')::numeric FROM jsonb_array_elements(st->'expenses') x WHERE x->>'id'='debt')<>1000 OR (st#>>'{ingredients,0,stock}')::numeric<>12 THEN RAISE EXCEPTION 'Gasto/inventario incorrectos';END IF;
 IF jsonb_array_length(st->'payroll')<>1 OR jsonb_array_length(st->'employeeAdvances')<>1 OR (SELECT count(*) FROM jsonb_array_elements(st->'sessions') x WHERE x->>'closedAt' IS NULL)<>1 THEN RAISE EXCEPTION 'Nómina, vale o caja incorrectos';END IF;
 RAISE NOTICE 'PASS: gasto, recepción, abono, nómina, vale, apertura, cierre e idempotencia';
END $$;
ROLLBACK;
