-- QA only. No full-state writes for delegated finance.
CREATE OR REPLACE FUNCTION keiko_private.finance_cash_out(st jsonb,b text,method text,amount numeric,u uuid,op_id text,reason text,ts text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s jsonb; cur text; field text; balance numeric;
BEGIN
 IF amount=0 OR method NOT IN ('Efectivo Bs','Efectivo USD') THEN RETURN st; END IF;
 IF b IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(st->'branches') x WHERE x->>'id'=b AND x->>'active'='true') THEN RAISE EXCEPTION 'Caja de sede inválida'; END IF;
 cur:=CASE WHEN method='Efectivo Bs' THEN 'Bs' ELSE 'USD' END;
 field:=CASE WHEN cur='Bs' THEN 'cashImpactBs' ELSE 'cashImpactUsd' END;
 SELECT x INTO s FROM jsonb_array_elements(coalesce(st->'sessions','[]')) x WHERE x->>'branchId'=b AND x->>'closedAt' IS NULL LIMIT 1;
 IF s IS NULL THEN RAISE EXCEPTION 'Caja abierta requerida'; END IF;
 balance:=coalesce((s->>CASE WHEN cur='Bs' THEN 'openingBs' ELSE 'openingUsd' END)::numeric,0)
 +coalesce((SELECT sum(coalesce((p->>field)::numeric,0)) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o CROSS JOIN LATERAL jsonb_array_elements(coalesce(o->'payments','[]')) p WHERE o->>'branchId'=b AND o->>'paidAt'>=s->>'openedAt'),0)
 +coalesce((SELECT sum(CASE WHEN m->>'type'='in' THEN 1 ELSE -1 END*(m->>'amount')::numeric) FROM jsonb_array_elements(coalesce(s->'movements','[]')) m WHERE m->>'currency'=cur),0);
 IF round(balance*100)<amount THEN RAISE EXCEPTION 'Efectivo insuficiente'; END IF;
 s:=jsonb_set(s,'{movements}',coalesce(s->'movements','[]')||jsonb_build_array(jsonb_build_object('id',op_id,'date',ts,'type','out','currency',cur,'amount',amount/100,'reason',reason,'by',u::text)),true);
 RETURN jsonb_set(st,'{sessions}',(SELECT jsonb_agg(CASE WHEN x->>'id'=s->>'id' THEN s ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'sessions') WITH ORDINALITY a(x,ord)),true);
