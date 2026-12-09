-- V5.12 QA only. Install on disposable database after V5.11.
-- Atomic cash sale: never create an unpaid phantom order if payment fails.
CREATE OR REPLACE FUNCTION public.keiko_offline_cash_sale(p_data jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid:=auth.uid(); p public.profiles%ROWTYPE; st jsonb; rev bigint;
 b text; j jsonb; shift jsonb; captured timestamptz; origin text; table_id text; items jsonb; rowitem jsonb; product jsonb;
 q jsonb; total numeric:=0; rate numeric; uses_bs boolean; prior jsonb; result jsonb;
 created jsonb; paid jsonb; oid text; actual jsonb; now_day date:=(now() AT TIME ZONE 'America/Caracas')::date;
BEGIN
 IF u IS NULL OR p_request_id IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='42501'; END IF;
 IF p_data->>'userId' IS DISTINCT FROM u::text THEN RAISE EXCEPTION 'La venta pertenece a otra cuenta' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=u AND active;
 IF NOT FOUND OR (p.role<>'owner' AND NOT (coalesce(p.permissions,'[]'::jsonb)?'ventas')) THEN RAISE EXCEPTION 'Sin permiso de ventas' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Estado central no encontrado'; END IF;
 SELECT r.result INTO prior FROM keiko_private.operation_receipts r WHERE r.request_id=p_request_id AND r.actor_id=u AND r.action='offline_cash_sale';
 IF FOUND THEN
   IF prior->'request' IS DISTINCT FROM p_data THEN RAISE EXCEPTION 'Identificador de solicitud reutilizado con datos distintos' USING ERRCODE='23505'; END IF;
   RETURN prior-'request';
 END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts r WHERE r.request_id=p_request_id) THEN RAISE EXCEPTION 'Identificador de solicitud reutilizado' USING ERRCODE='23505'; END IF;
 PERFORM keiko_private.offline_review_guard(p_request_id,'offline_cash_sale',p_data);
 b:=p_data->>'branchId'; j:=keiko_private.jornada_actual(u);
 IF b IS NULL OR j->>'branchId' IS DISTINCT FROM b OR j->>'day' IS DISTINCT FROM p_data->>'workDay' OR p_data->>'workDay' IS DISTINCT FROM now_day::text THEN RAISE EXCEPTION 'Jornada cambió: requiere conciliación manual' USING ERRCODE='42501'; END IF;
 captured:=(p_data->>'capturedAt')::timestamptz;
 IF captured IS NULL OR captured>now()+interval '2 minutes' OR (captured AT TIME ZONE 'America/Caracas')::date<>now_day THEN RAISE EXCEPTION 'Fecha de captura requiere revisión'; END IF;
 SELECT s INTO shift FROM jsonb_array_elements(coalesce(st->'sessions','[]'::jsonb)) s WHERE s->>'id'=p_data->>'sessionId' AND s->>'branchId'=b AND s->>'openedBy'=u::text AND s->>'closedAt' IS NULL;
 IF shift IS NULL OR captured<(shift->>'openedAt')::timestamptz THEN RAISE EXCEPTION 'Caja cambió: requiere conciliación manual'; END IF;
 IF jsonb_typeof(p_data->'items') IS DISTINCT FROM 'array' OR jsonb_typeof(p_data->'payments') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'payments') NOT BETWEEN 1 AND 8 THEN RAISE EXCEPTION 'Venta incompleta'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'payments') x WHERE coalesce(x->>'method','') NOT IN ('Efectivo Bs','Efectivo USD')) THEN RAISE EXCEPTION 'Pago no permitido sin verificación online'; END IF;
 origin:=coalesce(p_data->>'origin','local');table_id:=nullif(p_data->>'tableId','');
 IF origin NOT IN ('local','delivery') THEN RAISE EXCEPTION 'Origen inválido';END IF;
 IF table_id IS NOT NULL AND (origin<>'local' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'tables','[]')) t WHERE t->>'id'=table_id AND t->>'active'='true' AND coalesce(t->>'branchId','central')=b)) THEN RAISE EXCEPTION 'Mesa cambió o no pertenece a la sede';END IF;
 IF origin='delivery' AND (length(btrim(coalesce(p_data->>'customer',''))) NOT BETWEEN 1 AND 100 OR length(btrim(coalesce(p_data->>'address',''))) NOT BETWEEN 1 AND 300 OR length(btrim(coalesce(p_data->>'phone',''))) NOT BETWEEN 1 AND 40) THEN RAISE EXCEPTION 'Datos de delivery inválidos';END IF;
 items:=keiko_private.canonical_cart(st->'products',p_data->'items');
 FOR rowitem IN SELECT value FROM jsonb_array_elements(p_data->'items') LOOP
   SELECT x INTO product FROM jsonb_array_elements(st->'products') x WHERE x->>'id'=rowitem->>'productId' AND x->>'available'='true';
   IF product IS NULL OR round((product->>'price')::numeric*100) IS DISTINCT FROM (rowitem->>'priceCents')::numeric OR (product->>'price')::numeric*100<>round((product->>'price')::numeric*100) THEN RAISE EXCEPTION 'Precio o producto cambió: requiere revisión'; END IF;
   total:=total+(rowitem->>'priceCents')::numeric*(rowitem->>'qty')::numeric;
 END LOOP;
 q:=p_data->'quote';
 IF total<=0 OR total IS DISTINCT FROM (q->>'totalCents')::numeric THEN RAISE EXCEPTION 'Total cambió'; END IF;
 uses_bs:=EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'payments') x WHERE x->>'method'='Efectivo Bs');
 rate:=keiko_private.round_bs(nullif(st#>>'{settings,bsPerUsd}','')::numeric);
 IF uses_bs AND (rate IS NULL OR rate<=0 OR rate IS DISTINCT FROM (q->>'rate')::numeric OR st#>>'{settings,bcvRateMeta,moneda}' IS DISTINCT FROM 'EUR' OR coalesce(st#>>'{settings,bcvRateMeta,consultadoEn}','')='' OR (st#>>'{settings,bcvRateMeta,consultadoEn}')::timestamptz<captured-interval '24 hours') THEN RAISE EXCEPTION 'Tasa cambió o venció: requiere revisión'; END IF;
 actual:=keiko_private.cobro_keiko(p_data->'payments',rate,total/100);
 IF (SELECT coalesce(sum((x->>'changeBs')::numeric),0) FROM jsonb_array_elements(actual->'payments') x) IS DISTINCT FROM (q->>'changeBs')::numeric OR (SELECT coalesce(sum((x->>'changeUsd')::numeric),0)*100 FROM jsonb_array_elements(actual->'payments') x) IS DISTINCT FROM (q->>'changeUsdCents')::numeric THEN RAISE EXCEPTION 'Vuelto cambió: requiere revisión'; END IF;
 created:=public.keiko_operate('create_order',jsonb_build_object('branchId',b,'origin',origin,'tableId',table_id,'customer',CASE WHEN origin='delivery' THEN p_data->>'customer' ELSE '' END,'address',CASE WHEN origin='delivery' THEN p_data->>'address' ELSE '' END,'phone',CASE WHEN origin='delivery' THEN p_data->>'phone' ELSE '' END,'items',p_data->'items'),gen_random_uuid());
 oid:=created#>>'{result,id}';
 paid:=public.keiko_operate('pay_order',jsonb_build_object('branchId',b,'orderId',oid,'payments',p_data->'payments'),gen_random_uuid());
 actual:=(paid->'result')||jsonb_build_object('offlineCapturedAt',captured,'offlineRequestId',p_request_id,'offlineShiftId',shift->>'id');
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary';
 st:=jsonb_set(st,'{orders}',(SELECT jsonb_agg(CASE WHEN x->>'id'=oid THEN actual ELSE x END ORDER BY ord) FROM jsonb_array_elements(st->'orders') WITH ORDINALITY a(x,ord)),false);
 UPDATE public.keiko_app_state SET payload=st,revision=revision+1,updated_at=now(),updated_by=u WHERE id='primary' RETURNING revision INTO rev;
 result:=jsonb_build_object('revision',rev,'result',actual);
 INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result) VALUES(p_request_id,u,'offline_cash_sale',result||jsonb_build_object('request',p_data));
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.keiko_offline_cash_sale(jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_offline_cash_sale(jsonb,uuid) TO authenticated;
