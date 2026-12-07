-- V5.4 QA: narrow catalog operations. Never grant a non-owner full-state write.
CREATE OR REPLACE FUNCTION public.keiko_catalog_write(p_action text,p_data jsonb,p_expected_revision bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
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
   IF b IS NULL OR (p.role<>'owner' AND b IS DISTINCT FROM coalesce(nullif(p.branch_id,''),'central')) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(st->'branches') x WHERE x->>'id'=b AND x->>'active'='true') THEN RAISE EXCEPTION 'Sede no autorizada' USING ERRCODE='42501'; END IF;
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
END $fn$;
REVOKE ALL ON FUNCTION public.keiko_catalog_write(text,jsonb,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_catalog_write(text,jsonb,bigint) TO authenticated;
