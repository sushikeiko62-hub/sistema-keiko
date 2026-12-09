-- QA only. Recheck original identity, shift, order version, and current permissions atomically.
CREATE OR REPLACE FUNCTION public.keiko_offline_action(p_data jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid:=auth.uid(); p public.profiles%ROWTYPE; st jsonb; b text; j jsonb; captured timestamptz;
 action text; arg jsonb; expected jsonb; rowitem jsonb; prior jsonb; receipt jsonb;
 now_day date:=(now() AT TIME ZONE 'America/Caracas')::date;
BEGIN
 IF u IS NULL OR p_request_id IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR p_data->>'userId' IS DISTINCT FROM u::text THEN RAISE EXCEPTION 'Identidad inválida' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=u AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perfil inactivo' USING ERRCODE='42501'; END IF;
 SELECT payload INTO st FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Estado central no encontrado'; END IF;
 SELECT r.result INTO prior FROM keiko_private.operation_receipts r WHERE r.request_id=p_request_id AND r.actor_id=u AND r.action='offline_action';
 IF FOUND THEN
  IF prior->'request' IS DISTINCT FROM p_data THEN RAISE EXCEPTION 'Identificador reutilizado' USING ERRCODE='23505'; END IF;
  RETURN prior-'request';
 END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts r WHERE r.request_id=p_request_id) THEN RAISE EXCEPTION 'Identificador reutilizado' USING ERRCODE='23505'; END IF;
 action:=p_data->>'operation';arg:=p_data->'payload';expected:=p_data->'expected';b:=p_data->>'branchId';j:=keiko_private.jornada_actual(u);
 IF b IS NULL OR j->>'branchId' IS DISTINCT FROM b OR j->>'day' IS DISTINCT FROM now_day::text OR p_data->>'workDay' IS DISTINCT FROM now_day::text OR arg->>'branchId' IS DISTINCT FROM b OR jsonb_typeof(arg) IS DISTINCT FROM 'object' OR jsonb_typeof(expected) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Jornada o sede cambió; requiere revisión' USING ERRCODE='42501';END IF;
 captured:=(p_data->>'capturedAt')::timestamptz;
 IF captured IS NULL OR captured>now()+interval '2 minutes' OR (captured AT TIME ZONE 'America/Caracas')::date<>now_day THEN RAISE EXCEPTION 'Fecha requiere revisión';END IF;
 IF action='open_shift' THEN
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
 receipt:=public.keiko_operate(action,arg,gen_random_uuid());
 receipt:=receipt||jsonb_build_object('offlineRequestId',p_request_id,'actorId',u,'branchId',b,'capturedAt',captured);
 INSERT INTO keiko_private.operation_receipts(request_id,actor_id,action,result) VALUES(p_request_id,u,'offline_action',receipt||jsonb_build_object('request',p_data));
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION public.keiko_offline_action(jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_offline_action(jsonb,uuid) TO authenticated;
