-- V5.5 QA only: branch is chosen for each working day; never rewrite existing profiles or POS history.
CREATE TABLE IF NOT EXISTS keiko_private.work_jornadas (
 user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
 auth_session_id uuid NOT NULL,
 work_day date NOT NULL,
 mode text NOT NULL CHECK(mode IN ('worker','admin')),
 branch_id text,
 selected_at timestamptz NOT NULL DEFAULT now(),
 CHECK(mode='admin' OR branch_id IS NOT NULL)
);
ALTER TABLE keiko_private.work_jornadas ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS keiko_private.work_jornada_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL,
 work_day date NOT NULL,
 mode text NOT NULL CHECK(mode IN ('worker','admin')),
 branch_id text,
 selected_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE keiko_private.work_jornada_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON keiko_private.work_jornada_log FROM PUBLIC,anon,authenticated;
CREATE INDEX IF NOT EXISTS work_jornada_log_user_day ON keiko_private.work_jornada_log(user_id,work_day);

REVOKE ALL ON keiko_private.work_jornadas FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION keiko_private.jornada_actual(p_user uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $fn$
 SELECT jsonb_build_object('userId',j.user_id,'mode',j.mode,'branchId',j.branch_id,'day',j.work_day)
 FROM keiko_private.work_jornadas j JOIN public.profiles p ON p.id=j.user_id AND p.active
 WHERE j.user_id=p_user AND j.auth_session_id::text=auth.jwt()->>'session_id'
 AND j.work_day=(now() AT TIME ZONE 'America/Caracas')::date
 AND (j.mode='worker' OR p.role IN ('owner','manager'))
 AND (j.branch_id IS NULL OR EXISTS(SELECT 1 FROM public.keiko_app_state a CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.payload->'branches','[]')) b WHERE a.id='primary' AND b->>'id'=j.branch_id AND b->>'active'='true'));
$fn$;
REVOKE ALL ON FUNCTION keiko_private.jornada_actual(uuid) FROM PUBLIC,anon,authenticated;
-- Limited rollout compatibility for existing V5.4 clients. A confirmed
-- jornada permanently disables the legacy fallback for that account.
CREATE TABLE IF NOT EXISTS keiko_private.jornada_legacy_window (
 user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
 branch_id text NOT NULL,
 expires_at timestamptz NOT NULL
);
ALTER TABLE keiko_private.jornada_legacy_window ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON keiko_private.jornada_legacy_window FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION keiko_private.jornada_sede(p_user uuid)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $fn$
 SELECT CASE WHEN keiko_private.jornada_actual(p_user) IS NOT NULL
   THEN keiko_private.jornada_actual(p_user)->>'branchId'
   ELSE (SELECT w.branch_id FROM keiko_private.jornada_legacy_window w
     JOIN public.profiles p ON p.id=w.user_id AND p.active
     WHERE w.user_id=p_user AND w.expires_at>now()
       AND p.branch_id=w.branch_id
       AND NOT EXISTS(SELECT 1 FROM keiko_private.work_jornadas j WHERE j.user_id=p_user)
       AND EXISTS(SELECT 1 FROM public.keiko_app_state a CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.payload->'branches','[]')) b WHERE a.id='primary' AND b->>'id'=w.branch_id AND b->>'active'='true'))
   END;
$fn$;
REVOKE ALL ON FUNCTION keiko_private.jornada_sede(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION keiko_private.jornada_drivers(p_branch text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $fn$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role,'active',p.active,'branchId',j.branch_id)),'[]'::jsonb)
 FROM public.profiles p JOIN keiko_private.work_jornadas j ON j.user_id=p.id
 WHERE p.active AND p.role='delivery' AND j.work_day=(now() AT TIME ZONE 'America/Caracas')::date AND j.branch_id IS NOT NULL AND (p_branch IS NULL OR j.branch_id=p_branch)
 AND EXISTS(SELECT 1 FROM public.keiko_app_state a CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.payload->'branches','[]')) b WHERE a.id='primary' AND b->>'id'=j.branch_id AND b->>'active'='true');
$fn$;
REVOKE ALL ON FUNCTION keiko_private.jornada_drivers(text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.keiko_select_jornada(p_mode text,p_branch text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE u uuid:=auth.uid(); sid uuid; p public.profiles%ROWTYPE; st jsonb;
BEGIN
 IF u IS NULL OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'Inicia sesión nuevamente' USING ERRCODE='42501'; END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 SELECT * INTO p FROM public.profiles WHERE id=u AND active FOR SHARE;
 IF NOT FOUND OR p_mode IS NULL OR p_mode NOT IN ('worker','admin') OR (p_mode='admin' AND p.role NOT IN ('owner','manager')) OR (p_mode='worker' AND p_branch IS NULL) THEN RAISE EXCEPTION 'Jornada no autorizada' USING ERRCODE='42501'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sistema sin inicializar'; END IF;
 IF p_branch IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'branches','[]')) b WHERE b->>'id'=p_branch AND b->>'active'='true') THEN RAISE EXCEPTION 'Sede inactiva o inexistente' USING ERRCODE='42501'; END IF;
 IF p_branch IS NOT NULL AND p.role<>'owner' AND EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'sessions','[]')) s WHERE s->>'openedBy'=u::text AND s->>'closedAt' IS NULL AND coalesce(s->>'branchId','central')<>p_branch) THEN RAISE EXCEPTION 'Cierra tu caja anterior antes de cambiar de sede'; END IF;
 IF p_branch IS NOT NULL AND p.role='delivery' AND EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'driverId'=u::text AND o->>'deliveryStatus' IN ('assigned','on_way') AND coalesce(o->>'branchId','central')<>p_branch) THEN RAISE EXCEPTION 'Finaliza los pedidos asignados antes de cambiar de sede'; END IF;
 INSERT INTO keiko_private.work_jornadas(user_id,auth_session_id,work_day,mode,branch_id,selected_at)
 VALUES(u,sid,(now() AT TIME ZONE 'America/Caracas')::date,p_mode,p_branch,now())
 ON CONFLICT(user_id) DO UPDATE SET auth_session_id=excluded.auth_session_id,work_day=excluded.work_day,mode=excluded.mode,branch_id=excluded.branch_id,selected_at=excluded.selected_at;
 INSERT INTO keiko_private.work_jornada_log(user_id,work_day,mode,branch_id)
 VALUES(u,(now() AT TIME ZONE 'America/Caracas')::date,p_mode,p_branch);
 RETURN keiko_private.jornada_actual(u);
