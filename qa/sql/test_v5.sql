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
