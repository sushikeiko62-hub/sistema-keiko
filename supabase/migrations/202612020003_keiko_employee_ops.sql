-- Sushi Keiko: personal y consumo autorizado sin cobro a caja.
CREATE OR REPLACE FUNCTION public.keiko_employee_operate(p_action text, p_data jsonb, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid := (SELECT auth.uid()); prof public.profiles%ROWTYPE;
 st jsonb; rev bigint; branch text; v_employee jsonb; v_out jsonb;
 x jsonb; y jsonb; z jsonb; v_cart jsonb; v_require jsonb:='{}'::jsonb;
 v_record record; v_ing text; v_qty numeric; v_old numeric; v_new numeric;
 v_rate numeric; v_salary numeric; v_discount numeric; v_total numeric; v_period text;
 v_id text; v_now text := to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_rows jsonb; v_receipt jsonb; v_result jsonb;
BEGIN
 IF u IS NULL OR p_request_id IS NULL OR jsonb_typeof(p_data)<>'object' THEN RAISE EXCEPTION 'Sesión o solicitud inválida' USING ERRCODE='42501'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=u AND active;
 IF NOT FOUND OR prof.role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'Requiere dueño o administrador' USING ERRCODE='42501'; END IF;
 IF prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? CASE WHEN p_action='employee_purchase' THEN 'consumos' ELSE 'empleados' END) THEN
   RAISE EXCEPTION 'Sin permiso para personal' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nube sin inicializar'; END IF;
 SELECT result INTO v_receipt FROM keiko_private.operation_receipts WHERE request_id=p_request_id AND actor_id=u AND action=p_action;
 IF FOUND THEN RETURN v_receipt; END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts WHERE request_id=p_request_id) THEN RAISE EXCEPTION 'Identificador duplicado'; END IF;
 branch:=CASE WHEN prof.role='owner' THEN coalesce(nullif(p_data->>'branchId',''),st #>> '{settings,activeBranchId}','central') ELSE coalesce(nullif(prof.branch_id,''),'central') END;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'branches','[]'::jsonb)) b WHERE b->>'id'=branch AND b->>'active'='true') THEN RAISE EXCEPTION 'Sucursal inválida'; END IF;
 IF p_action='employee_register' THEN
   IF length(btrim(coalesce(p_data->>'name','')))<2 OR length(p_data->>'name')>120 OR coalesce(p_data->>'salaryBs','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
      OR (p_data->>'salaryBs')::numeric<=0 THEN RAISE EXCEPTION 'Datos del empleado inválidos'; END IF;
   v_out:=jsonb_build_object('id',gen_random_uuid()::text,'name',btrim(p_data->>'name'),
      'salaryBs',(p_data->>'salaryBs')::numeric,'active',true,'branchId',branch);
   st:=jsonb_set(st,'{employees}',coalesce(st->'employees','[]'::jsonb)||jsonb_build_array(v_out),true);

 ELSIF p_action IN ('attendance_mark','payroll_run','employee_purchase') THEN
   v_id:=p_data->>'employeeId';
   SELECT e INTO v_employee FROM jsonb_array_elements(coalesce(st->'employees','[]'::jsonb)) e
     WHERE e->>'id'=v_id AND e->>'active'='true' AND coalesce(e->>'branchId','central')=branch LIMIT 1;
   IF v_employee IS NULL THEN RAISE EXCEPTION 'Empleado inexistente o de otra sucursal'; END IF;
   IF p_action='attendance_mark' THEN
     v_out:=jsonb_build_object('id',gen_random_uuid()::text,'employeeId',v_id,'at',v_now,'type','entrada','by',u::text,'branchId',branch);
     st:=jsonb_set(st,'{attendance}',jsonb_build_array(v_out)||coalesce(st->'attendance','[]'::jsonb),true);

   ELSIF p_action='employee_purchase' THEN
     v_cart:=keiko_private.canonical_cart(st->'products',p_data->'items');
     v_total:=0;
     FOR x IN SELECT value FROM jsonb_array_elements(v_cart) LOOP
       v_total:=v_total+(x->>'qty')::numeric*(x->>'price')::numeric;
       SELECT p INTO y FROM jsonb_array_elements(st->'products') p WHERE p->>'id'=x->>'productId' LIMIT 1;
       FOR z IN SELECT value FROM jsonb_array_elements(coalesce(y->'recipe','[]'::jsonb)) LOOP
         v_ing:=z->>'ingredientId';v_qty:=(z->>'quantity')::numeric*(x->>'qty')::numeric;
         IF v_qty<=0 THEN RAISE EXCEPTION 'Receta inválida'; END IF;
         v_require:=jsonb_set(v_require,ARRAY[v_ing],to_jsonb(coalesce((v_require->>v_ing)::numeric,0)+v_qty),true);
       END LOOP;
     END LOOP;
     FOR v_record IN SELECT key,value FROM jsonb_each(v_require) LOOP
       v_ing:=v_record.key;v_qty:=(v_record.value #>> '{}')::numeric;
       SELECT i INTO y FROM jsonb_array_elements(st->'ingredients') i WHERE i->>'id'=v_ing LIMIT 1;
       IF y IS NULL THEN RAISE EXCEPTION 'Ingrediente no encontrado'; END IF;
       v_old:=case when branch='central' then (y->>'stock')::numeric else coalesce((st #>> ARRAY['branchStocks',branch,v_ing])::numeric,0) end;
       IF v_old<v_qty THEN RAISE EXCEPTION 'Stock insuficiente: %',y->>'name'; END IF;
       v_new:=round(v_old-v_qty,4);
       IF branch='central' THEN
         st:=jsonb_set(st,'{ingredients}',(SELECT jsonb_agg(case when i->>'id'=v_ing then jsonb_set(i,'{stock}',to_jsonb(v_new),true) else i end)
           FROM jsonb_array_elements(st->'ingredients') i),true);
       ELSE
         st:=jsonb_set(st,ARRAY['branchStocks',branch],coalesce(st #> ARRAY['branchStocks',branch],'{}'::jsonb),true);
         st:=jsonb_set(st,ARRAY['branchStocks',branch,v_ing],to_jsonb(v_new),true);
       END IF;
       st:=jsonb_set(st,'{stockMovements}',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'at',v_now,
         'ingredientId',v_ing,'qty',-v_qty,'type','empleado','reason','Consumo autorizado','by',u::text,'branchId',branch))||coalesce(st->'stockMovements','[]'::jsonb),true);
     END LOOP;
     v_out:=jsonb_build_object('id',gen_random_uuid()::text,'employeeId',v_id,'items',v_cart,'totalUsd',round(v_total,2),
       'at',v_now,'sellerId',u::text,'authorizedBy',u::text,'status','pending','branchId',branch);
     st:=jsonb_set(st,'{employeePurchases}',jsonb_build_array(v_out)||coalesce(st->'employeePurchases','[]'::jsonb),true);

   ELSIF p_action='payroll_run' THEN
     v_period:=btrim(coalesce(p_data->>'period',''));
     IF length(v_period)<4 OR length(v_period)>25 THEN RAISE EXCEPTION 'Indica el periodo de nómina'; END IF;
     IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'payroll','[]'::jsonb)) a WHERE a->>'employeeId'=v_id AND a->>'period'=v_period) THEN
       RAISE EXCEPTION 'Nómina ya pagada en este periodo'; END IF;
     v_rate:=nullif(st #>> '{settings,bsPerUsd}','')::numeric;
     IF v_rate IS NULL OR v_rate<=0 OR coalesce(st #>> '{settings,bcvRateMeta,consultadoEn}','')='' THEN RAISE EXCEPTION 'BCV sin verificar'; END IF;
     v_salary:=(v_employee->>'salaryBs')::numeric;
     v_rows:=coalesce((select jsonb_agg(p->>'id') from jsonb_array_elements(coalesce(st->'employeePurchases','[]'::jsonb)) p
       where p->>'employeeId'=v_id and p->>'status'='pending' and coalesce(p->>'branchId','central')=branch),'[]'::jsonb);
     v_discount:=coalesce((select sum((p->>'totalUsd')::numeric*v_rate) from jsonb_array_elements(coalesce(st->'employeePurchases','[]'::jsonb)) p
       where p->>'employeeId'=v_id and p->>'status'='pending' and coalesce(p->>'branchId','central')=branch),0);
     v_discount:=round(v_discount,2);
     IF v_discount>v_salary THEN RAISE EXCEPTION 'Descuentos superiores al salario'; END IF;
     v_out:=jsonb_build_object('id',gen_random_uuid()::text,'employeeId',v_id,'period',v_period,'at',v_now,
       'salaryBs',v_salary,'deductionBs',v_discount,'netBs',v_salary-v_discount,'purchaseIds',v_rows,'rate',v_rate,'by',u::text,'branchId',branch);
     st:=jsonb_set(st,'{payroll}',jsonb_build_array(v_out)||coalesce(st->'payroll','[]'::jsonb),true);
     st:=jsonb_set(st,'{employeePurchases}',coalesce((SELECT jsonb_agg(CASE WHEN p->>'id' IN (SELECT value FROM jsonb_array_elements_text(v_rows))
       THEN jsonb_set(p,'{status}','"deducted"'::jsonb,true) ELSE p END) FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]'::jsonb)) p),'[]'::jsonb),true);
   END IF;
 ELSE RAISE EXCEPTION 'Operación de personal desconocida'; END IF;
 UPDATE public.keiko_app_state SET payload=st,revision=revision+1,updated_at=now(),updated_by=u WHERE id='primary' RETURNING revision INTO rev;
 v_result:=jsonb_build_object('revision',rev,'result',v_out);
 INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result) VALUES(p_request_id,u,p_action,v_result);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.keiko_employee_operate(text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_employee_operate(text,jsonb,uuid) TO authenticated;

-- Permitimos a la cajera con permiso consumos consultar solo nombres de empleados.
CREATE OR REPLACE FUNCTION public.keiko_operator_snapshot()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := (SELECT auth.uid()); p public.profiles%ROWTYPE; st jsonb; b text; v_result jsonb;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=v_user AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuario sin perfil activo' USING ERRCODE='42501'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF st IS NULL THEN RAISE EXCEPTION 'Sistema sin inicializar'; END IF;
 IF p.role='owner' THEN RETURN jsonb_build_object('payload',st,'revision',(SELECT revision FROM public.keiko_app_state WHERE id='primary')); END IF;
 b := coalesce(nullif(p.branch_id,''),'central');
 -- Staff and managers receive only their authorized branch's sections.
 IF true THEN

   v_result:=jsonb_build_object(
     'settings', jsonb_build_object('businessName', st #>> '{settings,businessName}', 'whatsapp', coalesce(st #>> '{settings,whatsapp}',''),
           'bsPerUsd',st #> '{settings,bsPerUsd}', 'bcvRateMeta',st #> '{settings,bcvRateMeta}','activeBranchId',b),
     'branches',jsonb_build_array(jsonb_build_object('id',b,'name',b,'active',true)),
     'tables', coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'tables','[]'::jsonb)) x where coalesce(x->>'branchId','central')=b),'[]'::jsonb),
     'products', coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'menu' OR p.permissions ? 'recetas' THEN x ELSE x - 'recipe' - 'costUsd' END) from jsonb_array_elements(coalesce(st->'products','[]'::jsonb)) x),'[]'::jsonb),
     'ingredients', coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'recetas' OR p.permissions ? 'reportes' THEN x WHEN b='central' THEN x - 'unitCostUsd' ELSE jsonb_set(x - 'unitCostUsd','{stock}','0'::jsonb,true) END) from jsonb_array_elements(coalesce(st->'ingredients','[]'::jsonb)) x),'[]'::jsonb),
     'branchStocks',jsonb_build_object(b,coalesce(st->'branchStocks'->b,'{}'::jsonb)),
     'orders',coalesce((select jsonb_agg(
       case when p.role='kitchen' then x - 'customer' - 'address' - 'payments' - 'rateSnapshot'
       else x end
     ) from jsonb_array_elements(coalesce(st->'orders','[]'::jsonb)) x
     where coalesce(x->>'branchId','central')=b AND
       (p.role<>'kitchen' OR x->>'status' IN ('approved','preparing','ready'))),'[]'::jsonb),
     'sessions',coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'sessions','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'caja')),'[]'::jsonb),
     'stockMovements',coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'stockMovements','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'sucursal')),'[]'::jsonb),
     'employees',coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'empleados' THEN x ELSE x - 'salaryBs' END) from jsonb_array_elements(coalesce(st->'employees','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'delivery' OR p.permissions ? 'empleados' OR p.permissions ? 'consumos')),'[]'::jsonb),
     'trips',coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'trips','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'delivery')),'[]'::jsonb),
     'extraTrips',case when p.permissions ? 'empleados' then coalesce(st->'extraTrips','[]'::jsonb) else '[]'::jsonb end,
     'employeePurchases',case when p.permissions ? 'empleados' then coalesce(st->'employeePurchases','[]'::jsonb) else '[]'::jsonb end,
     'attendance',case when p.permissions ? 'empleados' then coalesce(st->'attendance','[]'::jsonb) else '[]'::jsonb end,
     'payroll',case when p.permissions ? 'empleados' then coalesce(st->'payroll','[]'::jsonb) else '[]'::jsonb end,
     'authorizations','[]'::jsonb,'inventoryClosings','[]'::jsonb
   );
   st:=v_result;
 END IF;
 RETURN jsonb_build_object('payload',st,'revision',(SELECT revision FROM public.keiko_app_state WHERE id='primary'));
END $$;
REVOKE ALL ON FUNCTION public.keiko_operator_snapshot() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_operator_snapshot() TO authenticated;