END $$;
REVOKE ALL ON FUNCTION keiko_private.finance_cash_out(jsonb,text,text,numeric,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.keiko_finance_write(p_action text,p_data jsonb,p_expected_revision bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); p public.profiles%ROWTYPE; st jsonb; rev bigint; b text; id text:=gen_random_uuid()::text; ts text:=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); e jsonb; rec jsonb; a jsonb; v_id text; cur text; method text; amount numeric; total numeric; paid numeric; qty numeric; ing text; salary numeric; scheduled int; absent int; deduction numeric; consumption numeric; advance_amt numeric; pending numeric; remaining numeric; take_amt numeric; net numeric; rate numeric; period text; purchase_ids jsonb; advance_ids jsonb:='[]'; updated_advances jsonb:='[]'; reason text; needed text;
BEGIN
 SELECT * INTO p FROM public.profiles pr WHERE pr.id=u AND pr.active FOR SHARE;
 IF NOT FOUND OR p.role='delivery' THEN RAISE EXCEPTION 'Cuenta no autorizada' USING ERRCODE='42501'; END IF;
 needed:=CASE WHEN p_action IN ('supplier_create','expense_create','expense_pay') THEN 'gastos' WHEN p_action='advance_create' THEN 'vales' WHEN p_action IN ('salary_save','payroll_pay') THEN 'nomina' ELSE NULL END;
 IF needed IS NULL OR (p.role<>'owner' AND NOT coalesce(p.permissions ? needed OR (needed='nomina' AND p.permissions ? 'empleados'),false)) THEN RAISE EXCEPTION 'Permiso no asignado' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>20000 THEN RAISE EXCEPTION 'Datos inválidos'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state app WHERE app.id='primary' FOR UPDATE;
 IF NOT FOUND OR rev IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'Conflicto de edición: actualiza antes de guardar' USING ERRCODE='40001'; END IF;
 b:=nullif(p_data->>'cashBranchId','');
 method:=p_data->>'method';
 IF p_action='supplier_create' THEN
  IF length(btrim(coalesce(p_data->>'name',''))) NOT BETWEEN 2 AND 200 OR length(coalesce(p_data->>'rif',''))>80 OR length(coalesce(p_data->>'phone',''))>80 THEN RAISE EXCEPTION 'Proveedor inválido'; END IF;
  st:=jsonb_set(st,'{suppliers}',coalesce(st->'suppliers','[]')||jsonb_build_array(jsonb_build_object('id',id,'name',btrim(p_data->>'name'),'rif',coalesce(p_data->>'rif',''),'phone',coalesce(p_data->>'phone',''),'active',true,'by',u::text)),true);
 ELSIF p_action IN ('expense_create','expense_pay') THEN
  IF p_action='expense_create' THEN
   total:=(p_data->>'total')::numeric; paid:=(p_data->>'paid')::numeric; amount:=paid; cur:=p_data->>'currency';
   IF total IS NULL OR paid IS NULL OR total NOT BETWEEN 1 AND 9000000000000 OR paid NOT BETWEEN 0 AND total OR total<>trunc(total) OR paid<>trunc(paid) OR cur IS NULL OR cur NOT IN ('USD','VES') OR coalesce(p_data->>'type','') NOT IN ('supplier','purchase','other') OR length(btrim(coalesce(p_data->>'description',''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Gasto inválido'; END IF;
   IF (p_data->>'type'='supplier' OR p_data->>'supplierId' IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'suppliers','[]')) s WHERE s->>'id'=p_data->>'supplierId' AND s->>'active'='true') THEN RAISE EXCEPTION 'Proveedor inválido'; END IF;
   rec:=jsonb_build_object('id',id,'at',ts,'scope','shared','branchId',NULL,'type',p_data->'type','supplierId',p_data->'supplierId','description',btrim(p_data->>'description'),'invoice',left(coalesce(p_data->>'invoice',''),200),'dueDate',left(coalesce(p_data->>'dueDate',''),10),'currency',cur,'total',total,'paid',paid,'balance',total-paid,'status',CASE WHEN paid=total THEN 'paid' WHEN paid>0 THEN 'partial' ELSE 'pending' END,'method',method,'by',u::text,'payments','[]'::jsonb);
   IF jsonb_typeof(p_data->'inventoryReceipt')='object' THEN
    ing:=p_data#>>'{inventoryReceipt,ingredientId}';qty:=(p_data#>>'{inventoryReceipt,quantity}')::numeric;
    IF qty IS NULL OR qty<=0 OR qty>100000000 OR qty<>round(qty,4) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(st->'ingredients') x WHERE x->>'id'=ing) THEN RAISE EXCEPTION 'Entrada de inventario inválida'; END IF;
    st:=jsonb_set(st,'{ingredients}',(SELECT jsonb_agg(CASE WHEN x->>'id'=ing THEN jsonb_set(x,'{stock}',to_jsonb(round(coalesce((x->>'stock')::numeric,0)+qty,4)),true) ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'ingredients') WITH ORDINALITY a(x,ord)),true);
    st:=jsonb_set(st,'{stockMovements}',jsonb_build_array(jsonb_build_object('id','expense-stock-'||id,'ingredientId',ing,'qty',qty,'type','entrada','reason','Compra '||id,'expenseId',id,'branchId',NULL,'at',ts,'by',u::text))||coalesce(st->'stockMovements','[]'),true);
    rec:=rec||jsonb_build_object('inventoryReceipt',p_data->'inventoryReceipt');
   END IF;
  ELSE
   SELECT x INTO rec FROM jsonb_array_elements(coalesce(st->'expenses','[]')) x WHERE x->>'id'=p_data->>'expenseId';
   amount:=(p_data->>'amount')::numeric;
   IF rec IS NULL OR amount IS NULL OR amount<>trunc(amount) OR amount NOT BETWEEN 1 AND (rec->>'balance')::numeric THEN RAISE EXCEPTION 'Abono inválido'; END IF;
   cur:=rec->>'currency';paid:=(rec->>'paid')::numeric+amount;total:=(rec->>'total')::numeric;
   rec:=rec||jsonb_build_object('paid',paid,'balance',total-paid,'status',CASE WHEN total=paid THEN 'paid' ELSE 'partial' END);
  END IF;
  IF amount>0 THEN
   IF method IS NULL OR method NOT IN ('Efectivo Bs','Efectivo USD','Pago móvil','Punto de venta','Transferencia','Zelle','Zinli') OR (method IN ('Efectivo USD','Zelle','Zinli') AND cur<>'USD') OR (method IN ('Efectivo Bs','Pago móvil','Punto de venta') AND cur<>'VES') THEN RAISE EXCEPTION 'Método incompatible'; END IF;
   IF method IN ('Efectivo Bs','Efectivo USD') AND p.role<>'owner' AND b IS DISTINCT FROM coalesce(nullif(p.branch_id,''),'central') THEN RAISE EXCEPTION 'Caja de otra sede no autorizada' USING ERRCODE='42501'; END IF;
   st:=keiko_private.finance_cash_out(st,b,method,amount,u,id||'-payment','Pago de gasto '||(rec->>'id'),ts);
   rec:=jsonb_set(rec,'{payments}',coalesce(rec->'payments','[]')||jsonb_build_array(jsonb_build_object('id',id||'-payment','amount',amount,'method',method,'at',ts,'by',u::text,'cashBranchId',CASE WHEN method IN ('Efectivo Bs','Efectivo USD') THEN b ELSE NULL END)),true);
  END IF;
  IF p_action='expense_create' THEN st:=jsonb_set(st,'{expenses}',coalesce(st->'expenses','[]')||jsonb_build_array(rec),true);
  ELSE st:=jsonb_set(st,'{expenses}',(SELECT jsonb_agg(CASE WHEN x->>'id'=rec->>'id' THEN rec ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'expenses') WITH ORDINALITY a(x,ord)),true); END IF;
 ELSE
  v_id:=p_data->>'employeeId';
  SELECT x INTO e FROM jsonb_array_elements(coalesce(st->'employees','[]')) x WHERE x->>'id'=v_id AND x->>'active'='true';
  b:=coalesce(e->>'branchId','central');
  IF e IS NULL OR (p.role<>'owner' AND b IS DISTINCT FROM coalesce(nullif(p.branch_id,''),'central')) THEN RAISE EXCEPTION 'Empleado no autorizado' USING ERRCODE='42501'; END IF;
  IF p_action='salary_save' THEN
   IF p_data->>'mode'='delivery' THEN e:=e||jsonb_build_object('payMode','delivery','salaryCents',NULL,'payPeriodDays',NULL,'payCurrency',NULL,'salaryBs',0);
   ELSIF p_data->>'mode'='salary' THEN
    salary:=(p_data->>'salaryCents')::numeric;scheduled:=(p_data->>'scheduledDays')::int;
    IF salary IS NULL OR salary<>trunc(salary) OR salary NOT BETWEEN 1 AND 9000000000000 OR scheduled IS NULL OR scheduled NOT BETWEEN 1 AND 7 THEN RAISE EXCEPTION 'Salario o días inválidos'; END IF;
    e:=e||jsonb_build_object('payMode','salary','salaryCents',salary,'salaryBs',salary/100,'payPeriodDays',7,'payScheduledDays',scheduled,'payCurrency','VES');
   ELSE RAISE EXCEPTION 'Modalidad inválida'; END IF;
   st:=jsonb_set(st,'{employees}',(SELECT jsonb_agg(CASE WHEN x->>'id'=v_id THEN e ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'employees') WITH ORDINALITY a(x,ord)),true);
  ELSE
   IF e->>'payMode' IS DISTINCT FROM 'salary' OR method IS NULL OR method NOT IN ('Efectivo Bs','Pago móvil','Transferencia','Punto de venta') THEN RAISE EXCEPTION 'Modalidad o método inválido'; END IF;
   reason:=btrim(coalesce(p_data->>'reason',''));
   IF p_action='advance_create' THEN
    amount:=(p_data->>'amount')::numeric;
    IF amount IS NULL OR amount<>trunc(amount) OR amount NOT BETWEEN 1 AND 9000000000000 OR length(reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Adelanto inválido'; END IF;
    st:=keiko_private.finance_cash_out(st,b,method,amount,u,id,'Adelanto '||v_id,ts);
    st:=jsonb_set(st,'{employeeAdvances}',coalesce(st->'employeeAdvances','[]')||jsonb_build_array(jsonb_build_object('id',id,'at',ts,'employeeId',v_id,'branchId',b,'currency','VES','amount',amount,'balance',amount,'method',method,'reason',reason,'by',u::text)),true);
   ELSE
    period:=p_data->>'period';salary:=(e->>'salaryCents')::numeric;scheduled:=(e->>'payScheduledDays')::int;absent:=(p_data->>'absentDays')::int;advance_amt:=(p_data->>'advanceCents')::numeric;
    IF period IS NULL OR period !~ '^\d{4}-S(0[1-9]|[1-4][0-9]|5[0-3])$' OR salary IS NULL OR salary<=0 OR scheduled IS NULL OR scheduled NOT BETWEEN 1 AND 7 OR absent IS NULL OR absent NOT BETWEEN 0 AND scheduled OR (absent>0 AND length(reason) NOT BETWEEN 3 AND 500) OR advance_amt IS NULL OR advance_amt<>trunc(advance_amt) OR advance_amt<0 THEN RAISE EXCEPTION 'Datos de nómina inválidos'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'payroll','[]')) x WHERE x->>'employeeId'=v_id AND x->>'period'=period) THEN RAISE EXCEPTION 'Nómina ya liquidada'; END IF;
    SELECT coalesce(jsonb_agg(x->>'id'),'[]'),coalesce(sum((x->>'totalUsd')::numeric),0) INTO purchase_ids,consumption FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]')) x WHERE x->>'employeeId'=v_id AND coalesce(x->>'branchId','central')=b AND x->>'status'='pending';
    rate:=(st#>>'{settings,bsPerUsd}')::numeric;
    IF jsonb_array_length(purchase_ids)>0 AND (rate IS NULL OR rate<=0 OR st#>>'{settings,bcvRateMeta,moneda}' IS DISTINCT FROM 'EUR' OR coalesce(st#>>'{settings,bcvRateMeta,consultadoEn}','')='') THEN RAISE EXCEPTION 'Tasa euro BCV no verificada'; END IF;
    consumption:=round(consumption*coalesce(rate,0)*100);
    SELECT coalesce(sum((x->>'balance')::numeric),0) INTO pending FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) x WHERE x->>'employeeId'=v_id AND x->>'branchId'=b AND x->>'currency'='VES' AND (x->>'balance')::numeric>0;
    deduction:=round(salary*absent/scheduled);net:=salary-deduction-consumption-advance_amt;
    IF advance_amt>pending OR net<0 OR net IS DISTINCT FROM (p_data->>'expectedNet')::numeric THEN RAISE EXCEPTION 'Cambió el neto o descuento inválido'; END IF;
    st:=keiko_private.finance_cash_out(st,b,method,net,u,id,'Nómina '||period,ts);
    remaining:=advance_amt;
    FOR a IN SELECT x FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) x ORDER BY x->>'at',x->>'id' LOOP
     IF remaining>0 AND a->>'employeeId'=v_id AND a->>'branchId'=b AND a->>'currency'='VES' AND (a->>'balance')::numeric>0 THEN
      take_amt:=least(remaining,(a->>'balance')::numeric);remaining:=remaining-take_amt;advance_ids:=advance_ids||jsonb_build_array(jsonb_build_object('id',a->>'id','amount',take_amt));a:=jsonb_set(a,'{balance}',to_jsonb((a->>'balance')::numeric-take_amt),true);
     END IF;
     updated_advances:=updated_advances||jsonb_build_array(a);
    END LOOP;
    st:=jsonb_set(st,'{employeeAdvances}',updated_advances,true);
    st:=jsonb_set(st,'{employeePurchases}',coalesce((SELECT jsonb_agg(CASE WHEN purchase_ids ? (x->>'id') THEN x||'{"status":"deducted"}'::jsonb ELSE x END ORDER BY ord) FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]')) WITH ORDINALITY a(x,ord)),'[]'),true);
    rec:=jsonb_build_object('id',id,'employeeId',v_id,'branchId',b,'period',period,'at',ts,'by',u::text,'salaryBs',salary/100,'netBs',net/100,'deductionBs',(salary-net)/100,'absenceDeductionBs',deduction/100,'consumptionDeductionBs',consumption/100,'advanceDeductionBs',advance_amt/100,'absentDays',absent,'scheduledDays',scheduled,'absenceReason',reason,'purchaseIds',purchase_ids,'advanceIds',advance_ids,'rate',rate,'method',method);
    st:=jsonb_set(st,'{payroll}',jsonb_build_array(rec)||coalesce(st->'payroll','[]'),true);
   END IF;
  END IF;
 END IF;
 IF octet_length(st::text)>2097152 THEN RAISE EXCEPTION 'Estado demasiado grande'; END IF;
 UPDATE public.keiko_app_state app SET payload=st,revision=app.revision+1,updated_at=now(),updated_by=u WHERE app.id='primary' RETURNING app.revision INTO rev;
 RETURN rev;
END $$;
REVOKE ALL ON FUNCTION public.keiko_finance_write(text,jsonb,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_finance_write(text,jsonb,bigint) TO authenticated;
