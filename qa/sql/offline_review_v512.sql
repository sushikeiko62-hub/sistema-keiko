-- QA only. Immutable conflict submissions and explicit owner decisions.
-- No accounting records are created or changed by a manual review decision.
CREATE TABLE IF NOT EXISTS keiko_private.offline_review_cases(
 request_id uuid PRIMARY KEY,
 actor_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('offline_cash_sale','offline_action')),
 request jsonb NOT NULL,
 branch_id text NOT NULL,
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','retry_allowed','manual_resolved')),
 error_message text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 reviewer_id uuid,
 decision_note text,
 evidence text,
 history jsonb NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE keiko_private.offline_review_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE keiko_private.offline_review_cases FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION keiko_private.offline_review_guard(p_id uuid,p_kind text,p_request jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c keiko_private.offline_review_cases%ROWTYPE;
BEGIN
 SELECT * INTO c FROM keiko_private.offline_review_cases WHERE request_id=p_id;
 IF NOT FOUND THEN RETURN;END IF;
 IF c.actor_id IS DISTINCT FROM auth.uid() OR c.kind IS DISTINCT FROM p_kind OR c.request IS DISTINCT FROM p_request THEN RAISE EXCEPTION 'Identificador de revisión reutilizado' USING ERRCODE='23505';END IF;
 IF c.state='open' THEN RAISE EXCEPTION 'Caso pendiente de decisión del dueño';END IF;
 IF c.state='manual_resolved' THEN RAISE EXCEPTION 'Caso conciliado manualmente. No se puede volver a ejecutar';END IF;
END $$;
REVOKE ALL ON FUNCTION keiko_private.offline_review_guard(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.keiko_offline_review_status(p_id uuid,p_kind text,p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();r keiko_private.operation_receipts%ROWTYPE;c keiko_private.offline_review_cases%ROWTYPE;
BEGIN
 IF u IS NULL OR p_id IS NULL OR p_request->>'userId' IS DISTINCT FROM u::text OR p_kind NOT IN ('offline_cash_sale','offline_action') OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND active) THEN RAISE EXCEPTION 'Cuenta no autorizada' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM keiko_private.operation_receipts WHERE request_id=p_id;
 IF FOUND THEN
  IF r.actor_id IS DISTINCT FROM u OR r.action IS DISTINCT FROM p_kind OR r.result->'request' IS DISTINCT FROM p_request THEN RAISE EXCEPTION 'Identificador reutilizado' USING ERRCODE='23505';END IF;
  RETURN jsonb_build_object('state','posted','requestId',p_id);
 END IF;
 SELECT * INTO c FROM keiko_private.offline_review_cases WHERE request_id=p_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','not_submitted','requestId',p_id);END IF;
 IF c.actor_id IS DISTINCT FROM u OR c.kind IS DISTINCT FROM p_kind OR c.request IS DISTINCT FROM p_request THEN RAISE EXCEPTION 'Identificador de revisión reutilizado' USING ERRCODE='23505';END IF;
 RETURN jsonb_build_object('state',c.state,'requestId',p_id,'note',c.decision_note,'evidence',c.evidence,'reviewerId',c.reviewer_id);
END $$;

CREATE OR REPLACE FUNCTION public.keiko_offline_review_submit(p_id uuid,p_kind text,p_request jsonb,p_error text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();current_case jsonb;branch text;
BEGIN
 IF u IS NULL OR p_id IS NULL OR p_kind NOT IN ('offline_cash_sale','offline_action') OR jsonb_typeof(p_request) IS DISTINCT FROM 'object' OR p_request->>'userId' IS DISTINCT FROM u::text OR octet_length(p_request::text)>40000 OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND active) THEN RAISE EXCEPTION 'Solicitud no autorizada' USING ERRCODE='42501';END IF;
 branch:=nullif(p_request->>'branchId','');IF branch IS NULL OR length(branch)>100 THEN RAISE EXCEPTION 'Sucursal inválida';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.keiko_app_state a CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.payload->'branches','[]')) b WHERE a.id='primary' AND b->>'id'=branch) THEN RAISE EXCEPTION 'Sucursal desconocida';END IF;
 PERFORM 1 FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 current_case:=public.keiko_offline_review_status(p_id,p_kind,p_request);
 IF current_case->>'state'='posted' OR current_case->>'state'='manual_resolved' THEN RETURN current_case;END IF;
 IF current_case->>'state'='not_submitted' THEN
  INSERT INTO keiko_private.offline_review_cases(request_id,actor_id,kind,request,branch_id,error_message,history)
  VALUES(p_id,u,p_kind,p_request,branch,left(coalesce(p_error,'Revisión solicitada'),1000),jsonb_build_array(jsonb_build_object('state','open','actor',u,'at',now())));
 ELSIF current_case->>'state'='retry_allowed' THEN
  UPDATE keiko_private.offline_review_cases SET state='open',updated_at=now(),error_message=left(coalesce(p_error,'Revisión solicitada'),1000),history=history||jsonb_build_array(jsonb_build_object('state','open','actor',u,'at',now())),reviewer_id=NULL,decision_note=NULL,evidence=NULL WHERE request_id=p_id;
 END IF;
 RETURN public.keiko_offline_review_status(p_id,p_kind,p_request);
