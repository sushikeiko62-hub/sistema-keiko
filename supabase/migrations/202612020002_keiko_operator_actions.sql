-- Sushi Keiko: comandos operativos acotados por rol y sucursal.
-- La tabla JSON compartida es un puente transitorio: NO sustituye un libro contable normalizado.
-- Las claves/contraseñas nunca se almacenan en JSON.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS branch_id text NOT NULL DEFAULT 'central';
CREATE SCHEMA IF NOT EXISTS keiko_private;
CREATE TABLE IF NOT EXISTS keiko_private.operation_receipts (
  request_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE keiko_private.operation_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON keiko_private.operation_receipts FROM PUBLIC, anon, authenticated;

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
       where coalesce(x->>'branchId','central')=b AND (p.permissions ? 'delivery' OR p.permissions ? 'empleados')),'[]'::jsonb),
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

CREATE OR REPLACE FUNCTION public.keiko_operate(p_action text, p_data jsonb, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid := (SELECT auth.uid()); prof public.profiles%ROWTYPE; data jsonb; v_revision bigint;
 b text; v_key text; prev jsonb; outrow jsonb; x jsonb; y jsonb; z jsonb;
 v_order jsonb; v_session jsonb; v_receipt jsonb; v_result jsonb; v_rows jsonb;
 v_id text; v_qty numeric; v_old numeric; v_delta numeric; v_new numeric;
 v_usd numeric; v_rate numeric; v_paid numeric; v_over numeric; v_applied numeric; v_change numeric;
 v_cost numeric:=0; v_require jsonb:='{}'::jsonb; v_found boolean; v_now text := to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_count int; v_type text; v_reason text; v_branch text; v_driver_id text; v_price numeric; v_payment jsonb; v_rec record;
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
   WHEN p_action IN ('create_order','edit_order','pay_order') THEN 'ventas'
   WHEN p_action='cancel_order' THEN 'ventas'
   WHEN p_action='order_status' THEN CASE WHEN p_data->>'status' IN ('preparing','ready') THEN 'cocina' ELSE 'ventas' END
   WHEN p_action IN ('stock_move','new_ingredient','stock_close') THEN 'sucursal'
   WHEN p_action IN ('assign_trip','trip_delivered','extra_trip') THEN 'delivery'
   ELSE NULL END;
 IF v_key IS NULL THEN RAISE EXCEPTION 'Operación no admitida' USING ERRCODE='22023'; END IF;
 IF prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? v_key)
    THEN RAISE EXCEPTION 'Sin permiso para esta operación' USING ERRCODE='42501'; END IF;
 IF prof.role='kitchen' AND p_action<>'order_status' THEN RAISE EXCEPTION 'Acción exclusiva de cocina' USING ERRCODE='42501'; END IF;
 IF p_action='cancel_order' AND prof.role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'Anulación requiere dueño o administrador' USING ERRCODE='42501'; END IF;
 IF p_action='extra_trip' AND prof.role<>'owner' THEN RAISE EXCEPTION 'Solo el dueño fija tarifas extraordinarias' USING ERRCODE='42501'; END IF;
 b := CASE WHEN prof.role='owner' THEN coalesce(nullif(p_data->>'branchId',''),data #>> '{settings,activeBranchId}','central')
            ELSE coalesce(nullif(prof.branch_id,''),'central') END;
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
     v_session:=v_session||jsonb_build_object('closedAt',v_now,'closedBy',u::text,
        'countedBs',(p_data->>'countedBs')::numeric,'countedUsd',(p_data->>'countedUsd')::numeric);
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
       'address',left(coalesce(p_data->>'address',''),300),'status','pending',
       'createdAt',v_now,'version',1,'branchId',b);
     data:=jsonb_set(data,'{orders}',jsonb_build_array(outrow)||coalesce(data->'orders','[]'::jsonb),true);
   ELSE
     outrow:=jsonb_set(v_order,'{items}',v_rows,true);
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
   v_usd:=round(v_usd,2);v_rate:=nullif(data #>> '{settings,bsPerUsd}','')::numeric;
   IF jsonb_typeof(p_data->'payments')<>'array' OR jsonb_array_length(p_data->'payments')<1 OR jsonb_array_length(p_data->'payments')>8
     THEN RAISE EXCEPTION 'Pagos inválidos'; END IF;
   v_paid:=0;v_rows:='[]'::jsonb;
   FOR x IN SELECT value FROM jsonb_array_elements(p_data->'payments') LOOP
     v_type:=x->>'method';
     IF v_type NOT IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs','Efectivo USD','Zelle') THEN RAISE EXCEPTION 'Método de pago inválido'; END IF;
     IF coalesce(x->>'amountEntered','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR (x->>'amountEntered')::numeric<=0 THEN RAISE EXCEPTION 'Monto recibido inválido'; END IF;
     v_qty:=(x->>'amountEntered')::numeric;
     IF v_type IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs') THEN
       IF v_rate IS NULL OR v_rate<=0 OR coalesce(data #>> '{settings,bcvRateMeta,consultadoEn}','')='' THEN RAISE EXCEPTION 'Tasa BCV no verificada'; END IF;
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
     IF b='central' THEN v_old:=(y->>'stock')::numeric;
     ELSE v_old:=coalesce((data #>> ARRAY['branchStocks',b,v_id])::numeric,0); END IF;
     IF v_old<v_qty THEN RAISE EXCEPTION 'Inventario insuficiente: %',y->>'name'; END IF;
     v_new:=round(v_old-v_qty,4);
     IF b='central' THEN
       data:=jsonb_set(data,'{ingredients}',(SELECT jsonb_agg(case when i->>'id'=v_id then jsonb_set(i,'{stock}',to_jsonb(v_new),true) else i end)
         FROM jsonb_array_elements(data->'ingredients') i),true);
     ELSE
       data:=jsonb_set(data,ARRAY['branchStocks',b],coalesce(data #> ARRAY['branchStocks',b],'{}'::jsonb),true);
       data:=jsonb_set(data,ARRAY['branchStocks',b,v_id],to_jsonb(v_new),true);
     END IF;
     v_cost:=v_cost + v_qty*coalesce((y->>'unitCostUsd')::numeric,0);
     data:=jsonb_set(data,'{stockMovements}',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,
       'at',v_now,'ingredientId',v_id,'qty',-v_qty,'reason','Venta # '||right(p_data->>'orderId',6),'type','venta','by',u::text,'branchId',b))||coalesce(data->'stockMovements','[]'::jsonb),true);
   END LOOP;
   v_id:=p_data->>'orderId';
   outrow:=v_order||jsonb_build_object('status','approved','paidAt',v_now,'payments',v_payment,
      'payMethod',case when jsonb_array_length(v_payment)>1 then 'Mixto' else v_payment->0->>'method' end,
      'estimatedRecipeCostUsd',round(v_cost,2),'estimatedGrossMarginUsd',round(v_usd-v_cost,2),'cashierId',u::text,
      'version',coalesce((v_order->>'version')::int,0)+1,
      'rateSnapshot',jsonb_build_object('bsPerUsd',v_rate,'meta',data #> '{settings,bcvRateMeta}'));
   data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),true);

 ELSIF p_action='order_status' THEN
   v_id:=p_data->>'orderId';v_type:=p_data->>'status';
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
      WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL THEN RAISE EXCEPTION 'Pedido de otra sucursal o inexistente'; END IF;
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
   v_old:=CASE WHEN b='central' THEN coalesce((y->>'stock')::numeric,0) ELSE coalesce((data #>> ARRAY['branchStocks',b,v_id])::numeric,0) END;
   v_new:=v_old+v_delta;
   IF v_new<0 THEN RAISE EXCEPTION 'Inventario insuficiente'; END IF;
   IF b='central' THEN data:=jsonb_set(data,'{ingredients}',(SELECT jsonb_agg(CASE WHEN i->>'id'=v_id THEN jsonb_set(i,'{stock}',to_jsonb(v_new),true) ELSE i END) FROM jsonb_array_elements(data->'ingredients') i),true);
   ELSE data:=jsonb_set(data,ARRAY['branchStocks',b],coalesce(data #> ARRAY['branchStocks',b],'{}'::jsonb),true);
        data:=jsonb_set(data,ARRAY['branchStocks',b,v_id],to_jsonb(v_new),true); END IF;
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
     v_id:=x->>'id';v_qty:=case when b='central' then (x->>'stock')::numeric else coalesce((data #>> ARRAY['branchStocks',b,v_id])::numeric,0) end;
     v_rows:=v_rows||jsonb_build_array(jsonb_build_object('id',v_id,'qty',v_qty));
   END LOOP;
   outrow:=jsonb_build_object('id',gen_random_uuid()::text,'at',v_now,'branchId',b,'by',u::text,'stocks',v_rows);
   data:=jsonb_set(data,'{inventoryClosings}',jsonb_build_array(outrow)||coalesce(data->'inventoryClosings','[]'::jsonb),true);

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
   outrow:=jsonb_set(outrow,'{status}','"delivered"'::jsonb,true);
   data:=jsonb_set(data,'{trips}',(SELECT jsonb_agg(CASE WHEN t->>'id'=v_id THEN outrow ELSE t END) FROM jsonb_array_elements(data->'trips') t),true);

 ELSIF p_action='extra_trip' THEN
   v_id:=p_data->>'driverId';v_reason:=btrim(coalesce(p_data->>'description',''));
   IF length(v_reason)<4 OR length(v_reason)>300 OR coalesce(p_data->>'feeBs','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$'
     OR (p_data->>'feeBs')::numeric<=0 THEN RAISE EXCEPTION 'Carrera adicional inválida'; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.keiko_operate(text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_operate(text,jsonb,uuid) TO authenticated;
