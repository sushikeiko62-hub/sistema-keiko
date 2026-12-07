CREATE OR REPLACE FUNCTION public.keiko_operator_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user uuid := (SELECT auth.uid()); p public.profiles%ROWTYPE; st jsonb; b text; v_result jsonb;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=v_user AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuario sin perfil activo' USING ERRCODE='42501'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 IF st IS NULL THEN RAISE EXCEPTION 'Sistema sin inicializar'; END IF;
 IF p.role='owner' THEN RETURN jsonb_build_object('payload',st,'revision',(SELECT revision FROM public.keiko_app_state WHERE id='primary')); END IF;
 b := coalesce(nullif(p.branch_id,''),'central');
 IF p.role='delivery' THEN
   RETURN jsonb_build_object('revision',(SELECT revision FROM public.keiko_app_state WHERE id='primary'),'payload',jsonb_build_object(
      'settings',jsonb_build_object('businessName',st#>>'{settings,businessName}','activeBranchId',b),
      'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s->'id','name',s->'name','active',s->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]'::jsonb)) s WHERE s->>'id'=b),'[]'::jsonb),
      'deliveryDrivers',CASE WHEN p.permissions ? 'delivery' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'name',d.full_name,'role',d.role,'active',d.active,'branchId',d.branch_id)) FROM public.profiles d WHERE d.active AND d.role='delivery' AND d.branch_id=b),'[]'::jsonb) ELSE '[]'::jsonb END,
     'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','branchId',o->'branchId','origin',o->'origin','status',o->'status','deliveryStatus',o->'deliveryStatus','driverId',o->'driverId','customer',o->'customer','address',o->'address','phone',o->'phone','items',o->'items','driverFeeCents',o->'driverFeeCents','driverCurrency',o->'driverCurrency','cashUsdCents',o->'cashUsdCents','receivedCents',o->'receivedCents','settled',o->'settled','assignedAt',o->'assignedAt')) FROM jsonb_array_elements(coalesce(st->'orders','[]'::jsonb)) o WHERE o->>'driverId'=v_user::text AND o->>'branchId'=b AND o->>'origin'='delivery'),'[]'::jsonb),
      'tables','[]'::jsonb,'products','[]'::jsonb,'ingredients','[]'::jsonb,'sessions','[]'::jsonb,'stockMovements','[]'::jsonb,'employees','[]'::jsonb,'trips','[]'::jsonb,'extraTrips','[]'::jsonb,'payroll','[]'::jsonb,'employeePurchases','[]'::jsonb,'attendance','[]'::jsonb,'authorizations','[]'::jsonb,'inventoryClosings','[]'::jsonb,'fxTrades','[]'::jsonb));
 END IF;
 -- Staff and managers receive only their authorized branch's sections.
 IF true THEN

   v_result:=jsonb_build_object(
     'settings', jsonb_build_object('businessName', st #>> '{settings,businessName}', 'whatsapp', coalesce(st #>> '{settings,whatsapp}',''),
           'bsPerUsd',st #> '{settings,bsPerUsd}', 'bcvRateMeta',st #> '{settings,bcvRateMeta}','activeBranchId',b),
     'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s->'id','name',s->'name','active',s->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]'::jsonb)) s WHERE s->>'id'=b),'[]'::jsonb),
     'tables', coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'tables','[]'::jsonb)) x where coalesce(x->>'branchId','central')=b),'[]'::jsonb),
     'products', coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'menu' OR p.permissions ? 'recetas' THEN x ELSE x - 'recipe' - 'costUsd' END) from jsonb_array_elements(coalesce(st->'products','[]'::jsonb)) x),'[]'::jsonb),
     'ingredients', coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'recetas' OR p.permissions ? 'reportes' THEN x ELSE x - 'unitCostUsd' END) from jsonb_array_elements(coalesce(st->'ingredients','[]'::jsonb)) x),'[]'::jsonb),
     'branchStocks',jsonb_build_object(b,coalesce(st->'branchStocks'->b,'{}'::jsonb)),
     'orders',coalesce((select jsonb_agg(
       case when p.permissions ? 'ventas' OR p.permissions ? 'delivery' then x
       else x - 'customer' - 'address' - 'payments' - 'rateSnapshot' end
     ) from jsonb_array_elements(coalesce(st->'orders','[]'::jsonb)) x
     where coalesce(x->>'branchId','central')=b AND
       (p.permissions ? 'ventas' OR p.permissions ? 'cocina' OR p.permissions ? 'delivery') AND
       (NOT (p.permissions ? 'cocina') OR p.permissions ? 'ventas' OR x->>'status' IN ('approved','preparing','ready'))),'[]'::jsonb),
     'sessions',coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'sessions','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'caja')),'[]'::jsonb),
     'stockMovements',coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'stockMovements','[]'::jsonb)) x
       where (p.permissions ? 'sucursal') OR (p.permissions ? 'reportes' AND coalesce(x->>'branchId','central')=b)),'[]'::jsonb),
     'employees',coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'empleados' THEN x ELSE x - 'salaryBs' END) from jsonb_array_elements(coalesce(st->'employees','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'delivery' OR p.permissions ? 'empleados' OR p.permissions ? 'consumos')),'[]'::jsonb),
     'trips',coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'trips','[]'::jsonb)) x
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'delivery')),'[]'::jsonb),
     'extraTrips',case when p.permissions ? 'empleados' then coalesce(st->'extraTrips','[]'::jsonb) else '[]'::jsonb end,
     'employeePurchases',case when p.permissions ? 'empleados' then coalesce(st->'employeePurchases','[]'::jsonb) else '[]'::jsonb end,
     'attendance',case when p.permissions ? 'empleados' then coalesce(st->'attendance','[]'::jsonb) else '[]'::jsonb end,
     'payroll',case when p.permissions ? 'empleados' then coalesce(st->'payroll','[]'::jsonb) else '[]'::jsonb end,
     'fxTrades',case when p.permissions ? 'divisas' then coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(st->'fxTrades','[]'::jsonb)) x where coalesce(x->>'branchId','central')=b),'[]'::jsonb) else '[]'::jsonb end,
     'authorizations','[]'::jsonb,'inventoryClosings','[]'::jsonb
   );
   -- Shared expenses are not divided by branch. Cash writes remain branch-checked.
   IF p.permissions ? 'gastos' THEN
     v_result:=v_result||jsonb_build_object('suppliers',coalesce(st->'suppliers','[]'),'expenses',coalesce(st->'expenses','[]'));
   END IF;
   -- Staff payroll is independent of delivery. Only the assigned branch is visible.
   IF p.permissions ? 'empleados' OR p.permissions ? 'nomina' OR p.permissions ? 'vales' THEN
     v_result:=v_result||jsonb_build_object('employees',coalesce((SELECT jsonb_agg(CASE WHEN p.permissions ? 'empleados' OR p.permissions ? 'nomina' THEN x ELSE x-'salaryBs'-'salaryCents' END) FROM jsonb_array_elements(coalesce(st->'employees','[]')) x WHERE coalesce(x->>'branchId','central')=b),'[]'));
     IF p.permissions ? 'empleados' OR p.permissions ? 'nomina' THEN
       v_result:=v_result||jsonb_build_object('employeePurchases',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]')) x WHERE coalesce(x->>'branchId','central')=b),'[]'),'payroll',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(coalesce(st->'payroll','[]')) x WHERE coalesce(x->>'branchId','central')=b),'[]'));
     END IF;
     v_result:=v_result||jsonb_build_object('employeeAdvances',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) x WHERE coalesce(x->>'branchId','central')=b),'[]'));
   END IF;
   -- Reporting access never expands operational access or exposes customer contacts.
   IF p.permissions ? 'reportes' THEN
     v_result:=v_result||jsonb_build_object('reportData',jsonb_build_object(
       'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x->'id','name',x->'name','active',x->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]')) x WHERE p.role='manager' OR x->>'id'=b),'[]'),
       'allBranches',p.role='manager',
       'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','branchId',coalesce(o->'branchId','"central"'::jsonb),'paidAt',o->'paidAt','status',o->'status','discountPercent',o->'discountPercent','customerFeeCents',o->'customerFeeCents','items',coalesce((SELECT jsonb_agg(jsonb_build_object('qty',i->'qty','price',i->'price')) FROM jsonb_array_elements(coalesce(o->'items','[]')) i),'[]'),'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('method',pay->'method','amountUsd',pay->'amountUsd')) FROM jsonb_array_elements(coalesce(o->'payments','[]')) pay),'[]'))) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'paidAt' IS NOT NULL AND (p.role='manager' OR coalesce(o->>'branchId','central')=b)),'[]'),
       'stockMovements',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m->'id','at',m->'at','branchId',m->'branchId')) FROM jsonb_array_elements(coalesce(st->'stockMovements','[]')) m WHERE p.role='manager' OR m->>'branchId'=b),'[]')
     ));
   END IF;
   st:=v_result;
 END IF;
 RETURN jsonb_build_object('payload',st,'revision',(SELECT revision FROM public.keiko_app_state WHERE id='primary'));
END $function$;
REVOKE ALL ON FUNCTION public.keiko_operator_snapshot() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_operator_snapshot() TO authenticated;