END $fn$;
REVOKE ALL ON FUNCTION public.keiko_select_jornada(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_select_jornada(text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.keiko_catalog_write(p_action text, p_data jsonb, p_expected_revision bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid(); p public.profiles%ROWTYPE; st jsonb; rev bigint; needed text; item jsonb; old_item jsonb; v_id text; row_data jsonb; recipe jsonb; costs jsonb; n numeric; b text;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=u AND active FOR SHARE;
 IF NOT FOUND OR p.role='delivery' THEN RAISE EXCEPTION 'Cuenta no autorizada' USING ERRCODE='42501'; END IF;
 needed:=CASE p_action WHEN 'product_save' THEN 'menu' WHEN 'recipe_save' THEN 'recetas' WHEN 'table_create' THEN 'mesas' WHEN 'settings_save' THEN 'configuraciones' ELSE NULL END;
 IF needed IS NULL OR (p.role<>'owner' AND NOT coalesce(p.permissions ? needed,false)) THEN RAISE EXCEPTION 'Permiso no asignado' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>1000000 THEN RAISE EXCEPTION 'Datos inválidos'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND OR p_expected_revision IS DISTINCT FROM rev THEN RAISE EXCEPTION 'Conflicto de edición: actualiza y revisa los datos' USING ERRCODE='40001'; END IF;
 IF p.role<>'owner' AND keiko_private.jornada_actual(u) IS NULL AND keiko_private.jornada_sede(u) IS NULL THEN RAISE EXCEPTION 'Confirma tu jornada' USING ERRCODE='42501'; END IF;
 IF p_action='product_save' THEN
   IF p_data - ARRAY['id','name','description','category','price','image','available','special'] <> '{}'::jsonb THEN RAISE EXCEPTION 'Campos no permitidos'; END IF;
   v_id:=p_data->>'id';
   IF v_id IS NULL OR v_id !~ '^[A-Za-z0-9_-]{1,100}$' OR jsonb_typeof(p_data->'name') IS DISTINCT FROM 'string' OR length(btrim(p_data->>'name')) NOT BETWEEN 1 AND 200
    OR jsonb_typeof(p_data->'description') IS DISTINCT FROM 'string' OR length(p_data->>'description')>2000
    OR jsonb_typeof(p_data->'category') IS DISTINCT FROM 'string' OR length(p_data->>'category') NOT BETWEEN 1 AND 100
    OR jsonb_typeof(p_data->'price') IS DISTINCT FROM 'number' OR jsonb_typeof(p_data->'available') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_data->'special') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_data->'image') IS DISTINCT FROM 'string'
    OR (p_data->>'image'<>'' AND p_data->>'image' !~ '^(https?://|data:image/jpeg;base64,)') THEN RAISE EXCEPTION 'Producto inválido'; END IF;
   n:=(p_data->>'price')::numeric;
   IF n<0 OR n>1000000 OR n<>round(n,2) THEN RAISE EXCEPTION 'Precio inválido'; END IF;
   SELECT x INTO old_item FROM jsonb_array_elements(coalesce(st->'products','[]')) x WHERE x->>'id'=v_id;
   item:=coalesce(old_item,jsonb_build_object('recipe','[]'::jsonb))||p_data;
   IF old_item IS NULL THEN st:=jsonb_set(st,'{products}',coalesce(st->'products','[]')||jsonb_build_array(item),true);
   ELSE st:=jsonb_set(st,'{products}',(SELECT jsonb_agg(CASE WHEN x->>'id'=v_id THEN item ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'products') WITH ORDINALITY a(x,ord)),true); END IF;
 ELSIF p_action='recipe_save' THEN
   IF p_data - ARRAY['productId','rows'] <> '{}'::jsonb OR jsonb_typeof(p_data->'rows') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'rows')>1000 THEN RAISE EXCEPTION 'Receta inválida'; END IF;
   v_id:=p_data->>'productId';
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(st->'products') x WHERE x->>'id'=v_id) THEN RAISE EXCEPTION 'Producto inexistente'; END IF;
   recipe:='[]'; costs:='{}';
   FOR row_data IN SELECT value FROM jsonb_array_elements(p_data->'rows') LOOP
    IF jsonb_typeof(row_data) IS DISTINCT FROM 'object' OR row_data - ARRAY['ingredientId','quantity','unitCostUsd'] <> '{}'::jsonb OR jsonb_typeof(row_data->'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(row_data->'unitCostUsd') IS DISTINCT FROM 'number' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(st->'ingredients') x WHERE x->>'id'=row_data->>'ingredientId') OR costs ? (row_data->>'ingredientId') THEN RAISE EXCEPTION 'Ingrediente inválido o repetido'; END IF;
    IF (row_data->>'quantity')::numeric NOT BETWEEN 0 AND 1000000 OR (row_data->>'unitCostUsd')::numeric NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Cantidad o costo inválido'; END IF;
    costs:=costs||jsonb_build_object(row_data->>'ingredientId',row_data->'unitCostUsd');
    IF (row_data->>'quantity')::numeric>0 THEN recipe:=recipe||jsonb_build_array(row_data-'unitCostUsd'); END IF;
   END LOOP;
   st:=jsonb_set(st,'{products}',(SELECT jsonb_agg(CASE WHEN x->>'id'=v_id THEN x||jsonb_build_object('recipe',recipe) ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'products') WITH ORDINALITY a(x,ord)),true);
   st:=jsonb_set(st,'{ingredients}',coalesce((SELECT jsonb_agg(CASE WHEN costs ? (x->>'id') THEN x||jsonb_build_object('unitCostUsd',costs->(x->>'id')) ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'ingredients') WITH ORDINALITY a(x,ord)),'[]'),true);
 ELSIF p_action='table_create' THEN
   IF p_data - ARRAY['branchId'] <> '{}'::jsonb THEN RAISE EXCEPTION 'Campos no permitidos'; END IF;
   b:=p_data->>'branchId';
   IF b IS NULL OR (p.role<>'owner' AND b IS DISTINCT FROM keiko_private.jornada_sede(u)) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(st->'branches') x WHERE x->>'id'=b AND x->>'active'='true') THEN RAISE EXCEPTION 'Sede no autorizada' USING ERRCODE='42501'; END IF;
   SELECT coalesce(max((substring(x->>'name' from '^Mesa ([0-9]{1,8})$'))::int),0)+1 INTO n FROM jsonb_array_elements(coalesce(st->'tables','[]')) x WHERE coalesce(x->>'branchId','central')=b;
   item:=jsonb_build_object('id',gen_random_uuid()::text,'name','Mesa '||CASE WHEN n<10 THEN '0' ELSE '' END||n::text,'branchId',b,'active',true,'qrToken',gen_random_uuid()::text);
   st:=jsonb_set(st,'{tables}',coalesce(st->'tables','[]')||jsonb_build_array(item),true);
 ELSE
   IF p_data - ARRAY['businessName','whatsapp'] <> '{}'::jsonb OR jsonb_typeof(p_data->'businessName') IS DISTINCT FROM 'string' OR length(btrim(p_data->>'businessName')) NOT BETWEEN 1 AND 200 OR jsonb_typeof(p_data->'whatsapp') IS DISTINCT FROM 'string' OR p_data->>'whatsapp' !~ '^[0-9]{0,20}$' THEN RAISE EXCEPTION 'Configuración inválida'; END IF;
   st:=jsonb_set(st,'{settings}',st->'settings'||p_data,true);
 END IF;
 IF octet_length(st::text)>2097152 THEN RAISE EXCEPTION 'Estado demasiado grande; reduce la foto'; END IF;
 UPDATE public.keiko_app_state SET payload=st,revision=revision+1,updated_at=now(),updated_by=u WHERE id='primary' RETURNING revision INTO rev;
 RETURN rev;
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_employee_operate(p_action text, p_data jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 u uuid := (SELECT auth.uid()); prof public.profiles%ROWTYPE;
 st jsonb; rev bigint; branch text; v_employee jsonb; v_out jsonb;
 x jsonb; y jsonb; z jsonb; v_cart jsonb; v_require jsonb:='{}'::jsonb;
 v_record record; v_ing text; v_qty numeric; v_old numeric; v_new numeric;
 v_rate numeric; v_salary numeric; v_discount numeric; v_total numeric; v_period text;
 v_scheduled integer; v_absent integer; v_absence numeric:=0; v_consumption numeric:=0; v_reason text;
 v_id text; v_now text := to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_rows jsonb; v_receipt jsonb; v_result jsonb;
BEGIN
 IF u IS NULL OR p_request_id IS NULL OR jsonb_typeof(p_data)<>'object' THEN RAISE EXCEPTION 'Sesión o solicitud inválida' USING ERRCODE='42501'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=u AND active;
 IF p_action IN ('payroll_run','payroll_run_v5') THEN RAISE EXCEPTION 'Actualiza la aplicación y usa Nómina semanal; el flujo anterior está deshabilitado' USING ERRCODE='42501'; END IF;
 IF NOT FOUND OR prof.role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'Requiere dueño o administrador' USING ERRCODE='42501'; END IF;
 IF p_action='employee_purchase' AND prof.role <> 'owner' THEN RAISE EXCEPTION 'El consumo debe autorizarlo el dueño' USING ERRCODE='42501'; END IF;
 IF prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? CASE WHEN p_action='employee_purchase' THEN 'consumos' ELSE 'empleados' END) THEN
   RAISE EXCEPTION 'Sin permiso para personal' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nube sin inicializar'; END IF;
 SELECT result INTO v_receipt FROM keiko_private.operation_receipts WHERE request_id=p_request_id AND actor_id=u AND action=p_action;
 IF FOUND THEN RETURN v_receipt; END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts WHERE request_id=p_request_id) THEN RAISE EXCEPTION 'Identificador duplicado'; END IF;
 branch:=CASE WHEN prof.role='owner' THEN coalesce(nullif(p_data->>'branchId',''),st #>> '{settings,activeBranchId}','central') ELSE keiko_private.jornada_sede(u) END;
 IF prof.role<>'owner' AND (branch IS NULL OR branch IS DISTINCT FROM p_data->>'branchId') THEN RAISE EXCEPTION 'Confirma la sede de tu jornada' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'branches','[]'::jsonb)) b WHERE b->>'id'=branch AND b->>'active'='true') THEN RAISE EXCEPTION 'Sucursal inválida'; END IF;
 IF p_action='employee_register' THEN
   IF length(btrim(coalesce(p_data->>'name','')))<2 OR length(p_data->>'name')>120 OR coalesce(p_data->>'salaryBs','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
      OR (p_data->>'salaryBs')::numeric<=0 THEN RAISE EXCEPTION 'Datos del empleado inválidos'; END IF;
   v_out:=jsonb_build_object('id',gen_random_uuid()::text,'name',btrim(p_data->>'name'),
      'salaryBs',(p_data->>'salaryBs')::numeric,'active',true,'branchId',branch);
   st:=jsonb_set(st,'{employees}',coalesce(st->'employees','[]'::jsonb)||jsonb_build_array(v_out),true);

 ELSIF p_action IN ('attendance_mark','payroll_run','payroll_run_v5','employee_purchase') THEN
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
       v_old:=coalesce((y->>'stock')::numeric,0);
       IF v_old<v_qty THEN RAISE EXCEPTION 'Stock insuficiente: %',y->>'name'; END IF;
       v_new:=round(v_old-v_qty,4);
       st:=jsonb_set(st,'{ingredients}',(SELECT jsonb_agg(case when i->>'id'=v_ing then jsonb_set(i,'{stock}',to_jsonb(v_new),true) else i end)
           FROM jsonb_array_elements(st->'ingredients') i),true);
       st:=jsonb_set(st,'{stockMovements}',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'at',v_now,
         'ingredientId',v_ing,'qty',-v_qty,'type','empleado','reason','Consumo autorizado','by',u::text,'branchId',branch))||coalesce(st->'stockMovements','[]'::jsonb),true);
     END LOOP;
     v_out:=jsonb_build_object('id',gen_random_uuid()::text,'employeeId',v_id,'items',v_cart,'totalUsd',round(v_total,2),
       'at',v_now,'sellerId',u::text,'authorizedBy',u::text,'status','pending','branchId',branch);
     st:=jsonb_set(st,'{employeePurchases}',jsonb_build_array(v_out)||coalesce(st->'employeePurchases','[]'::jsonb),true);

   ELSIF p_action IN ('payroll_run','payroll_run_v5') THEN
     v_period:=btrim(coalesce(p_data->>'period',''));
     IF length(v_period)<4 OR length(v_period)>25 THEN RAISE EXCEPTION 'Indica el periodo de nómina'; END IF;
     IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'payroll','[]'::jsonb)) a WHERE a->>'employeeId'=v_id AND a->>'period'=v_period) THEN
       RAISE EXCEPTION 'Nómina ya pagada en este periodo'; END IF;
     v_rate:=nullif(st #>> '{settings,bsPerUsd}','')::numeric;
     IF v_rate IS NULL OR v_rate<=0 OR coalesce(st #>> '{settings,bcvRateMeta,consultadoEn}','')='' OR coalesce(st #>> '{settings,bcvRateMeta,moneda}','')<>'EUR' THEN RAISE EXCEPTION 'BCV sin verificar'; END IF;
     v_salary:=(v_employee->>'salaryBs')::numeric;
     v_rows:=coalesce((select jsonb_agg(p->>'id') from jsonb_array_elements(coalesce(st->'employeePurchases','[]'::jsonb)) p
       where p->>'employeeId'=v_id and p->>'status'='pending' and coalesce(p->>'branchId','central')=branch),'[]'::jsonb);
     v_discount:=coalesce((select sum((p->>'totalUsd')::numeric*v_rate) from jsonb_array_elements(coalesce(st->'employeePurchases','[]'::jsonb)) p
       where p->>'employeeId'=v_id and p->>'status'='pending' and coalesce(p->>'branchId','central')=branch),0);
     v_discount:=round(v_discount,2);
     v_consumption:=v_discount;
     IF p_action='payroll_run_v5' THEN
       IF coalesce(p_data->>'scheduledDays','') !~ '^[0-9]{1,3}$' OR coalesce(p_data->>'absentDays','') !~ '^[0-9]{1,3}$' THEN RAISE EXCEPTION 'Días inválidos'; END IF;
       v_scheduled:=(p_data->>'scheduledDays')::integer; v_absent:=(p_data->>'absentDays')::integer;
       IF v_scheduled<1 OR v_scheduled>7 OR v_absent>v_scheduled THEN RAISE EXCEPTION 'Días fuera de la semana'; END IF;
       v_reason:=btrim(coalesce(p_data->>'absenceReason',''));
       IF v_absent>0 AND (prof.role<>'owner' OR length(v_reason)<3 OR length(v_reason)>500) THEN RAISE EXCEPTION 'Las faltas requieren confirmación del dueño y motivo'; END IF;
       v_absence:=round(v_salary*v_absent/v_scheduled,2);
       v_discount:=v_discount+v_absence;
     END IF;
     IF v_discount>v_salary THEN RAISE EXCEPTION 'Descuentos superiores al salario'; END IF;
     v_out:=jsonb_build_object('id',gen_random_uuid()::text,'employeeId',v_id,'period',v_period,'at',v_now,
       'salaryBs',v_salary,'deductionBs',v_discount,'consumptionDeductionBs',v_consumption,'absenceDeductionBs',v_absence,'scheduledDays',v_scheduled,'absentDays',v_absent,'absenceReason',v_reason,'netBs',v_salary-v_discount,'purchaseIds',v_rows,'rate',v_rate,'by',u::text,'branchId',branch);
     st:=jsonb_set(st,'{payroll}',jsonb_build_array(v_out)||coalesce(st->'payroll','[]'::jsonb),true);
     st:=jsonb_set(st,'{employeePurchases}',coalesce((SELECT jsonb_agg(CASE WHEN p->>'id' IN (SELECT value FROM jsonb_array_elements_text(v_rows))
       THEN jsonb_set(p,'{status}','"deducted"'::jsonb,true) ELSE p END) FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]'::jsonb)) p),'[]'::jsonb),true);
   END IF;
 ELSE RAISE EXCEPTION 'Operación de personal desconocida'; END IF;
 UPDATE public.keiko_app_state SET payload=st,revision=revision+1,updated_at=now(),updated_by=u WHERE id='primary' RETURNING revision INTO rev;
 v_result:=jsonb_build_object('revision',rev,'result',v_out);
 INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result) VALUES(p_request_id,u,p_action,v_result);
 RETURN v_result;
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_finance_write(p_action text, p_data jsonb, p_expected_revision bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid(); p public.profiles%ROWTYPE; st jsonb; rev bigint; b text; id text:=gen_random_uuid()::text; ts text:=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); e jsonb; rec jsonb; a jsonb; v_id text; cur text; method text; amount numeric; total numeric; paid numeric; qty numeric; ing text; salary numeric; scheduled int; absent int; deduction numeric; consumption numeric; advance_amt numeric; pending numeric; remaining numeric; take_amt numeric; net numeric; rate numeric; period text; purchase_ids jsonb; advance_ids jsonb:='[]'; updated_advances jsonb:='[]'; reason text; needed text;
BEGIN
 SELECT * INTO p FROM public.profiles pr WHERE pr.id=u AND pr.active FOR SHARE;
 IF NOT FOUND OR p.role='delivery' THEN RAISE EXCEPTION 'Cuenta no autorizada' USING ERRCODE='42501'; END IF;
 needed:=CASE WHEN p_action IN ('supplier_create','expense_create','expense_pay') THEN 'gastos' WHEN p_action='advance_create' THEN 'vales' WHEN p_action IN ('salary_save','payroll_pay') THEN 'nomina' ELSE NULL END;
 IF needed IS NULL OR (p.role<>'owner' AND NOT coalesce(p.permissions ? needed OR (needed='nomina' AND p.permissions ? 'empleados'),false)) THEN RAISE EXCEPTION 'Permiso no asignado' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>20000 THEN RAISE EXCEPTION 'Datos inválidos'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state app WHERE app.id='primary' FOR UPDATE;
 IF NOT FOUND OR rev IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'Conflicto de edición: actualiza antes de guardar' USING ERRCODE='40001'; END IF;
 IF p.role<>'owner' AND keiko_private.jornada_actual(u) IS NULL AND keiko_private.jornada_sede(u) IS NULL THEN RAISE EXCEPTION 'Confirma tu jornada' USING ERRCODE='42501'; END IF;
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
   IF method IN ('Efectivo Bs','Efectivo USD') AND p.role<>'owner' AND b IS DISTINCT FROM keiko_private.jornada_sede(u) THEN RAISE EXCEPTION 'Caja de otra sede no autorizada' USING ERRCODE='42501'; END IF;
   st:=keiko_private.finance_cash_out(st,b,method,amount,u,id||'-payment','Pago de gasto '||(rec->>'id'),ts);
   rec:=jsonb_set(rec,'{payments}',coalesce(rec->'payments','[]')||jsonb_build_array(jsonb_build_object('id',id||'-payment','amount',amount,'method',method,'at',ts,'by',u::text,'cashBranchId',CASE WHEN method IN ('Efectivo Bs','Efectivo USD') THEN b ELSE NULL END)),true);
  END IF;
  IF p_action='expense_create' THEN st:=jsonb_set(st,'{expenses}',coalesce(st->'expenses','[]')||jsonb_build_array(rec),true);
  ELSE st:=jsonb_set(st,'{expenses}',(SELECT jsonb_agg(CASE WHEN x->>'id'=rec->>'id' THEN rec ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'expenses') WITH ORDINALITY a(x,ord)),true); END IF;
 ELSE
  v_id:=p_data->>'employeeId';
  SELECT x INTO e FROM jsonb_array_elements(coalesce(st->'employees','[]')) x WHERE x->>'id'=v_id AND x->>'active'='true';
  b:=coalesce(e->>'branchId','central');
  IF e IS NULL OR (p.role<>'owner' AND b IS DISTINCT FROM keiko_private.jornada_sede(u)) THEN RAISE EXCEPTION 'Empleado no autorizado' USING ERRCODE='42501'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_fx_trade(p_request_id uuid, p_kind text, p_branch text, p_session_id text, p_usd numeric, p_bs_per_usd numeric, p_person text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 u uuid := (select auth.uid()); prof public.profiles%ROWTYPE;
 st jsonb; v_revision bigint; sess jsonb; new_sess jsonb; tr jsonb;
 bal_bs numeric; bal_usd numeric; open_bs numeric; open_usd numeric;
 bs_paid numeric; usd_paid numeric; move_bs numeric; move_usd numeric;
 new_bs numeric; new_usd numeric; v_bs numeric; now_utc text;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=u AND active=true;
 IF NOT FOUND OR NOT (prof.role='owner' OR (coalesce(prof.permissions,'[]'::jsonb) ? 'divisas' AND prof.role IN ('manager','cashier')))
 THEN RAISE EXCEPTION 'Sin autorización para divisas' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_kind NOT IN ('buy','sell') OR
    p_usd IS NULL OR p_usd<=0 OR p_usd>1000000 OR
    p_bs_per_usd IS NULL OR p_bs_per_usd<=0 OR p_bs_per_usd>1000000 OR
    p_usd<>round(p_usd,2) OR p_bs_per_usd<>round(p_bs_per_usd,4) OR
    length(trim(coalesce(p_person,'')))<2 OR length(p_person)>150
 THEN RAISE EXCEPTION 'Datos de operación inválidos' USING ERRCODE='22023'; END IF;
 SELECT payload,revision INTO st,v_revision FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF st IS NULL THEN RAISE EXCEPTION 'Estado sin inicializar'; END IF;
 IF p_branch IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'branches','[]')) b WHERE b->>'id'=p_branch AND b->>'active'='true') OR (prof.role<>'owner' AND p_branch IS DISTINCT FROM keiko_private.jornada_sede(u)) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
 SELECT x INTO tr FROM jsonb_array_elements(coalesce(st->'fxTrades','[]'::jsonb)) x
 WHERE x->>'requestId'=p_request_id::text LIMIT 1;
 IF FOUND THEN RETURN tr; END IF;
 SELECT x INTO sess FROM jsonb_array_elements(coalesce(st->'sessions','[]'::jsonb)) x
 WHERE x->>'id'=p_session_id AND coalesce(x->>'branchId','central')=p_branch
 AND NOT (x ? 'closedAt') LIMIT 1;
 IF sess IS NULL THEN RAISE EXCEPTION 'Abre caja de esta sucursal antes de operar' USING ERRCODE='22023'; END IF;
 open_bs:=coalesce((sess->>'openingBs')::numeric,0);
 open_usd:=coalesce((sess->>'openingUsd')::numeric,0);
 SELECT coalesce(sum((p->>'cashImpactBs')::numeric),0),coalesce(sum((p->>'cashImpactUsd')::numeric),0)
 INTO bs_paid,usd_paid
 FROM jsonb_array_elements(coalesce(st->'orders','[]'::jsonb)) o
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(o->'payments','[]'::jsonb)) p
 WHERE coalesce(o->>'branchId','central')=p_branch
 AND nullif(o->>'paidAt','') IS NOT NULL
 AND (o->>'paidAt')::timestamptz >= (sess->>'openedAt')::timestamptz;
 SELECT coalesce(sum(case when m->>'type'='in' then (m->>'amount')::numeric else -(m->>'amount')::numeric end) FILTER (WHERE m->>'currency'='Bs'),0),
        coalesce(sum(case when m->>'type'='in' then (m->>'amount')::numeric else -(m->>'amount')::numeric end) FILTER (WHERE m->>'currency'='USD'),0)
 INTO move_bs,move_usd
 FROM jsonb_array_elements(coalesce(sess->'movements','[]'::jsonb)) m;
 bal_bs:=round(open_bs+bs_paid+move_bs,2);
 bal_usd:=round(open_usd+usd_paid+move_usd,2);
 v_bs:=round(p_usd*p_bs_per_usd,2);
 IF p_kind='buy' THEN
   new_bs:=bal_bs-v_bs; new_usd:=bal_usd+p_usd;
 ELSE
   new_bs:=bal_bs+v_bs; new_usd:=bal_usd-p_usd;
 END IF;
 IF new_bs<0 OR new_usd<0 THEN RAISE EXCEPTION 'Saldo de caja insuficiente; no se registró la operación' USING ERRCODE='22023'; END IF;
 now_utc:=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 tr:=jsonb_build_object('id',gen_random_uuid()::text,'requestId',p_request_id::text,'kind',p_kind,
  'branchId',p_branch,'sessionId',p_session_id,'usd',p_usd,'bsPerUsd',p_bs_per_usd,
  'bs',v_bs,'person',trim(p_person),'at',now_utc,'by',u::text);
 new_sess:=jsonb_set(sess,'{movements}',coalesce(sess->'movements','[]'::jsonb) ||
 jsonb_build_array(
  jsonb_build_object('id',gen_random_uuid()::text,'date',now_utc,'type',case when p_kind='buy' then 'out' else 'in' end,
   'currency','Bs','amount',v_bs,'reason','Divisas '||p_kind||' #'||(tr->>'id')),
  jsonb_build_object('id',gen_random_uuid()::text,'date',now_utc,'type',case when p_kind='buy' then 'in' else 'out' end,
   'currency','USD','amount',p_usd,'reason','Divisas '||p_kind||' #'||(tr->>'id'))
 ),true);
 st:=jsonb_set(st,'{sessions}',(SELECT jsonb_agg(case when x->>'id'=p_session_id then new_sess else x end)
 FROM jsonb_array_elements(st->'sessions') x),true);
 st:=jsonb_set(st,'{fxTrades}',jsonb_build_array(tr)||coalesce(st->'fxTrades','[]'::jsonb),true);
 UPDATE public.keiko_app_state SET payload=st,revision=revision+1,updated_at=now(),updated_by=u WHERE id='primary';
 RETURN tr;
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_operate(p_action text, p_data jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 u uuid := (SELECT auth.uid()); prof public.profiles%ROWTYPE; data jsonb; v_revision bigint;
 b text; v_key text; prev jsonb; outrow jsonb; x jsonb; y jsonb; z jsonb;
 v_order jsonb; v_session jsonb; v_receipt jsonb; v_result jsonb; v_rows jsonb;
 v_id text; v_qty numeric; v_old numeric; v_delta numeric; v_new numeric;
 v_usd numeric; v_rate numeric; v_paid numeric; v_over numeric; v_applied numeric; v_change numeric;
 v_expected_bs numeric; v_expected_usd numeric; v_counted_bs numeric; v_counted_usd numeric;
 v_cost numeric:=0; v_require jsonb:='{}'::jsonb; v_found boolean; v_now text := to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_due numeric; v_received numeric; v_fee numeric; v_currency text; v_method text; v_collect boolean; v_driver uuid;
 v_count int; v_type text; v_reason text; v_branch text; v_driver_id text; v_trip_order_id text; v_price numeric; v_payment jsonb; v_rec record;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_action IS NULL OR jsonb_typeof(p_data)<>'object' THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=u AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perfil inactivo' USING ERRCODE='42501'; END IF;
 -- A single row lock serializes changes from all branches, including public QR orders.
 SELECT payload,revision INTO data,v_revision FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Estado central no encontrado'; END IF;
 SELECT result INTO v_receipt FROM keiko_private.operation_receipts WHERE request_id=p_request_id AND actor_id=u AND action=p_action;
 IF FOUND THEN RETURN v_receipt; END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts WHERE request_id=p_request_id) THEN RAISE EXCEPTION 'Identificador de solicitud reutilizado' USING ERRCODE='23505'; END IF;
 v_key:=CASE
   WHEN p_action IN ('open_shift','cash_move','close_shift') THEN 'caja'
   WHEN p_action IN ('create_order','edit_order','pay_order','set_discount_v5') THEN 'ventas'
   WHEN p_action IN ('delivery_quote_v5','delivery_receive_v5') THEN 'ventas'
   WHEN p_action IN ('delivery_assign_v5','delivery_reassign_v5','delivery_settle_v5','delivery_settle_batch_v5') THEN 'delivery'
   WHEN p_action='delivery_status_v5' THEN 'mis-delivery'
   WHEN p_action='cancel_order' THEN 'ventas'
   WHEN p_action='order_status' THEN CASE WHEN p_data->>'status' IN ('preparing','ready') THEN 'cocina' ELSE 'ventas' END
   WHEN p_action IN ('stock_move','new_ingredient','stock_close') THEN 'sucursal'
   WHEN p_action IN ('assign_trip','trip_delivered','extra_trip') THEN 'delivery'
   ELSE NULL END;
 IF v_key IS NULL THEN RAISE EXCEPTION 'Operación no admitida' USING ERRCODE='22023'; END IF;
 IF prof.role='delivery' AND p_action<>'delivery_status_v5' THEN RAISE EXCEPTION 'Acción no disponible para repartidor' USING ERRCODE='42501'; END IF;
 IF prof.role<>'owner' AND NOT (p_action='delivery_status_v5' AND prof.role='delivery') AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? v_key)
    THEN RAISE EXCEPTION 'Sin permiso para esta operación' USING ERRCODE='42501'; END IF;
 IF prof.role='kitchen' AND p_action<>'order_status' THEN RAISE EXCEPTION 'Acción exclusiva de cocina' USING ERRCODE='42501'; END IF;
 IF p_action='cancel_order' AND prof.role <> 'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? 'sales_cancel') THEN RAISE EXCEPTION 'Anulación requiere verificación del dueño' USING ERRCODE='42501'; END IF;
 IF p_action='extra_trip' AND prof.role<>'owner' THEN RAISE EXCEPTION 'Solo el dueño fija tarifas extraordinarias' USING ERRCODE='42501'; END IF;
 b := CASE WHEN prof.role='owner' THEN coalesce(nullif(p_data->>'branchId',''),data #>> '{settings,activeBranchId}','central')
            ELSE keiko_private.jornada_sede(u) END;
 IF prof.role<>'owner' AND (b IS NULL OR b IS DISTINCT FROM p_data->>'branchId') THEN RAISE EXCEPTION 'Confirma la sede de tu jornada' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'branches','[]'::jsonb)) t WHERE t->>'id'=b AND t->>'active'='true')
    THEN RAISE EXCEPTION 'Sucursal no registrada' USING ERRCODE='42501'; END IF;

 IF p_action='open_shift' THEN
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'sessions','[]'::jsonb)) s
     WHERE coalesce(s->>'branchId','central')=b AND (s->>'closedAt') IS NULL) THEN RAISE EXCEPTION 'Ya existe caja abierta'; END IF;
   IF coalesce(p_data->>'openingBs','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR coalesce(p_data->>'openingUsd','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
     THEN RAISE EXCEPTION 'Fondo inicial inválido'; END IF;
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'openedAt',v_now,'openedBy',u::text,'branchId',b,
      'openingBs',(p_data->>'openingBs')::numeric,'openingUsd',(p_data->>'openingUsd')::numeric,'movements',jsonb_build_array());
   data:=jsonb_set(data,'{sessions}',jsonb_build_array(outrow)||coalesce(data->'sessions','[]'::jsonb),true);

 ELSIF p_action IN ('cash_move','close_shift') THEN
   v_id:=p_data->>'sessionId';
   SELECT s INTO v_session FROM jsonb_array_elements(coalesce(data->'sessions','[]'::jsonb)) s
      WHERE s->>'id'=v_id AND coalesce(s->>'branchId','central')=b AND s->>'closedAt' IS NULL LIMIT 1;
   IF v_session IS NULL THEN RAISE EXCEPTION 'Caja cerrada o de otra sucursal'; END IF;
   IF p_action='cash_move' THEN
     v_type:=p_data->>'type'; v_reason:=btrim(coalesce(p_data->>'reason',''));
     IF v_type NOT IN ('in','out') OR p_data->>'currency' NOT IN ('Bs','USD') OR length(v_reason)<3 OR length(v_reason)>200
       OR coalesce(p_data->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR (p_data->>'amount')::numeric<=0
       THEN RAISE EXCEPTION 'Movimiento inválido'; END IF;
     v_session:=jsonb_set(v_session,'{movements}',coalesce(v_session->'movements','[]'::jsonb)||jsonb_build_array(
       jsonb_build_object('id',gen_random_uuid()::text,'date',v_now,'type',v_type,'currency',p_data->>'currency',
         'amount',(p_data->>'amount')::numeric,'reason',v_reason,'by',u::text)),true);
   ELSE
     IF coalesce(p_data->>'countedBs','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR coalesce(p_data->>'countedUsd','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
       THEN RAISE EXCEPTION 'Conteo inválido'; END IF;
     v_counted_bs := (p_data->>'countedBs')::numeric;
     v_counted_usd := (p_data->>'countedUsd')::numeric;
     -- Calcula saldos esperados con el dinero registrado en la base de datos.
     -- No se puede omitir un cobro ni inventar un saldo esperado desde el navegador.
     SELECT round(coalesce(sum((pay->>'cashImpactBs')::numeric),0),2),
            round(coalesce(sum((pay->>'cashImpactUsd')::numeric),0),2)
       INTO v_expected_bs, v_expected_usd
     FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) ord
     CROSS JOIN LATERAL jsonb_array_elements(coalesce(ord->'payments','[]'::jsonb)) pay
     WHERE coalesce(ord->>'branchId','central')=b
       AND ord->>'paidAt' IS NOT NULL
       AND (ord->>'paidAt')::timestamptz >= (v_session->>'openedAt')::timestamptz;
     v_expected_bs := round(v_expected_bs + (v_session->>'openingBs')::numeric,2);
     v_expected_usd := round(v_expected_usd + (v_session->>'openingUsd')::numeric,2);
     FOR x IN SELECT value FROM jsonb_array_elements(coalesce(v_session->'movements','[]'::jsonb)) LOOP
       v_delta := CASE WHEN x->>'type'='in' THEN 1 ELSE -1 END * (x->>'amount')::numeric;
       IF x->>'currency'='Bs' THEN v_expected_bs:=v_expected_bs+v_delta;
       ELSIF x->>'currency'='USD' THEN v_expected_usd:=v_expected_usd+v_delta; END IF;
     END LOOP;
     v_expected_bs := round(v_expected_bs,2);
     v_expected_usd := round(v_expected_usd,2);
     IF abs(v_counted_bs-v_expected_bs)>0.01 OR abs(v_counted_usd-v_expected_usd)>0.01 THEN
       RAISE EXCEPTION 'Descuadre de caja: esperado Bs % / USD %; contado Bs % / USD %. Requiere revisión y autorización.',
         v_expected_bs,v_expected_usd,v_counted_bs,v_counted_usd USING ERRCODE='P0001';
     END IF;
     v_session:=v_session||jsonb_build_object('closedAt',v_now,'closedBy',u::text,
        'countedBs',v_counted_bs,'countedUsd',v_counted_usd,
        'expectedBs',v_expected_bs,'expectedUsd',v_expected_usd,
        'differenceBs',round(v_counted_bs-v_expected_bs,2),
        'differenceUsd',round(v_counted_usd-v_expected_usd,2));
   END IF;
   data:=jsonb_set(data,'{sessions}',(SELECT jsonb_agg(CASE WHEN s->>'id'=v_id THEN v_session ELSE s END) FROM jsonb_array_elements(data->'sessions') s),false);
   outrow:=v_session;

 ELSIF p_action IN ('create_order','edit_order') THEN
   IF p_action='edit_order' THEN
     v_id:=p_data->>'orderId';
     SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
       WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
     IF v_order IS NULL OR v_order->>'status'<>'pending' THEN RAISE EXCEPTION 'Pedido no editable'; END IF;
   END IF;
   v_rows:=keiko_private.canonical_cart(data->'products',p_data->'items');
   IF p_action='create_order' THEN
     v_type:=coalesce(p_data->>'origin','local');
     IF v_type NOT IN ('local','delivery','mesa') THEN RAISE EXCEPTION 'Origen de pedido inválido'; END IF;
     outrow:=jsonb_build_object('id',gen_random_uuid()::text,'items',v_rows,'origin',v_type,
       'tableId',p_data->>'tableId','customer',left(coalesce(p_data->>'customer',''),100),
       'address',left(coalesce(p_data->>'address',''),300),'phone',left(coalesce(p_data->>'phone',''),40),'status','pending',
       'createdAt',v_now,'version',1,'branchId',b);
     data:=jsonb_set(data,'{orders}',jsonb_build_array(outrow)||coalesce(data->'orders','[]'::jsonb),true);
   ELSE
     outrow:=jsonb_set(v_order - 'discountPercent' - 'discountAuthorizedBy' - 'discountAt' - 'discountItems','{items}',v_rows,true);
     outrow:=jsonb_set(outrow,'{version}',to_jsonb(coalesce((v_order->>'version')::int,0)+1),true);
     data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),false);
   END IF;

 ELSIF p_action='cancel_order' THEN
   v_id:=p_data->>'orderId';v_reason:=btrim(coalesce(p_data->>'reason',''));
   IF length(v_reason)<3 OR length(v_reason)>300 THEN RAISE EXCEPTION 'Motivo obligatorio'; END IF;
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
     WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL OR v_order->>'status'<>'pending' THEN RAISE EXCEPTION 'Solo pedidos pendientes'; END IF;
   outrow:=v_order||jsonb_build_object('status','cancelled','cancelReason',v_reason,'cancelledBy',u::text,'version',coalesce((v_order->>'version')::int,0)+1);
   data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),false);

 ELSIF p_action='set_discount_v5' THEN
   IF prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? 'sales_discount') THEN RAISE EXCEPTION 'Descuento requiere autorización'; END IF;
   v_id:=p_data->>'orderId';
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL OR v_order->>'status'<>'pending' THEN RAISE EXCEPTION 'Pedido no editable'; END IF;
   IF coalesce(p_data->>'percent','') !~ '^[0-9]{1,3}$' OR (p_data->>'percent')::int>100 THEN RAISE EXCEPTION 'Descuento inválido'; END IF;
   v_qty:=(p_data->>'percent')::numeric;
   IF coalesce(p_data->>'version','') !~ '^[0-9]{1,9}$' OR (p_data->>'version')::int<>coalesce((v_order->>'version')::int,0) THEN RAISE EXCEPTION 'Pedido cambió; vuelve a autorizar'; END IF;
   outrow:=v_order||jsonb_build_object('discountPercent',v_qty,'discountItems',v_order->'items','discountAuthorizedBy',u::text,'discountAt',v_now,'version',coalesce((v_order->>'version')::int,0)+1);
   data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),true);
 ELSIF p_action='pay_order' THEN
   v_id:=p_data->>'orderId';
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
      WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL OR v_order->>'status'<>'pending' THEN RAISE EXCEPTION 'Pedido ya pagado o inexistente'; END IF;
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'sessions','[]'::jsonb)) s
     WHERE coalesce(s->>'branchId','central')=b AND s->>'closedAt' IS NULL) THEN RAISE EXCEPTION 'Abre caja para cobrar'; END IF;
   v_usd:=0;
   FOR x IN SELECT value FROM jsonb_array_elements(v_order->'items') LOOP
      SELECT p INTO y FROM jsonb_array_elements(data->'products') p WHERE p->>'id'=x->>'productId' LIMIT 1;
      IF y IS NULL THEN RAISE EXCEPTION 'Producto desconocido'; END IF;
      v_usd:=v_usd + (x->>'qty')::numeric * (x->>'price')::numeric;
      FOR z IN SELECT value FROM jsonb_array_elements(coalesce(y->'recipe','[]'::jsonb)) LOOP
        v_id:=z->>'ingredientId';v_qty:=(z->>'quantity')::numeric*(x->>'qty')::numeric;
        IF v_qty<=0 THEN RAISE EXCEPTION 'Cantidad de receta inválida'; END IF;
        v_require:=jsonb_set(v_require,ARRAY[v_id],to_jsonb(coalesce((v_require->>v_id)::numeric,0)+v_qty),true);
      END LOOP;
   END LOOP;
   IF coalesce((v_order->>'discountPercent')::numeric,0)>0 AND (v_order->'discountItems' IS DISTINCT FROM v_order->'items' OR coalesce(v_order->>'discountAuthorizedBy','')='') THEN RAISE EXCEPTION 'El descuento debe volver a autorizarse'; END IF;
   v_usd:=round(v_usd,2);v_usd:=v_usd-round(v_usd*coalesce((v_order->>'discountPercent')::numeric,0)/100,2)+coalesce((v_order->>'customerFeeCents')::numeric,0)/100;v_rate:=nullif(data #>> '{settings,bsPerUsd}','')::numeric;
   IF jsonb_typeof(p_data->'payments')<>'array' OR (jsonb_array_length(p_data->'payments')<1 AND v_usd<>0) OR (jsonb_array_length(p_data->'payments')>0 AND v_usd=0) OR jsonb_array_length(p_data->'payments')>8
     THEN RAISE EXCEPTION 'Pagos inválidos'; END IF;
   v_paid:=0;v_rows:='[]'::jsonb;
   FOR x IN SELECT value FROM jsonb_array_elements(p_data->'payments') LOOP
     v_type:=x->>'method';
     IF v_type NOT IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs','Efectivo USD','Zelle','Zinli') THEN RAISE EXCEPTION 'Método de pago inválido'; END IF;
     IF v_type='Pago móvil' AND btrim(coalesce(x->>'reference','')) !~ '^[0-9]{4}$' THEN
       RAISE EXCEPTION 'Pago móvil: ingresa los cuatro últimos dígitos de la referencia.';
     END IF;
     IF coalesce(x->>'amountEntered','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR (x->>'amountEntered')::numeric<=0 THEN RAISE EXCEPTION 'Monto recibido inválido'; END IF;
     v_qty:=(x->>'amountEntered')::numeric;
     IF v_type IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs') THEN
       IF v_rate IS NULL OR v_rate<=0 OR coalesce(data #>> '{settings,bcvRateMeta,consultadoEn}','')='' OR coalesce(data #>> '{settings,bcvRateMeta,moneda}','')<>'EUR' THEN RAISE EXCEPTION 'Tasa BCV no verificada'; END IF;
       v_price:=round(v_qty/v_rate,2);
     ELSE v_price:=round(v_qty,2); END IF;
     v_paid:=v_paid+v_price;
     v_payment:=jsonb_build_object('id',gen_random_uuid()::text,'method',v_type,'amountEntered',v_qty,'equivalentUsd',v_price,
        'amountUsd',v_price,'currency',case when v_type IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs') then 'Bs' else 'USD' end,
        'reference',left(coalesce(x->>'reference',''),64),'changeUsd',0,'changeBs',0,'cashImpactUsd',case when v_type='Efectivo USD' then v_qty else 0 end,
        'cashImpactBs',case when v_type='Efectivo Bs' then v_qty else 0 end);
     v_rows:=v_rows||jsonb_build_array(v_payment);
   END LOOP;
   v_over:=round(v_paid-v_usd,2);
   IF v_over < -0.01 THEN RAISE EXCEPTION 'El pago no cubre el pedido'; END IF;
   IF v_over>0.01 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_rows) p WHERE p->>'method' IN ('Efectivo Bs','Efectivo USD'))
      THEN RAISE EXCEPTION 'Solo se entrega vuelto sobre efectivo'; END IF;
   -- Calcula el vuelto usando las líneas de efectivo recibidas. Nunca acepta importes aplicados enviados por el cliente.
   v_payment:='[]'::jsonb;
   FOR x IN SELECT value FROM jsonb_array_elements(v_rows) LOOP
     v_applied:=(x->>'amountUsd')::numeric;v_change:=0;
     IF x->>'method' IN ('Efectivo Bs','Efectivo USD') AND v_over>0 THEN
       v_change:=least(v_applied,v_over);v_applied:=v_applied-v_change;v_over:=v_over-v_change;
     END IF;
     x:=jsonb_set(x,'{amountUsd}',to_jsonb(round(v_applied,2)),true);
     IF x->>'method'='Efectivo USD' THEN
       x:=x||jsonb_build_object('changeUsd',round(v_change,2),'cashImpactUsd',round((x->>'amountEntered')::numeric-v_change,2));
     ELSIF x->>'method'='Efectivo Bs' THEN
       x:=x||jsonb_build_object('changeBs',round(v_change*v_rate,2),'cashImpactBs',round((x->>'amountEntered')::numeric-v_change*v_rate,2));
     END IF;
     v_payment:=v_payment||jsonb_build_array(x);
   END LOOP;
   IF v_over>0.02 THEN RAISE EXCEPTION 'Vuelto no cubierto con efectivo'; END IF;
   IF abs((SELECT coalesce(sum((p->>'amountUsd')::numeric),0) FROM jsonb_array_elements(v_payment) p)-v_usd)>0.02
     THEN RAISE EXCEPTION 'Error al conciliar el cobro'; END IF;
   -- Descontar ingredientes y registrar movimientos del pedido como una sola transacción.
   FOR v_rec IN SELECT key,value FROM jsonb_each(v_require) LOOP
     v_id:=v_rec.key;v_qty:=(v_rec.value #>> '{}')::numeric;
     SELECT i INTO y FROM jsonb_array_elements(data->'ingredients') i WHERE i->>'id'=v_id LIMIT 1;
     IF y IS NULL THEN RAISE EXCEPTION 'Ingrediente de receta desconocido'; END IF;
     v_old:=coalesce((y->>'stock')::numeric,0);
     IF v_old<v_qty THEN RAISE EXCEPTION 'Inventario insuficiente: %',y->>'name'; END IF;
     v_new:=round(v_old-v_qty,4);
     data:=jsonb_set(data,'{ingredients}',(SELECT jsonb_agg(case when i->>'id'=v_id then jsonb_set(i,'{stock}',to_jsonb(v_new),true) else i end)
         FROM jsonb_array_elements(data->'ingredients') i),true);
     v_cost:=v_cost + v_qty*coalesce((y->>'unitCostUsd')::numeric,0);
     data:=jsonb_set(data,'{stockMovements}',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,
       'at',v_now,'ingredientId',v_id,'qty',-v_qty,'reason','Venta # '||right(p_data->>'orderId',6),'type','venta','by',u::text,'branchId',b))||coalesce(data->'stockMovements','[]'::jsonb),true);
   END LOOP;
   v_collect:=v_order->>'origin'='delivery' AND coalesce(p_data->>'collectUsdOnDelivery','false')='true';
   v_due:=0;
   IF v_collect THEN
     SELECT coalesce(sum((p->>'cashImpactUsd')::numeric),0) INTO v_due FROM jsonb_array_elements(v_payment) p;
     IF v_due<=0 THEN RAISE EXCEPTION 'No hay dólares físicos por cobrar'; END IF;
     SELECT jsonb_agg(CASE WHEN p->>'method'='Efectivo USD' THEN p||jsonb_build_object('cashImpactUsd',0,'collectOnDelivery',true) ELSE p END) INTO v_payment FROM jsonb_array_elements(v_payment) p;
   END IF;
   v_id:=p_data->>'orderId';
   outrow:=v_order||jsonb_build_object('cashUsdCents',round(v_due*100),'receivedCents',0,'status','approved','paidAt',v_now,'payments',v_payment,
      'payMethod',case when jsonb_array_length(v_payment)=0 then 'Cortesía autorizada' when jsonb_array_length(v_payment)>1 then 'Mixto' else v_payment->0->>'method' end,
      'estimatedRecipeCostUsd',round(v_cost,2),'estimatedGrossMarginUsd',round(v_usd-v_cost,2),'cashierId',u::text,
      'version',coalesce((v_order->>'version')::int,0)+1,
      'rateSnapshot',jsonb_build_object('bsPerUsd',v_rate,'meta',data #> '{settings,bcvRateMeta}'));
   data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),true);

 ELSIF p_action='order_status' THEN
   v_id:=p_data->>'orderId';v_type:=p_data->>'status';
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
      WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL THEN RAISE EXCEPTION 'Pedido de otra sucursal o inexistente'; END IF;
   IF v_type='delivered' AND coalesce(v_order->>'driverId','')<>'' THEN RAISE EXCEPTION 'Entrega reservada al repartidor asignado'; END IF;
   IF v_type='delivered' AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(data->'trips','[]'::jsonb)) trip,
           jsonb_array_elements_text(coalesce(trip->'orderIds','[]'::jsonb)) trip_order
      WHERE trip_order=v_id AND trip->>'status'='assigned'
   ) THEN RAISE EXCEPTION 'Pedido asignado a viaje. Confirma la entrega desde Delivery.'; END IF;
   IF NOT ((v_order->>'status'='approved' AND v_type='preparing' AND v_key='cocina') OR
      (v_order->>'status'='preparing' AND v_type='ready' AND v_key='cocina') OR
      (v_order->>'status'='ready' AND v_type='delivered' AND v_key='ventas')) THEN
      RAISE EXCEPTION 'Cambio de estado no permitido'; END IF;
   outrow:=v_order||jsonb_build_object('status',v_type,'version',coalesce((v_order->>'version')::int,0)+1);
   IF v_type='ready' THEN outrow:=outrow||jsonb_build_object('readyAt',v_now); END IF;
   IF v_type='delivered' THEN outrow:=outrow||jsonb_build_object('deliveredAt',v_now,'deliveredBy',u::text); END IF;
   data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),true);

 ELSIF p_action='stock_move' THEN
   v_id:=p_data->>'ingredientId';v_type:=p_data->>'kind';v_reason:=btrim(coalesce(p_data->>'reason',''));
   IF v_type NOT IN ('entrada','salida','merma') OR length(v_reason)<3 OR length(v_reason)>250
      OR coalesce(p_data->>'quantity','') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' OR (p_data->>'quantity')::numeric<=0
     THEN RAISE EXCEPTION 'Movimiento inválido'; END IF;
   SELECT i INTO y FROM jsonb_array_elements(data->'ingredients') i WHERE i->>'id'=v_id LIMIT 1;
   IF y IS NULL THEN RAISE EXCEPTION 'Ingrediente inexistente'; END IF;
   v_delta:=(p_data->>'quantity')::numeric * CASE WHEN v_type='entrada' THEN 1 ELSE -1 END;
   v_old:=coalesce((y->>'stock')::numeric,0);
   v_new:=v_old+v_delta;
   IF v_new<0 THEN RAISE EXCEPTION 'Inventario insuficiente'; END IF;
   data:=jsonb_set(data,'{ingredients}',(SELECT jsonb_agg(CASE WHEN i->>'id'=v_id THEN jsonb_set(i,'{stock}',to_jsonb(v_new),true) ELSE i END) FROM jsonb_array_elements(data->'ingredients') i),true);
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'at',v_now,'ingredientId',v_id,'qty',v_delta,'reason',v_reason,
      'type',v_type,'by',u::text,'branchId',b);
   data:=jsonb_set(data,'{stockMovements}',jsonb_build_array(outrow)||coalesce(data->'stockMovements','[]'::jsonb),true);

 ELSIF p_action='new_ingredient' THEN
   v_reason:=btrim(coalesce(p_data->>'name',''));
   IF length(v_reason)<2 OR length(v_reason)>120 OR p_data->>'unit' NOT IN ('g','kg','ml','l','unidad') THEN RAISE EXCEPTION 'Ingrediente inválido'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(data->'ingredients') i WHERE lower(i->>'name')=lower(v_reason)) THEN RAISE EXCEPTION 'Ya existe ingrediente'; END IF;
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'name',v_reason,'unit',p_data->>'unit','stock',0,'min',0,'unitCostUsd',0);
   data:=jsonb_set(data,'{ingredients}',coalesce(data->'ingredients','[]'::jsonb)||jsonb_build_array(outrow),true);

 ELSIF p_action='stock_close' THEN
   v_rows:='[]'::jsonb;
   FOR x IN SELECT value FROM jsonb_array_elements(coalesce(data->'ingredients','[]'::jsonb)) LOOP
     v_id:=x->>'id';v_qty:=coalesce((x->>'stock')::numeric,0);
     v_rows:=v_rows||jsonb_build_array(jsonb_build_object('id',v_id,'qty',v_qty));
   END LOOP;
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'at',v_now,'branchId',b,'by',u::text,'stocks',v_rows);
   data:=jsonb_set(data,'{inventoryClosings}',jsonb_build_array(outrow)||coalesce(data->'inventoryClosings','[]'::jsonb),true);

 ELSIF p_action='delivery_settle_batch_v5' THEN
   IF prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? 'delivery_settle') THEN RAISE EXCEPTION 'Liquidación no autorizada'; END IF;
   IF jsonb_typeof(p_data->'orderIds') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'orderIds')<1 OR jsonb_array_length(p_data->'orderIds')>50 THEN RAISE EXCEPTION 'Selecciona de 1 a 50 carreras'; END IF;
   IF (SELECT count(distinct value) FROM jsonb_array_elements_text(p_data->'orderIds'))<>jsonb_array_length(p_data->'orderIds') THEN RAISE EXCEPTION 'Carreras repetidas'; END IF;
   v_driver_id:=p_data->>'driverId';v_currency:=p_data->>'currency';v_rows:='[]'::jsonb;
   IF v_driver_id IS NULL OR v_currency IS NULL THEN RAISE EXCEPTION 'Repartidor y moneda requeridos'; END IF;
   FOR v_trip_order_id IN SELECT value FROM jsonb_array_elements_text(p_data->'orderIds') LOOP
     IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(data->'orders') o WHERE o->>'id'=v_trip_order_id AND o->>'driverId'=v_driver_id AND o->>'driverCurrency'=v_currency AND o->>'branchId'=b) THEN RAISE EXCEPTION 'Carreras de otro repartidor, moneda o sucursal'; END IF;
     x:=public.keiko_operate('delivery_settle_v5',jsonb_build_object('orderId',v_trip_order_id,'branchId',b,'method',p_data->>'method'),gen_random_uuid());
     v_rows:=v_rows||jsonb_build_array(x->'result');
   END LOOP;
   -- Las operaciones anidadas escribieron el estado bajo el mismo lock. No sobrescribir.
   SELECT revision INTO v_revision FROM public.keiko_app_state WHERE id='primary';
   v_result:=jsonb_build_object('revision',v_revision,'result',jsonb_build_object('orders',v_rows));
   INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result) VALUES(p_request_id,u,p_action,v_result);
   RETURN v_result;

 ELSIF p_action IN ('delivery_quote_v5','delivery_assign_v5','delivery_reassign_v5','delivery_status_v5','delivery_receive_v5','delivery_settle_v5') THEN
   v_id:=p_data->>'orderId';
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
     WHERE o->>'id'=v_id AND o->>'origin'='delivery' AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL THEN RAISE EXCEPTION 'Pedido delivery inexistente'; END IF;
   IF p_action='delivery_quote_v5' THEN
     IF v_order->>'status'<>'pending' THEN RAISE EXCEPTION 'El recargo debe acordarse antes del pago'; END IF;
     v_type:=p_data->>'route'; v_reason:=btrim(coalesce(p_data->>'reason',''));
     IF v_type IS NULL OR v_type NOT IN ('normal','extended') OR coalesce(p_data->>'feeCents','') !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'Recargo inválido'; END IF;
     v_fee:=(p_data->>'feeCents')::numeric;
     IF (v_type='normal' AND v_fee<>0) OR (v_type='extended' AND length(v_reason)<3) THEN RAISE EXCEPTION 'Solo rutas extendidas justificadas pueden tener recargo'; END IF;
     outrow:=v_order||jsonb_build_object('route',v_type,'customerFeeCents',v_fee,'routeReason',v_reason,'routeQuotedBy',u::text,'version',coalesce((v_order->>'version')::int,0)+1);
   ELSIF p_action IN ('delivery_assign_v5','delivery_reassign_v5') THEN
     IF v_order->>'status'<>'ready' OR coalesce(v_order->>'deliveryStatus','')='delivered' THEN RAISE EXCEPTION 'Pedido no reasignable'; END IF;
     IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'trips','[]'::jsonb)) t,jsonb_array_elements_text(coalesce(t->'orderIds','[]'::jsonb)) oi WHERE oi=v_id) THEN RAISE EXCEPTION 'Pedido de viaje anterior: revisar legado'; END IF;
     IF p_action='delivery_assign_v5' AND coalesce(v_order->>'driverId','')<>'' THEN RAISE EXCEPTION 'Ya asignado'; END IF;
     IF p_action='delivery_reassign_v5' AND (coalesce(v_order->>'driverId','')='' OR (prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? 'delivery_reassign'))) THEN RAISE EXCEPTION 'Reasignación no autorizada'; END IF;
     v_driver:=(p_data->>'driverId')::uuid;
     IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=v_driver AND p.active AND p.role='delivery' AND EXISTS(SELECT 1 FROM keiko_private.work_jornadas j WHERE j.user_id=p.id AND j.branch_id=b AND j.work_day=(now() AT TIME ZONE 'America/Caracas')::date)) THEN RAISE EXCEPTION 'Repartidor no disponible'; END IF;
     v_currency:=p_data->>'currency';
     IF v_currency IS NULL OR v_currency NOT IN ('USD','VES') OR coalesce(p_data->>'feeCents','') !~ '^[0-9]{1,9}$' OR (p_data->>'feeCents')::numeric<=0 THEN RAISE EXCEPTION 'Tarifa inválida'; END IF;
     v_fee:=(p_data->>'feeCents')::numeric;
     outrow:=v_order||jsonb_build_object('driverId',v_driver::text,'driverFeeCents',v_fee,'driverCurrency',v_currency,'deliveryStatus','assigned','assignedBy',u::text,'assignedAt',v_now,'version',coalesce((v_order->>'version')::int,0)+1);
     IF p_action='delivery_reassign_v5' THEN
       outrow:=outrow||jsonb_build_object('reassignments',coalesce(v_order->'reassignments','[]'::jsonb)||jsonb_build_array(jsonb_build_object('from',v_order->>'driverId','to',v_driver::text,'by',u::text,'at',v_now,'previousFeeCents',v_order->'driverFeeCents')));
     END IF;
   ELSIF p_action='delivery_status_v5' THEN
     IF prof.role<>'delivery' OR v_order->>'driverId' IS DISTINCT FROM u::text OR v_order->>'status'<>'ready' THEN RAISE EXCEPTION 'Pedido no asignado a este repartidor' USING ERRCODE='42501'; END IF;
     v_type:=p_data->>'status';
     IF NOT ((v_order->>'deliveryStatus'='assigned' AND v_type='on_way') OR (v_order->>'deliveryStatus' IN ('assigned','on_way') AND v_type='delivered')) THEN RAISE EXCEPTION 'Cambio de estado inválido'; END IF;
     outrow:=v_order||jsonb_build_object('deliveryStatus',v_type,'version',coalesce((v_order->>'version')::int,0)+1);
     IF v_type='delivered' THEN outrow:=outrow||jsonb_build_object('status','delivered','deliveredAt',v_now,'deliveredBy',u::text); END IF;
   ELSIF p_action='delivery_receive_v5' THEN
     IF v_order->>'deliveryStatus'<>'delivered' OR v_order->>'status'<>'delivered' THEN RAISE EXCEPTION 'Entrega no confirmada'; END IF;
     v_due:=coalesce((v_order->>'cashUsdCents')::numeric,0);v_received:=coalesce((v_order->>'receivedCents')::numeric,0);
     IF coalesce(p_data->>'amountCents','') !~ '^[0-9]{1,9}$' OR (p_data->>'amountCents')::numeric<=0 OR (p_data->>'amountCents')::numeric>v_due-v_received THEN RAISE EXCEPTION 'Monto excede saldo pendiente'; END IF;
     v_qty:=(p_data->>'amountCents')::numeric;
     SELECT s INTO v_session FROM jsonb_array_elements(coalesce(data->'sessions','[]'::jsonb)) s WHERE coalesce(s->>'branchId','central')=b AND s->>'closedAt' IS NULL AND s->>'openedBy'=u::text LIMIT 1;
     IF v_session IS NULL THEN RAISE EXCEPTION 'Abre tu caja para recibir divisas'; END IF;
     v_session:=jsonb_set(v_session,'{movements}',coalesce(v_session->'movements','[]'::jsonb)||jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'date',v_now,'type','in','currency','USD','amount',v_qty/100,'reason','Recepción delivery '||v_id,'orderId',v_id,'by',u::text)),true);
     data:=jsonb_set(data,'{sessions}',(SELECT jsonb_agg(CASE WHEN s->>'id'=v_session->>'id' THEN v_session ELSE s END) FROM jsonb_array_elements(data->'sessions') s),true);
     outrow:=v_order||jsonb_build_object('receivedCents',v_received+v_qty,'receivedBy',u::text,'receivedAt',v_now);
   ELSE
     IF prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? 'delivery_settle') THEN RAISE EXCEPTION 'Liquidación no autorizada'; END IF;
     IF v_order->>'deliveryStatus'<>'delivered' OR v_order->>'status'<>'delivered' OR coalesce(v_order->>'settled','false')='true' OR coalesce((v_order->>'cashUsdCents')::numeric,0)<>coalesce((v_order->>'receivedCents')::numeric,0) THEN RAISE EXCEPTION 'Carrera pendiente o ya liquidada'; END IF;
     v_fee:=coalesce((v_order->>'driverFeeCents')::numeric,0);v_currency:=v_order->>'driverCurrency';v_method:=p_data->>'method';
     IF v_fee<=0 OR NOT coalesce((v_currency='USD' AND v_method IN ('Efectivo USD','Zelle','Zinli')) OR (v_currency='VES' AND v_method IN ('Efectivo Bs','Pago móvil','Transferencia','Punto de venta')),false) THEN RAISE EXCEPTION 'Forma de pago inválida'; END IF;
     IF v_method IN ('Efectivo USD','Efectivo Bs') THEN
       SELECT s INTO v_session FROM jsonb_array_elements(coalesce(data->'sessions','[]'::jsonb)) s WHERE coalesce(s->>'branchId','central')=b AND s->>'closedAt' IS NULL LIMIT 1;
       IF v_session IS NULL THEN RAISE EXCEPTION 'Caja abierta requerida'; END IF;
       v_type:=CASE WHEN v_currency='USD' THEN 'USD' ELSE 'Bs' END;
       SELECT coalesce(sum((p->>CASE WHEN v_type='USD' THEN 'cashImpactUsd' ELSE 'cashImpactBs' END)::numeric),0) INTO v_paid FROM jsonb_array_elements(data->'orders') o,jsonb_array_elements(coalesce(o->'payments','[]'::jsonb)) p WHERE o->>'branchId'=b AND o->>'paidAt'>=v_session->>'openedAt';
       SELECT coalesce(sum((CASE WHEN m->>'type'='in' THEN 1 ELSE -1 END)*(m->>'amount')::numeric),0) INTO v_over FROM jsonb_array_elements(coalesce(v_session->'movements','[]'::jsonb)) m WHERE m->>'currency'=v_type;
       v_expected_usd:=coalesce((v_session->>CASE WHEN v_type='USD' THEN 'openingUsd' ELSE 'openingBs' END)::numeric,0)+v_paid+v_over;
       IF v_expected_usd<v_fee/100 THEN RAISE EXCEPTION 'Efectivo insuficiente'; END IF;
       v_session:=jsonb_set(v_session,'{movements}',coalesce(v_session->'movements','[]'::jsonb)||jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'date',v_now,'type','out','currency',v_type,'amount',v_fee/100,'reason','Liquidación delivery '||v_id,'orderId',v_id,'by',u::text)),true);
       data:=jsonb_set(data,'{sessions}',(SELECT jsonb_agg(CASE WHEN s->>'id'=v_session->>'id' THEN v_session ELSE s END) FROM jsonb_array_elements(data->'sessions') s),true);
     END IF;
     outrow:=v_order||jsonb_build_object('settled',true,'settledBy',u::text,'settledAt',v_now,'settledMethod',v_method);
   END IF;
   data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),true);

 ELSIF p_action='assign_trip' THEN
   v_driver_id:=p_data->>'driverId';
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'employees','[]'::jsonb)) e
       WHERE e->>'id'=v_driver_id AND e->>'active'='true' AND coalesce(e->>'branchId','central')=b) THEN RAISE EXCEPTION 'Repartidor no disponible'; END IF;
   IF jsonb_typeof(p_data->'orderIds')<>'array' OR jsonb_array_length(p_data->'orderIds')<1 OR jsonb_array_length(p_data->'orderIds')>12 THEN RAISE EXCEPTION 'Pedidos inválidos'; END IF;
   IF (SELECT count(distinct value) FROM jsonb_array_elements_text(p_data->'orderIds')) <> jsonb_array_length(p_data->'orderIds') THEN RAISE EXCEPTION 'Pedidos repetidos'; END IF;
   FOR x IN SELECT value FROM jsonb_array_elements(p_data->'orderIds') LOOP
     v_id:=x #>> '{}';
     IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(data->'orders') o
       WHERE o->>'id'=v_id AND o->>'origin'='delivery' AND o->>'status'='ready' AND coalesce(o->>'branchId','central')=b)
       THEN RAISE EXCEPTION 'Solo pedidos de delivery listos'; END IF;
     IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'trips','[]'::jsonb)) t,
        jsonb_array_elements_text(coalesce(t->'orderIds','[]'::jsonb)) oi WHERE oi=v_id)
       THEN RAISE EXCEPTION 'Pedido ya asignado'; END IF;
   END LOOP;
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'branchId',b,'driverId',v_driver_id,'orderIds',p_data->'orderIds',
      'createdAt',v_now,'assignedBy',u::text,'status','assigned');
   data:=jsonb_set(data,'{trips}',jsonb_build_array(outrow)||coalesce(data->'trips','[]'::jsonb),true);

 ELSIF p_action='trip_delivered' THEN
   v_id:=p_data->>'tripId';
   SELECT t INTO outrow FROM jsonb_array_elements(coalesce(data->'trips','[]'::jsonb)) t
     WHERE t->>'id'=v_id AND coalesce(t->>'branchId','central')=b AND t->>'status'='assigned' LIMIT 1;
   IF outrow IS NULL THEN RAISE EXCEPTION 'Viaje inexistente o entregado'; END IF;
   IF jsonb_typeof(outrow->'orderIds') <> 'array' OR jsonb_array_length(outrow->'orderIds')=0 THEN
     RAISE EXCEPTION 'Viaje sin pedidos'; END IF;
   -- Todos los pedidos deben seguir listos en esta sucursal. Si uno falla, no se
   -- entrega ni el viaje ni sus pedidos (una sola transacción bajo el mismo lock).
   FOR v_trip_order_id IN SELECT value FROM jsonb_array_elements_text(outrow->'orderIds') LOOP
     IF NOT EXISTS(
       SELECT 1 FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
       WHERE o->>'id'=v_trip_order_id AND coalesce(o->>'branchId','central')=b
         AND o->>'origin'='delivery' AND o->>'status'='ready'
     ) THEN RAISE EXCEPTION 'Un pedido del viaje ya no está listo o pertenece a otra sucursal'; END IF;
   END LOOP;
   v_rows := outrow->'orderIds';
   data:=jsonb_set(data,'{orders}',(
     SELECT jsonb_agg(CASE WHEN o->>'id' IN (
        SELECT value FROM jsonb_array_elements_text(v_rows)
       ) THEN o||jsonb_build_object('status','delivered','deliveredAt',v_now,
            'deliveredBy',u::text,'version',coalesce((o->>'version')::int,0)+1)
       ELSE o END)
     FROM jsonb_array_elements(data->'orders') o
   ),true);
   outrow:=outrow||jsonb_build_object('status','delivered','deliveredAt',v_now,'deliveredBy',u::text);
   data:=jsonb_set(data,'{trips}',(SELECT jsonb_agg(CASE WHEN t->>'id'=v_id THEN outrow ELSE t END)
       FROM jsonb_array_elements(data->'trips') t),true);

 ELSIF p_action='extra_trip' THEN
   v_id:=p_data->>'driverId';v_reason:=btrim(coalesce(p_data->>'description',''));
   IF length(v_reason)<4 OR length(v_reason)>300 OR coalesce(p_data->>'feeBs','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$'
     OR (p_data->>'feeBs')::numeric<=0 THEN RAISE EXCEPTION 'Carrera adicional inválida'; END IF;
   IF NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(coalesce(data->'employees','[]'::jsonb)) employee
     WHERE employee->>'id'=v_id AND employee->>'active'='true'
       AND coalesce(employee->>'branchId','central')=b
   ) THEN RAISE EXCEPTION 'Repartidor no disponible o de otra sucursal'; END IF;
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'at',v_now,'driverId',v_id,'branchId',b,'description',v_reason,
     'feeBs',(p_data->>'feeBs')::numeric,'by',u::text);
   data:=jsonb_set(data,'{extraTrips}',jsonb_build_array(outrow)||coalesce(data->'extraTrips','[]'::jsonb),true);
 END IF;
 -- Data is updated only if the command validates completely. Any exception rolls back all fields.
 UPDATE public.keiko_app_state SET payload=data,revision=revision+1,updated_at=now(),updated_by=u
    WHERE id='primary' RETURNING revision INTO v_revision;
 v_result:=jsonb_build_object('revision',v_revision,'result',coalesce(outrow,'{}'::jsonb));
 INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result)
   VALUES(p_request_id,u,p_action,v_result);
 RETURN v_result;
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_operator_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user uuid := (SELECT auth.uid()); p public.profiles%ROWTYPE; st jsonb; b text; v_result jsonb; rev bigint; j jsonb;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=v_user AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuario sin perfil activo' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary';
 IF st IS NULL THEN RAISE EXCEPTION 'Sistema sin inicializar'; END IF;
 j:=keiko_private.jornada_actual(v_user);
 IF p.role='owner' THEN RETURN jsonb_build_object('payload',st||jsonb_build_object('workSession',j,'deliveryDrivers',keiko_private.jornada_drivers(NULL)),'revision',rev); END IF;
 b := coalesce(keiko_private.jornada_sede(v_user),'__no_jornada__');
 IF p.role='delivery' THEN
   RETURN jsonb_build_object('revision',rev,'payload',jsonb_build_object(
      'settings',jsonb_build_object('businessName',st#>>'{settings,businessName}','activeBranchId',nullif(b,'__no_jornada__')),
      'workSession',j,'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s->'id','name',s->'name','active',s->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]'::jsonb)) s WHERE s->>'active'='true'),'[]'::jsonb),
      'deliveryDrivers','[]'::jsonb,
     'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','branchId',o->'branchId','origin',o->'origin','status',o->'status','deliveryStatus',o->'deliveryStatus','driverId',o->'driverId','customer',o->'customer','address',o->'address','phone',o->'phone','items',o->'items','driverFeeCents',o->'driverFeeCents','driverCurrency',o->'driverCurrency','cashUsdCents',o->'cashUsdCents','receivedCents',o->'receivedCents','settled',o->'settled','assignedAt',o->'assignedAt')) FROM jsonb_array_elements(coalesce(st->'orders','[]'::jsonb)) o WHERE o->>'driverId'=v_user::text AND o->>'branchId'=b AND o->>'origin'='delivery'),'[]'::jsonb),
      'tables','[]'::jsonb,'products','[]'::jsonb,'ingredients','[]'::jsonb,'sessions','[]'::jsonb,'stockMovements','[]'::jsonb,'employees','[]'::jsonb,'trips','[]'::jsonb,'extraTrips','[]'::jsonb,'payroll','[]'::jsonb,'employeePurchases','[]'::jsonb,'attendance','[]'::jsonb,'authorizations','[]'::jsonb,'inventoryClosings','[]'::jsonb,'fxTrades','[]'::jsonb));
 END IF;
 -- Staff and managers receive only their authorized branch's sections.
 IF true THEN

   v_result:=jsonb_build_object(
     'settings', jsonb_build_object('businessName', st #>> '{settings,businessName}', 'whatsapp', coalesce(st #>> '{settings,whatsapp}',''),
           'bsPerUsd',st #> '{settings,bsPerUsd}', 'bcvRateMeta',st #> '{settings,bcvRateMeta}','activeBranchId',nullif(b,'__no_jornada__')),
     'workSession',j,'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s->'id','name',s->'name','active',s->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]'::jsonb)) s WHERE s->>'active'='true'),'[]'::jsonb),
     'deliveryDrivers',CASE WHEN p.permissions ? 'delivery' THEN keiko_private.jornada_drivers(b) ELSE '[]'::jsonb END,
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
       'workSession',j,'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x->'id','name',x->'name','active',x->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]')) x WHERE p.role='manager' OR x->>'id'=b),'[]'),
       'allBranches',p.role='manager',
       'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','branchId',coalesce(o->'branchId','"central"'::jsonb),'paidAt',o->'paidAt','status',o->'status','discountPercent',o->'discountPercent','customerFeeCents',o->'customerFeeCents','items',coalesce((SELECT jsonb_agg(jsonb_build_object('qty',i->'qty','price',i->'price')) FROM jsonb_array_elements(coalesce(o->'items','[]')) i),'[]'),'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('method',pay->'method','amountUsd',pay->'amountUsd')) FROM jsonb_array_elements(coalesce(o->'payments','[]')) pay),'[]'))) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'paidAt' IS NOT NULL AND (p.role='manager' OR coalesce(o->>'branchId','central')=b)),'[]'),
       'stockMovements',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m->'id','at',m->'at','branchId',m->'branchId')) FROM jsonb_array_elements(coalesce(st->'stockMovements','[]')) m WHERE p.role='manager' OR m->>'branchId'=b),'[]')
     ));
   END IF;
   st:=v_result;
 END IF;
 RETURN jsonb_build_object('payload',st,'revision',rev);
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_public_submit_order(p_token uuid, p_items jsonb, p_receipt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE state jsonb; tables jsonb; orders jsonb; table_row jsonb; items jsonb;
  order_row jsonb; existing jsonb; branch text; v_count int; order_id uuid;
BEGIN
  IF p_token IS NULL OR p_receipt IS NULL THEN RAISE EXCEPTION 'QR o pedido inválido'; END IF;
  SELECT payload INTO state FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Menú no configurado'; END IF;
  tables:=CASE WHEN jsonb_typeof(state->'tables')='array' THEN state->'tables' ELSE '[]'::jsonb END;
  orders:=CASE WHEN jsonb_typeof(state->'orders')='array' THEN state->'orders' ELSE '[]'::jsonb END;
  SELECT t INTO table_row FROM jsonb_array_elements(tables) t
    WHERE t->>'qrToken'=p_token::text AND t->>'active'='true' LIMIT 1;
  IF table_row IS NULL THEN RAISE EXCEPTION 'Mesa no válida o QR desactivado'; END IF;
  SELECT o INTO existing FROM jsonb_array_elements(orders) o
    WHERE o->>'editToken'=p_receipt::text LIMIT 1;
  IF existing IS NOT NULL THEN RETURN existing; END IF;
  SELECT count(*) INTO v_count FROM jsonb_array_elements(orders) o
    WHERE o->>'tableId'=table_row->>'id' AND o->>'status'='pending';
  IF v_count>=20 THEN RAISE EXCEPTION 'Demasiados pedidos pendientes en la mesa'; END IF;
  items:=keiko_private.canonical_cart(state->'products',p_items);
  INSERT INTO keiko_private.qr_request_limits(token,minute_bucket,request_count)
    VALUES(p_token,date_trunc('minute',now()),1)
    ON CONFLICT(token,minute_bucket) DO UPDATE
      SET request_count=keiko_private.qr_request_limits.request_count+1
    RETURNING request_count INTO v_count;
  IF v_count>5 THEN RAISE EXCEPTION 'Demasiadas solicitudes. Inténtalo más tarde'; END IF;
  branch:=coalesce(table_row->>'branchId','central');
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(state->'branches','[]')) b WHERE b->>'id'=branch AND b->>'active'='true') THEN RAISE EXCEPTION 'Sede de mesa inactiva'; END IF;
  order_id:=gen_random_uuid();
  order_row:=jsonb_build_object(
    'id',order_id::text,'editToken',p_receipt::text,'items',items,
    'origin','mesa','tableId',table_row->>'id','status','pending',
    'createdAt',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'version',1,'branchId',branch
  );
  UPDATE public.keiko_app_state SET
    payload=jsonb_set(state,'{orders}',jsonb_build_array(order_row)||orders,true),
    revision=revision+1,updated_at=now(),updated_by=NULL
  WHERE id='primary';
  RETURN order_row;
END $function$;

CREATE OR REPLACE FUNCTION public.keiko_jornadas_hoy()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p public.profiles%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid() AND active;
 IF NOT FOUND OR (p.role<>'owner' AND NOT (p.role='manager' AND coalesce(p.permissions ? 'usuarios',false))) THEN
  RAISE EXCEPTION 'No autorizado para consultar jornadas' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('userId',j.user_id,'branchId',j.branch_id,'mode',j.mode,'day',j.work_day,'selectedAt',j.selected_at) ORDER BY j.selected_at DESC),'[]'::jsonb)
 INTO result FROM keiko_private.work_jornadas j JOIN public.profiles pr ON pr.id=j.user_id AND pr.active
 WHERE j.work_day=(now() AT TIME ZONE 'America/Caracas')::date;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.keiko_jornadas_hoy() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_jornadas_hoy() TO authenticated;
