-- QA only. Recheck original identity, shift, order version, and current permissions atomically.
CREATE OR REPLACE FUNCTION public.keiko_offline_action(p_data jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid:=auth.uid(); p public.profiles%ROWTYPE; st jsonb; b text; j jsonb; captured timestamptz;
 action text; arg jsonb; expected jsonb; rowitem jsonb; prior jsonb; receipt jsonb;
 rev bigint; fin jsonb; fname text; emp jsonb; check_rows jsonb; target_id text; cash_shift jsonb;
 now_day date:=(now() AT TIME ZONE 'America/Caracas')::date;
BEGIN
 IF u IS NULL OR p_request_id IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR p_data->>'userId' IS DISTINCT FROM u::text THEN RAISE EXCEPTION 'Identidad inválida' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=u AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perfil inactivo' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Estado central no encontrado'; END IF;
 SELECT r.result INTO prior FROM keiko_private.operation_receipts r WHERE r.request_id=p_request_id AND r.actor_id=u AND r.action='offline_action';
 IF FOUND THEN
  IF prior->'request' IS DISTINCT FROM p_data THEN RAISE EXCEPTION 'Identificador reutilizado' USING ERRCODE='23505'; END IF;
  RETURN prior-'request';
 END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts r WHERE r.request_id=p_request_id) THEN RAISE EXCEPTION 'Identificador reutilizado' USING ERRCODE='23505'; END IF;
 PERFORM keiko_private.offline_review_guard(p_request_id,'offline_action',p_data);
 action:=p_data->>'operation';arg:=p_data->'payload';expected:=p_data->'expected';b:=p_data->>'branchId';j:=keiko_private.jornada_actual(u);
 IF b IS NULL OR j->>'branchId' IS DISTINCT FROM b OR j->>'day' IS DISTINCT FROM now_day::text OR p_data->>'workDay' IS DISTINCT FROM now_day::text OR arg->>'branchId' IS DISTINCT FROM b OR jsonb_typeof(arg) IS DISTINCT FROM 'object' OR jsonb_typeof(expected) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Jornada o sede cambió; requiere revisión' USING ERRCODE='42501';END IF;
 captured:=(p_data->>'capturedAt')::timestamptz;
 IF captured IS NULL OR captured>now()+interval '2 minutes' OR (captured AT TIME ZONE 'America/Caracas')::date<>now_day THEN RAISE EXCEPTION 'Fecha requiere revisión';END IF;
 IF action IN ('finance_expense_create','finance_expense_pay','finance_advance_create','finance_payroll_pay') THEN
  fname:=substring(action from 9);fin:=arg->'financeData';
  IF jsonb_typeof(fin) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Datos financieros inválidos';END IF;
  IF fname='expense_create' THEN
   IF (fin->>'paid')::numeric IS NULL OR (fin->>'paid')::numeric<0 OR ((fin->>'paid')::numeric>0 AND coalesce(fin->>'method','') NOT IN ('Efectivo Bs','Efectivo USD')) THEN RAISE EXCEPTION 'Pago no verificable';END IF;
   IF nullif(btrim(fin->>'invoice'),'') IS NOT NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'expenses','[]')) x WHERE lower(btrim(x->>'invoice'))=lower(btrim(fin->>'invoice')) AND x->>'supplierId' IS NOT DISTINCT FROM fin->>'supplierId') THEN RAISE EXCEPTION 'Factura posiblemente duplicada';END IF;
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',r->>'ingredientId','unit',i->>'unit') ORDER BY ord),'[]') INTO check_rows FROM jsonb_array_elements(coalesce(fin->'inventoryReceipts','[]')) WITH ORDINALITY a(r,ord) JOIN LATERAL (SELECT x AS i FROM jsonb_array_elements(st->'ingredients') x WHERE x->>'id'=r->>'ingredientId') z ON true WHERE nullif(r->>'ingredientId','') IS NOT NULL;
   IF check_rows IS DISTINCT FROM expected->'ingredients' OR jsonb_array_length(check_rows)<>(SELECT count(*) FROM jsonb_array_elements(coalesce(fin->'inventoryReceipts','[]')) r WHERE nullif(r->>'ingredientId','') IS NOT NULL) THEN RAISE EXCEPTION 'Ingrediente o unidad cambió';END IF;
  ELSIF fname='expense_pay' THEN
   SELECT x INTO rowitem FROM jsonb_array_elements(coalesce(st->'expenses','[]')) x WHERE x->>'id'=fin->>'expenseId';
   IF rowitem IS NULL OR coalesce(fin->>'method','') NOT IN ('Efectivo Bs','Efectivo USD') OR rowitem->'balance' IS DISTINCT FROM expected->'balance' OR rowitem->>'currency' IS DISTINCT FROM expected->>'currency' THEN RAISE EXCEPTION 'Deuda o método cambió';END IF;
  ELSE
   IF fin->>'method' IS DISTINCT FROM 'Efectivo Bs' THEN RAISE EXCEPTION 'Pago requiere verificación online';END IF;
   target_id:=fin->>'employeeId';
   SELECT x INTO emp FROM jsonb_array_elements(coalesce(st->'employees','[]')) x WHERE x->>'id'=target_id AND x->>'active'='true';
   IF emp IS NULL OR jsonb_build_object('payMode',emp->'payMode','payCurrency',emp->'payCurrency','salaryCents',emp->'salaryCents','payScheduledDays',emp->'payScheduledDays','driverProfileId',emp->'driverProfileId') IS DISTINCT FROM expected->'employee' THEN RAISE EXCEPTION 'Condiciones del empleado cambiaron';END IF;
   IF fname='payroll_pay' THEN
    IF st#>'{settings,bsPerUsd}' IS DISTINCT FROM expected->'rate' THEN RAISE EXCEPTION 'Tasa cambió';END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',x->'id','balance',x->'balance') ORDER BY ord),'[]') INTO check_rows FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) WITH ORDINALITY a(x,ord) WHERE x->>'employeeId'=target_id AND x->>'currency'='VES' AND (x->>'balance')::numeric>0;
    IF check_rows IS DISTINCT FROM expected->'advances' THEN RAISE EXCEPTION 'Adelantos cambiaron';END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',x->'id','totalUsd',x->'totalUsd') ORDER BY ord),'[]') INTO check_rows FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]')) WITH ORDINALITY a(x,ord) WHERE x->>'employeeId'=target_id AND x->>'status'='pending';
    IF check_rows IS DISTINCT FROM expected->'purchases' THEN RAISE EXCEPTION 'Consumos cambiaron';END IF;
   END IF;
  END IF;
  IF fin->>'method' IN ('Efectivo Bs','Efectivo USD') THEN
   SELECT x INTO cash_shift FROM jsonb_array_elements(st->'sessions') x WHERE x->>'id'=expected->>'shiftId' AND x->>'branchId'=b AND x->>'openedBy'=u::text AND x->>'closedAt' IS NULL;
   IF cash_shift IS NULL OR fin->>'cashBranchId' IS DISTINCT FROM b OR captured<(cash_shift->>'openedAt')::timestamptz THEN RAISE EXCEPTION 'Caja cambió';END IF;
  ELSIF fname='expense_create' AND (fin->>'paid')::numeric=0 THEN
   fin:=fin||jsonb_build_object('method',NULL,'cashBranchId',NULL);
  ELSE RAISE EXCEPTION 'Operación requiere conexión';
  END IF;
  rev:=public.keiko_finance_write(fname,fin,rev);
  receipt:=jsonb_build_object('revision',rev,'result',jsonb_build_object('operation',fname,'status','confirmed'));
 ELSIF action='submitted_payment' THEN
  SELECT x INTO rowitem FROM jsonb_array_elements(st->'orders') x WHERE x->>'id'=arg->>'orderId' AND x->>'branchId'=b;
  IF rowitem IS NULL OR rowitem->>'status' IS DISTINCT FROM 'pending' OR rowitem->'version' IS DISTINCT FROM expected->'version' THEN RAISE EXCEPTION 'Comanda cambió: verifica el cobro antes de repetir';END IF;
  SELECT x INTO cash_shift FROM jsonb_array_elements(st->'sessions') x WHERE x->>'id'=expected->>'shiftId' AND x->>'branchId'=b AND x->>'openedBy'=u::text AND x->>'closedAt' IS NULL;
  IF cash_shift IS NULL OR captured<(cash_shift->>'openedAt')::timestamptz THEN RAISE EXCEPTION 'Caja del cobro cambió';END IF;
  IF jsonb_typeof(arg->'payments') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Pagos inválidos';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(arg->'payments') x WHERE x->>'method' IN ('Efectivo Bs','Pago móvil','Transferencia','Punto de venta')) THEN
   IF expected->>'rate' IS NULL OR keiko_private.round_bs(nullif(st#>>'{settings,bsPerUsd}','')::numeric) IS DISTINCT FROM (expected->>'rate')::numeric THEN RAISE EXCEPTION 'Tasa cambió: verifica el cobro';END IF;
  END IF;
  receipt:=public.keiko_operate('pay_order',arg,gen_random_uuid());
 ELSIF action='open_shift' THEN
  IF expected->>'noOpenShift' IS DISTINCT FROM 'true' OR EXISTS(SELECT 1 FROM jsonb_array_elements(st->'sessions') x WHERE x->>'branchId'=b AND x->>'closedAt' IS NULL) THEN RAISE EXCEPTION 'Otra caja se abrió; requiere revisión';END IF;
 ELSIF action IN ('cash_move','close_shift') THEN
  SELECT x INTO rowitem FROM jsonb_array_elements(st->'sessions') x WHERE x->>'id'=arg->>'sessionId' AND x->>'branchId'=b AND x->>'openedBy'=u::text AND x->>'closedAt' IS NULL;
  IF rowitem IS NULL OR rowitem->>'openedAt' IS DISTINCT FROM expected->>'openedAt' OR captured<(rowitem->>'openedAt')::timestamptz THEN RAISE EXCEPTION 'Caja cambió; requiere revisión';END IF;
 ELSIF action='stock_move' THEN
  SELECT x INTO rowitem FROM jsonb_array_elements(st->'ingredients') x WHERE x->>'id'=arg->>'ingredientId';
  IF rowitem IS NULL OR rowitem->>'unit' IS DISTINCT FROM expected->>'unit' THEN RAISE EXCEPTION 'Ingrediente cambió';END IF;
 ELSIF action IN ('order_status','delivery_status_v5') THEN
  SELECT x INTO rowitem FROM jsonb_array_elements(st->'orders') x WHERE x->>'id'=arg->>'orderId' AND x->>'branchId'=b;
  IF rowitem IS NULL OR rowitem->>'version' IS DISTINCT FROM expected->>'version' OR rowitem->>'status' IS DISTINCT FROM expected->>'status' OR rowitem->>'deliveryStatus' IS DISTINCT FROM expected->>'deliveryStatus' THEN RAISE EXCEPTION 'Comanda cambió; requiere revisión';END IF;
  IF action='order_status' AND coalesce(arg->>'status','') NOT IN ('preparing','ready') THEN RAISE EXCEPTION 'Estado no autorizado';END IF;
  IF action='delivery_status_v5' AND rowitem->>'driverId' IS DISTINCT FROM u::text THEN RAISE EXCEPTION 'Repartidor cambió' USING ERRCODE='42501';END IF;
 ELSE RAISE EXCEPTION 'Operación no permitida sin conexión';
 END IF;
 IF receipt IS NULL THEN receipt:=public.keiko_operate(action,arg,gen_random_uuid());END IF;
 receipt:=receipt||jsonb_build_object('offlineRequestId',p_request_id,'actorId',u,'branchId',b,'capturedAt',captured);
 INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result) VALUES(p_request_id,u,'offline_action',receipt||jsonb_build_object('request',p_data));
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION public.keiko_offline_action(jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_offline_action(jsonb,uuid) TO authenticated;
