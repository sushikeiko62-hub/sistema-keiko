-- Draft migration: test in isolated environment before applying to production.
-- Atomic purchase/sale of USD using actually available cash of the OPEN shift.
CREATE OR REPLACE FUNCTION public.keiko_fx_trade(
 p_request_id uuid, p_kind text, p_branch text, p_session_id text,
 p_usd numeric, p_bs_per_usd numeric, p_person text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 IF prof.role <> 'owner' AND p_branch <> prof.branch_id THEN
   RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,v_revision FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 IF st IS NULL THEN RAISE EXCEPTION 'Estado sin inicializar'; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.keiko_fx_trade(uuid,text,text,text,numeric,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_fx_trade(uuid,text,text,text,numeric,numeric,text) TO authenticated;
