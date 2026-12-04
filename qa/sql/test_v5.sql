-- Ejecutar exclusivamente en PostgreSQL efímero con fixture_v5.sql.
DO $test$
DECLARE r jsonb; st jsonb; caught boolean;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 caught:=false;
 BEGIN PERFORM public.keiko_operate('set_discount_v5','{"orderId":"d1","version":1,"percent":100}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: cajero sin permiso autorizó descuento'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 PERFORM public.keiko_operate('set_discount_v5','{"orderId":"d1","version":1,"percent":100}',gen_random_uuid());
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 r:=public.keiko_operate('pay_order','{"orderId":"d1","payments":[]}',gen_random_uuid());
 IF r#>>'{result,status}'<>'approved' OR r#>>'{result,payMethod}'<>'Cortesía autorizada' THEN RAISE EXCEPTION 'FAIL: cortesía'; END IF;
 r:=public.keiko_operate('pay_order','{"orderId":"d2","payments":[{"method":"Zinli","amountEntered":10}]}',gen_random_uuid());
 IF r#>>'{result,payments,0,method}'<>'Zinli' OR (r#>>'{result,payments,0,cashImpactUsd}')::numeric<>0 THEN RAISE EXCEPTION 'FAIL: Zinli'; END IF;
 caught:=false;
 BEGIN PERFORM public.keiko_operate('pay_order','{"orderId":"d3","payments":[]}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: pago vacío sin cortesía'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
 caught:=false;
 BEGIN PERFORM public.keiko_operate('pay_order','{"orderId":"d3","payments":[{"method":"Zinli","amountEntered":10}]}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: perfil inactivo'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF (st#>>'{ingredients,0,stock}')::numeric<>8 THEN RAISE EXCEPTION 'FAIL: inventario o rollback'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 r:=public.keiko_employee_operate('payroll_run_v5','{"employeeId":"e","period":"2026-S49","scheduledDays":7,"absentDays":1,"absenceReason":"Falta no remunerada"}',gen_random_uuid());
 IF (r#>>'{result,netBs}')::numeric<>600 THEN RAISE EXCEPTION 'FAIL: nómina semanal'; END IF;
 caught:=false;
 BEGIN PERFORM public.keiko_employee_operate('payroll_run_v5','{"employeeId":"e","period":"2026-S49","scheduledDays":7,"absentDays":1,"absenceReason":"Falta no remunerada"}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: doble nómina'; END IF;
 RAISE NOTICE 'SQL V5: cortesía, Zinli, permisos, inventario, nómina y duplicados aprobados';
END $test$;

DO $delivery$
DECLARE r jsonb; st jsonb; caught boolean; req uuid:=gen_random_uuid();
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 caught:=false;
 BEGIN PERFORM public.keiko_operate('delivery_quote_v5','{"orderId":"delivery1","route":"normal","feeCents":200}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: recargo en ruta normal'; END IF;
 PERFORM public.keiko_operate('delivery_quote_v5','{"orderId":"delivery1","route":"extended","feeCents":200,"reason":"Fuera de zona"}',gen_random_uuid());
 r:=public.keiko_operate('pay_order','{"orderId":"delivery1","payments":[{"method":"Efectivo USD","amountEntered":12}],"collectUsdOnDelivery":true}',gen_random_uuid());
 IF (r#>>'{result,cashUsdCents}')::numeric<>1200 OR (r#>>'{result,payments,0,cashImpactUsd}')::numeric<>0 THEN RAISE EXCEPTION 'FAIL: dólares en tránsito'; END IF;
 -- Simular únicamente el estado de cocina en el fixture, no producción.
 UPDATE public.keiko_app_state SET payload=jsonb_set(payload,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'='delivery1' THEN o||'{"status":"ready"}'::jsonb ELSE o END) FROM jsonb_array_elements(payload->'orders') o)) WHERE id='primary';
 PERFORM public.keiko_operate('delivery_assign_v5','{"orderId":"delivery1","driverId":"00000000-0000-4000-8000-000000000004","feeCents":250,"currency":"USD"}',gen_random_uuid());
 caught:=false;
 BEGIN PERFORM public.keiko_operate('delivery_reassign_v5','{"orderId":"delivery1","driverId":"00000000-0000-4000-8000-000000000005","feeCents":250,"currency":"USD"}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: reasignación sin permiso'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 PERFORM public.keiko_operate('delivery_reassign_v5','{"orderId":"delivery1","driverId":"00000000-0000-4000-8000-000000000005","feeCents":300,"currency":"USD"}',gen_random_uuid());
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
 r:=public.keiko_operator_snapshot();
 IF jsonb_array_length(r#>'{payload,orders}')<>0 THEN RAISE EXCEPTION 'FAIL: repartidor anterior ve pedido reasignado'; END IF;
 caught:=false;
 BEGIN PERFORM public.keiko_operate('delivery_status_v5','{"orderId":"delivery1","status":"delivered"}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: repartidor ajeno confirmó entrega'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
 r:=public.keiko_operator_snapshot();
 IF jsonb_array_length(r#>'{payload,orders}')<>1 THEN RAISE EXCEPTION 'FAIL: snapshot privado'; END IF;
 PERFORM public.keiko_operate('delivery_status_v5','{"orderId":"delivery1","status":"on_way"}',gen_random_uuid());
 PERFORM public.keiko_operate('delivery_status_v5','{"orderId":"delivery1","status":"delivered"}',gen_random_uuid());
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 caught:=false;
 BEGIN PERFORM public.keiko_operate('delivery_settle_v5','{"orderId":"delivery1","method":"Efectivo USD"}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: liquidación antes de recibir USD'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 PERFORM public.keiko_operate('delivery_receive_v5','{"orderId":"delivery1","amountCents":500}',req);
 PERFORM public.keiko_operate('delivery_receive_v5','{"orderId":"delivery1","amountCents":500}',req);
 PERFORM public.keiko_operate('delivery_receive_v5','{"orderId":"delivery1","amountCents":700}',gen_random_uuid());
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 r:=public.keiko_operate('delivery_settle_v5','{"orderId":"delivery1","method":"Efectivo USD"}',gen_random_uuid());
 IF r#>>'{result,settled}'<>'true' THEN RAISE EXCEPTION 'FAIL: liquidación'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF jsonb_array_length(st#>'{sessions,0,movements}')<>3 THEN RAISE EXCEPTION 'FAIL: movimientos duplicados'; END IF;
 caught:=false;
 BEGIN PERFORM public.keiko_operate('delivery_settle_v5','{"orderId":"delivery1","method":"Efectivo USD"}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: doble liquidación'; END IF;
 RAISE NOTICE 'SQL delivery: rutas, tarifa, snapshot, reasignación, recepción idempotente y liquidación aprobados';
END $delivery$;

DO $batch$
DECLARE r jsonb; caught boolean; st jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 UPDATE public.keiko_app_state SET payload=jsonb_set(payload,'{orders}',payload->'orders'||'[
 {"id":"batch-a","branchId":"central","origin":"delivery","status":"delivered","deliveryStatus":"delivered","driverId":"00000000-0000-4000-8000-000000000005","driverCurrency":"USD","driverFeeCents":200,"cashUsdCents":0,"receivedCents":0},
 {"id":"batch-b","branchId":"central","origin":"delivery","status":"delivered","deliveryStatus":"delivered","driverId":"00000000-0000-4000-8000-000000000005","driverCurrency":"USD","driverFeeCents":300,"cashUsdCents":1000,"receivedCents":0}]'::jsonb) WHERE id='primary';
 caught:=false;
 BEGIN PERFORM public.keiko_operate('delivery_settle_batch_v5','{"orderIds":["batch-a","batch-b"],"driverId":"00000000-0000-4000-8000-000000000005","currency":"USD","method":"Zinli"}',gen_random_uuid()); EXCEPTION WHEN OTHERS THEN caught:=true; END;
 IF NOT caught THEN RAISE EXCEPTION 'FAIL: grupo con deuda'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(st->'orders') o WHERE o->>'id'='batch-a' AND o->>'settled'='true') THEN RAISE EXCEPTION 'FAIL: liquidación parcial no atómica'; END IF;
 UPDATE public.keiko_app_state SET payload=jsonb_set(payload,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'='batch-b' THEN o||'{"receivedCents":1000}'::jsonb ELSE o END) FROM jsonb_array_elements(payload->'orders') o)) WHERE id='primary';
 r:=public.keiko_operate('delivery_settle_batch_v5','{"orderIds":["batch-a","batch-b"],"driverId":"00000000-0000-4000-8000-000000000005","currency":"USD","method":"Zinli"}',gen_random_uuid());
 IF jsonb_array_length(r#>'{result,orders}')<>2 THEN RAISE EXCEPTION 'FAIL: liquidación agrupada'; END IF;
 RAISE NOTICE 'SQL grupo: liquidación atómica y rollback aprobados';
END $batch$;
