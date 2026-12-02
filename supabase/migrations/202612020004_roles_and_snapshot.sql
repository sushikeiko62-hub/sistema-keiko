-- Ampliar roles de sucursal y delivery, manteniendo permisos individuales.
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK(role IN ('owner','manager','cashier','kitchen','branch','delivery'));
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
       case when p.permissions ? 'ventas' OR p.permissions ? 'delivery' then x
       else x - 'customer' - 'address' - 'payments' - 'rateSnapshot' end
     ) from jsonb_array_elements(coalesce(st->'orders','[]'::jsonb)) x
     where coalesce(x->>'branchId','central')=b AND
       (p.permissions ? 'ventas' OR p.permissions ? 'cocina' OR p.permissions ? 'delivery') AND
       (NOT (p.permissions ? 'cocina') OR p.permissions ? 'ventas' OR x->>'status' IN ('approved','preparing','ready'))),'[]'::jsonb),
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