END $$;

CREATE OR REPLACE FUNCTION public.keiko_offline_review_list()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();rows jsonb;
BEGIN
 IF u IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND active AND role='owner') THEN RAISE EXCEPTION 'Solo el dueño puede consultar conciliaciones' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC),'[]') INTO rows FROM(
  SELECT c.*,CASE WHEN EXISTS(SELECT 1 FROM keiko_private.operation_receipts r WHERE r.request_id=c.request_id AND r.actor_id=c.actor_id AND r.action=c.kind AND r.result->'request'=c.request) THEN 'posted' ELSE c.state END AS effective_state
  FROM keiko_private.offline_review_cases c ORDER BY (c.state='open') DESC,c.created_at DESC LIMIT 100
 ) q;
 RETURN rows;
END $$;

CREATE OR REPLACE FUNCTION public.keiko_offline_review_decide(p_id uuid,p_decision text,p_note text,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();c keiko_private.offline_review_cases%ROWTYPE;
BEGIN
 IF u IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND active AND role='owner') THEN RAISE EXCEPTION 'Solo el dueño puede decidir conciliaciones' USING ERRCODE='42501';END IF;
 IF p_decision NOT IN ('retry_allowed','manual_resolved') OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 10 AND 1000 OR (p_decision='manual_resolved' AND length(btrim(coalesce(p_evidence,''))) NOT BETWEEN 5 AND 500) THEN RAISE EXCEPTION 'Indica motivo y evidencia de conciliación';END IF;
 PERFORM 1 FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
 SELECT * INTO c FROM keiko_private.offline_review_cases WHERE request_id=p_id FOR UPDATE;
 IF NOT FOUND OR c.state<>'open' THEN RAISE EXCEPTION 'Caso no está abierto';END IF;
 IF EXISTS(SELECT 1 FROM keiko_private.operation_receipts r WHERE r.request_id=p_id) THEN RAISE EXCEPTION 'Ya existe recibo, actualiza la bandeja';END IF;
 UPDATE keiko_private.offline_review_cases SET state=p_decision,reviewer_id=u,updated_at=now(),decision_note=btrim(p_note),evidence=CASE WHEN p_decision='manual_resolved' THEN btrim(p_evidence) ELSE NULL END,history=history||jsonb_build_array(jsonb_build_object('state',p_decision,'actor',u,'at',now(),'note',btrim(p_note),'evidence',CASE WHEN p_decision='manual_resolved' THEN btrim(p_evidence) ELSE NULL END)) WHERE request_id=p_id;
 RETURN jsonb_build_object('state',p_decision,'requestId',p_id);
END $$;
REVOKE ALL ON FUNCTION public.keiko_offline_review_status(uuid,text,jsonb),public.keiko_offline_review_submit(uuid,text,jsonb,text),public.keiko_offline_review_list(),public.keiko_offline_review_decide(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_offline_review_status(uuid,text,jsonb),public.keiko_offline_review_submit(uuid,text,jsonb,text),public.keiko_offline_review_list(),public.keiko_offline_review_decide(uuid,text,text,text) TO authenticated;
