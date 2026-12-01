
CREATE TABLE IF NOT EXISTS keiko_private.qr_request_limits (
  token uuid NOT NULL,
  minute_bucket timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY(token,minute_bucket)
);
ALTER TABLE keiko_private.qr_request_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION keiko_private.canonical_cart(p_catalog jsonb,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE item jsonb; product jsonb; result jsonb:='[]'::jsonb; qty int; count_qty int:=0; price numeric;
BEGIN
  IF jsonb_typeof(p_items)<>'array' THEN RAISE EXCEPTION 'El carrito debe ser un arreglo'; END IF;
  IF jsonb_array_length(p_items)<1 OR jsonb_array_length(p_items)>30 THEN RAISE EXCEPTION 'Cantidad de productos inválida'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF coalesce(item->>'productId','')='' OR length(item->>'productId')>100
       OR coalesce(item->>'qty','') !~ '^[0-9]{1,2}$' THEN
      RAISE EXCEPTION 'Artículo inválido';
    END IF;
    qty:=(item->>'qty')::int;
    count_qty:=count_qty+qty;
    IF qty<1 OR qty>20 OR count_qty>60 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
    SELECT p INTO product FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_catalog)='array'
      THEN p_catalog ELSE '[]'::jsonb END) p
      WHERE p->>'id'=item->>'productId' AND p->>'available'='true' LIMIT 1;
    IF product IS NULL OR jsonb_typeof(product->'price')<>'number' THEN
      RAISE EXCEPTION 'Producto no disponible';
    END IF;
    price:=(product->>'price')::numeric;
    IF price<0 OR price>10000 THEN RAISE EXCEPTION 'Precio inválido'; END IF;
    result:=result || jsonb_build_array(jsonb_build_object(
      'productId',product->>'id','name',product->>'name','qty',qty,'price',price
    ));
  END LOOP;
  RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION keiko_private.canonical_cart(jsonb,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.keiko_public_lookup_table(p_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
  SELECT jsonb_build_object('id',t->>'id','name',t->>'name')
  FROM public.keiko_app_state s,
    LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.payload->'tables')='array'
      THEN s.payload->'tables' ELSE '[]'::jsonb END) t
  WHERE s.id='primary' AND t->>'qrToken'=p_token::text AND t->>'active'='true'
  LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.keiko_public_lookup_table(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_public_lookup_table(uuid) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.keiko_public_submit_order(
  p_token uuid,p_items jsonb,p_receipt uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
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
  branch:=coalesce(state #>> '{settings,activeBranchId}','central');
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
END $fn$;
REVOKE ALL ON FUNCTION public.keiko_public_submit_order(uuid,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_public_submit_order(uuid,jsonb,uuid) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.keiko_public_modify_order(
  p_receipt uuid,p_items jsonb,p_cancel boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE state jsonb; orders jsonb; current_order jsonb; updated_order jsonb; v_count int;
BEGIN
  IF p_receipt IS NULL THEN RAISE EXCEPTION 'Identificador inválido'; END IF;
  SELECT payload INTO state FROM public.keiko_app_state WHERE id='primary' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedidos no configurados'; END IF;
  orders:=CASE WHEN jsonb_typeof(state->'orders')='array' THEN state->'orders' ELSE '[]'::jsonb END;
  SELECT o INTO current_order FROM jsonb_array_elements(orders) o
    WHERE o->>'editToken'=p_receipt::text LIMIT 1;
  IF current_order IS NULL THEN RAISE EXCEPTION 'Pedido no encontrado'; END IF;
  IF current_order->>'status'<>'pending' THEN RAISE EXCEPTION 'El pedido ya no se puede editar'; END IF;
  INSERT INTO keiko_private.qr_request_limits(token,minute_bucket,request_count)
    VALUES(p_receipt,date_trunc('minute',now()),1)
    ON CONFLICT(token,minute_bucket) DO UPDATE
      SET request_count=keiko_private.qr_request_limits.request_count+1
    RETURNING request_count INTO v_count;
  IF v_count>10 THEN RAISE EXCEPTION 'Demasiadas modificaciones. Inténtalo más tarde'; END IF;
  updated_order:=jsonb_set(current_order,'{version}',to_jsonb(coalesce((current_order->>'version')::int,0)+1),true);
  IF coalesce(p_cancel,false) THEN
    updated_order:=jsonb_set(updated_order,'{status}','"cancelled"'::jsonb,true);
  ELSE
    updated_order:=jsonb_set(updated_order,'{items}',
      keiko_private.canonical_cart(state->'products',p_items),true);
  END IF;
  UPDATE public.keiko_app_state
  SET payload=jsonb_set(state,'{orders}',(
    SELECT coalesce(jsonb_agg(CASE WHEN o->>'editToken'=p_receipt::text THEN updated_order ELSE o END),'[]'::jsonb)
    FROM jsonb_array_elements(orders) o
  ),true),
    revision=revision+1,updated_at=now(),updated_by=NULL
  WHERE id='primary';
  RETURN updated_order;
END $fn$;
REVOKE ALL ON FUNCTION public.keiko_public_modify_order(uuid,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.keiko_public_modify_order(uuid,jsonb,boolean) TO anon,authenticated;
