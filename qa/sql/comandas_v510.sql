-- Identidad de repartidor: perfil Auth o empleado vinculado de manera explícita.
CREATE OR REPLACE FUNCTION keiko_private.driver_advance_balance(st jsonb,driver text)
RETURNS numeric LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(sum((a->>'balance')::numeric),0) FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) a
 WHERE a->>'currency'='VES' AND (a->>'balance')::numeric>0 AND (a->>'employeeId'=driver OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'employees','[]')) e WHERE e->>'driverProfileId'=driver AND e->>'id'=a->>'employeeId'))
$$;
REVOKE ALL ON FUNCTION keiko_private.driver_advance_balance(jsonb,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION keiko_private.driver_advance_apply(st jsonb,driver text,amount numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a jsonb; remaining numeric:=amount; taken numeric; rows jsonb:='[]'; ids jsonb:='[]';
BEGIN
 IF amount<0 OR amount>keiko_private.driver_advance_balance(st,driver) THEN RAISE EXCEPTION 'Descuento de delivery inválido';END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) ORDER BY value->>'at',value->>'id' LOOP
   IF remaining>0 AND a->>'currency'='VES' AND (a->>'balance')::numeric>0 AND (a->>'employeeId'=driver OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(st->'employees','[]')) e WHERE e->>'driverProfileId'=driver AND e->>'id'=a->>'employeeId')) THEN
    taken:=least(remaining,(a->>'balance')::numeric);remaining:=remaining-taken;ids:=ids||jsonb_build_array(jsonb_build_object('id',a->>'id','amount',taken));a:=jsonb_set(a,'{balance}',to_jsonb((a->>'balance')::numeric-taken),true);
   END IF;rows:=rows||jsonb_build_array(a);
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'Saldo de adelanto cambió';END IF;
 RETURN jsonb_build_object('state',jsonb_set(st,'{employeeAdvances}',rows,true),'advanceIds',ids);
END $$;
REVOKE ALL ON FUNCTION keiko_private.driver_advance_apply(jsonb,text,numeric) FROM PUBLIC,anon,authenticated;
-- V5.10: solo funciones de operación y lectura. No modifica pedidos históricos.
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
 v_count int; v_type text; v_reason text; v_branch text; v_driver_id text; v_trip_order_id text; v_price numeric; v_payment jsonb; v_rec record; v_advance numeric:=0; v_gross_fee numeric; v_deduction jsonb; v_advance_ids jsonb:='[]'; v_batch_gross numeric; v_batch_expected numeric;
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
 IF p_action='edit_order' AND prof.role<>'owner' AND NOT (coalesce(prof.permissions,'[]'::jsonb) ? 'sales_edit') THEN RAISE EXCEPTION 'Edición requiere autorización' USING ERRCODE='42501'; END IF;
 IF p_action='extra_trip' AND prof.role<>'owner' THEN RAISE EXCEPTION 'Solo el dueño fija tarifas extraordinarias' USING ERRCODE='42501'; END IF;
 IF p_action IN ('stock_move','new_ingredient','stock_close') THEN
   IF prof.role<>'owner' AND keiko_private.jornada_actual(u) IS NULL AND keiko_private.jornada_sede(u) IS NULL THEN RAISE EXCEPTION 'Confirma tu jornada' USING ERRCODE='42501'; END IF;
   b:=CASE WHEN keiko_private.jornada_actual(u)->>'mode'='admin' OR prof.role='owner' AND p_data->>'branchId' IS NULL THEN NULL ELSE keiko_private.jornada_sede(u) END;
   IF p_data->>'branchId' IS NOT NULL AND p_data->>'branchId' IS DISTINCT FROM b AND prof.role<>'owner' THEN RAISE EXCEPTION 'Sede de auditoría inválida' USING ERRCODE='42501'; END IF;
 ELSE
 b := CASE WHEN prof.role='owner' OR (prof.role='manager' AND p_action IN ('edit_order','cancel_order','set_discount_v5') AND coalesce(prof.permissions,'[]'::jsonb) ? (CASE p_action WHEN 'edit_order' THEN 'sales_edit' WHEN 'cancel_order' THEN 'sales_cancel' ELSE 'sales_discount' END)) THEN coalesce(nullif(p_data->>'branchId',''),data #>> '{settings,activeBranchId}','central')
            ELSE keiko_private.jornada_sede(u) END;
 IF prof.role<>'owner' AND (b IS NULL OR b IS DISTINCT FROM p_data->>'branchId') THEN RAISE EXCEPTION 'Confirma la sede de tu jornada' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(data->'branches','[]'::jsonb)) t WHERE t->>'id'=b AND t->>'active'='true')
    THEN RAISE EXCEPTION 'Sucursal no registrada' USING ERRCODE='42501'; END IF;
 END IF;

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
     v_qty:=(p_data->>'amount')::numeric;
     v_new:=CASE WHEN p_data->>'currency'='Bs' THEN keiko_private.round_bs(v_qty) ELSE v_qty END;
     IF v_new<=0 THEN RAISE EXCEPTION 'Movimiento redondeado inválido';END IF;
     v_session:=jsonb_set(v_session,'{movements}',coalesce(v_session->'movements','[]'::jsonb)||jsonb_build_array(
       jsonb_build_object('id',gen_random_uuid()::text,'date',v_now,'type',v_type,'currency',p_data->>'currency',
         'amount',v_new,'originalAmount',v_qty,'roundingAdjustment',v_new-v_qty,'reason',v_reason,'by',u::text)),true);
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
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'items') i WHERE i ? 'note' AND (jsonb_typeof(i->'note')<>'string' OR length(i->>'note')>300)) THEN RAISE EXCEPTION 'Nota inválida'; END IF;
   v_rows:=coalesce((SELECT jsonb_agg(i||jsonb_build_object('note',coalesce((SELECT j->>'note' FROM jsonb_array_elements(p_data->'items') j WHERE j->>'productId'=i->>'productId' LIMIT 1),'')) ORDER BY ord) FROM jsonb_array_elements(v_rows) WITH ORDINALITY q(i,ord)),'[]');
   IF p_action='create_order' THEN
     v_type:=coalesce(p_data->>'origin','local');
     IF v_type NOT IN ('local','delivery','mesa') THEN RAISE EXCEPTION 'Origen de pedido inválido'; END IF;
     outrow:=jsonb_build_object('id',gen_random_uuid()::text,'items',v_rows,'origin',v_type,
       'tableId',p_data->>'tableId','customer',left(coalesce(p_data->>'customer',''),100),
       'address',left(coalesce(p_data->>'address',''),300),'phone',left(coalesce(p_data->>'phone',''),40),'status','pending',
       'createdAt',v_now,'createdBy',u::text,'version',1,'branchId',b);
     data:=jsonb_set(data,'{orders}',jsonb_build_array(outrow)||coalesce(data->'orders','[]'::jsonb),true);
   ELSE
     IF p_data ? 'version' AND (p_data->>'version')::int IS DISTINCT FROM coalesce((v_order->>'version')::int,0) THEN RAISE EXCEPTION 'Pedido cambió; vuelve a revisar'; END IF;
      outrow:=jsonb_set(v_order - 'discountPercent' - 'discountAuthorizedBy' - 'discountAt' - 'discountItems','{items}',v_rows,true);
     outrow:=jsonb_set(outrow,'{version}',to_jsonb(coalesce((v_order->>'version')::int,0)+1),true)||jsonb_build_object('editedBy',u::text,'editedAt',v_now);
     data:=jsonb_set(data,'{orders}',(SELECT jsonb_agg(CASE WHEN o->>'id'=v_id THEN outrow ELSE o END) FROM jsonb_array_elements(data->'orders') o),false);
   END IF;

 ELSIF p_action='cancel_order' THEN
   v_id:=p_data->>'orderId';v_reason:=btrim(coalesce(p_data->>'reason',''));
   IF length(v_reason)<3 OR length(v_reason)>300 THEN RAISE EXCEPTION 'Motivo obligatorio'; END IF;
   SELECT o INTO v_order FROM jsonb_array_elements(coalesce(data->'orders','[]'::jsonb)) o
     WHERE o->>'id'=v_id AND coalesce(o->>'branchId','central')=b LIMIT 1;
   IF v_order IS NULL OR v_order->>'status'<>'pending' THEN RAISE EXCEPTION 'Solo pedidos pendientes'; END IF;
   outrow:=v_order||jsonb_build_object('status','cancelled','cancelReason',v_reason,'cancelledBy',u::text,'cancelledAt',v_now,'version',coalesce((v_order->>'version')::int,0)+1);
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
   v_usd:=round(v_usd,2);v_usd:=v_usd-round(v_usd*coalesce((v_order->>'discountPercent')::numeric,0)/100,2)+coalesce((v_order->>'customerFeeCents')::numeric,0)/100;v_rate:=keiko_private.round_bs(nullif(data #>> '{settings,bsPerUsd}','')::numeric);
   IF jsonb_typeof(p_data->'payments')<>'array' OR (jsonb_array_length(p_data->'payments')<1 AND v_usd<>0) OR (jsonb_array_length(p_data->'payments')>0 AND v_usd=0) OR jsonb_array_length(p_data->'payments')>8
     THEN RAISE EXCEPTION 'Pagos inválidos'; END IF;
   FOR x IN SELECT value FROM jsonb_array_elements(p_data->'payments') LOOP
     v_type:=x->>'method';
     IF v_type IS NULL OR v_type NOT IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs','Efectivo USD','Zelle','Zinli') THEN RAISE EXCEPTION 'Método de pago inválido'; END IF;
     IF v_type='Pago móvil' AND btrim(coalesce(x->>'reference','')) !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'Pago móvil: ingresa los cuatro últimos dígitos de la referencia.'; END IF;
     IF coalesce(x->>'amountEntered','') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' OR (x->>'amountEntered')::numeric<=0 THEN RAISE EXCEPTION 'Monto recibido inválido'; END IF;
     IF v_type IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs') AND (v_rate IS NULL OR v_rate<=0 OR coalesce(data #>> '{settings,bcvRateMeta,consultadoEn}','')='' OR coalesce(data #>> '{settings,bcvRateMeta,moneda}','')<>'EUR') THEN RAISE EXCEPTION 'Tasa BCV no verificada'; END IF;
   END LOOP;
   v_result:=keiko_private.cobro_keiko(p_data->'payments',v_rate,v_usd);
   v_payment:=v_result->'payments';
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
   v_order:=jsonb_set(v_order,'{items}',coalesce((SELECT jsonb_agg(i||jsonb_build_object('recipeSnapshot',coalesce((SELECT jsonb_agg(jsonb_build_object('name',ing->>'name','unit',ing->>'unit','quantity',rr->'quantity')) FROM jsonb_array_elements(data->'products') pp CROSS JOIN LATERAL jsonb_array_elements(coalesce(pp->'recipe','[]')) rr JOIN LATERAL (SELECT t AS ing FROM jsonb_array_elements(data->'ingredients') t WHERE t->>'id'=rr->>'ingredientId' LIMIT 1) z ON true WHERE pp->>'id'=i->>'productId'),'[]')) ORDER BY ord) FROM jsonb_array_elements(v_order->'items') WITH ORDINALITY q(i,ord)),'[]'),true);
   outrow:=v_order||jsonb_build_object('cashUsdCents',round(v_due*100),'receivedCents',0,'status','approved','paidAt',v_now,'payments',v_payment,
      'payMethod',case when jsonb_array_length(v_payment)=0 then 'Cortesía autorizada' when jsonb_array_length(v_payment)>1 then 'Mixto' else v_payment->0->>'method' end,
      'estimatedRecipeCostUsd',round(v_cost,2),'estimatedGrossMarginUsd',round(v_usd-v_cost,2),'cashierId',u::text,
      'version',coalesce((v_order->>'version')::int,0)+1,
      'rounding',v_result->'rounding','rateSnapshot',jsonb_build_object('bsPerUsd',v_rate,'originalRate',coalesce(data#>'{settings,bcvRateMeta,tasaOriginal}',data#>'{settings,bsPerUsd}'),'meta',data #> '{settings,bcvRateMeta}'));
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
   IF v_type='preparing' THEN outrow:=outrow||jsonb_build_object('preparingAt',v_now,'preparedBy',u::text); END IF;
   IF v_type='ready' THEN outrow:=outrow||jsonb_build_object('readyAt',v_now,'readyBy',u::text); END IF;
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
   SELECT coalesce(sum((o->>'driverFeeCents')::numeric),0) INTO v_batch_gross FROM jsonb_array_elements(data->'orders') o WHERE o->>'id' IN (SELECT value FROM jsonb_array_elements_text(p_data->'orderIds'));
   v_batch_expected:=CASE WHEN v_currency='VES' THEN least(v_batch_gross,keiko_private.driver_advance_balance(data,v_driver_id)) ELSE 0 END;
   IF v_batch_expected IS DISTINCT FROM coalesce((p_data->>'expectedAdvanceCents')::numeric,0) THEN RAISE EXCEPTION 'Cambió el descuento de adelantos; revisa el corte';END IF;
   FOR v_trip_order_id IN SELECT value FROM jsonb_array_elements_text(p_data->'orderIds') LOOP
     IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(data->'orders') o WHERE o->>'id'=v_trip_order_id AND o->>'driverId'=v_driver_id AND o->>'driverCurrency'=v_currency AND o->>'branchId'=b) THEN RAISE EXCEPTION 'Carreras de otro repartidor, moneda o sucursal'; END IF;
     SELECT payload INTO data FROM public.keiko_app_state WHERE id='primary';
     SELECT (o->>'driverFeeCents')::numeric INTO v_gross_fee FROM jsonb_array_elements(data->'orders') o WHERE o->>'id'=v_trip_order_id;
     v_advance:=CASE WHEN v_currency='VES' THEN least(v_gross_fee,keiko_private.driver_advance_balance(data,v_driver_id)) ELSE 0 END;
     x:=public.keiko_operate('delivery_settle_v5',jsonb_build_object('orderId',v_trip_order_id,'branchId',b,'method',p_data->>'method','expectedAdvanceCents',v_advance),gen_random_uuid());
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
     v_fee:=CASE WHEN v_currency='VES' THEN keiko_private.round_bs_cents((p_data->>'feeCents')::numeric) ELSE (p_data->>'feeCents')::numeric END;
     IF v_fee<=0 THEN RAISE EXCEPTION 'Tarifa redondeada inválida';END IF;
     outrow:=v_order||jsonb_build_object('driverFeeOriginalCents',(p_data->>'feeCents')::numeric,'driverId',v_driver::text,'driverFeeCents',v_fee,'driverCurrency',v_currency,'deliveryStatus','assigned','assignedBy',u::text,'assignedAt',v_now,'version',coalesce((v_order->>'version')::int,0)+1);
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
     v_gross_fee:=v_fee;
     v_advance:=CASE WHEN v_currency='VES' THEN least(v_fee,keiko_private.driver_advance_balance(data,v_order->>'driverId')) ELSE 0 END;
     IF v_advance IS DISTINCT FROM coalesce((p_data->>'expectedAdvanceCents')::numeric,0) THEN RAISE EXCEPTION 'Cambió el descuento de adelantos; revisa la liquidación';END IF;
     IF v_advance>0 THEN v_deduction:=keiko_private.driver_advance_apply(data,v_order->>'driverId',v_advance);data:=v_deduction->'state';v_advance_ids:=v_deduction->'advanceIds';END IF;
     v_fee:=v_fee-v_advance;
     IF v_fee>0 AND v_method IN ('Efectivo USD','Efectivo Bs') THEN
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
     outrow:=v_order||jsonb_build_object('settled',true,'settledBy',u::text,'settledAt',v_now,'settledMethod',v_method,'settledNetCents',v_fee,'driverAdvanceCents',v_advance,'driverAdvanceIds',v_advance_ids);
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
DECLARE v_user uuid := (SELECT auth.uid()); p public.profiles%ROWTYPE; st jsonb; b text; v_result jsonb; rev bigint; j jsonb; global_admin boolean;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Inicia sesión' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=v_user AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuario sin perfil activo' USING ERRCODE='42501'; END IF;
 SELECT payload,revision INTO st,rev FROM public.keiko_app_state WHERE id='primary';
 IF st IS NULL THEN RAISE EXCEPTION 'Sistema sin inicializar'; END IF;
 j:=keiko_private.jornada_actual(v_user);
 global_admin:=p.role='manager' AND coalesce(j->>'mode','')='admin';
 IF p.role='owner' THEN RETURN jsonb_build_object('payload',st||jsonb_build_object('workSession',j,'deliveryDrivers',keiko_private.jornada_drivers(NULL),'fxCash',keiko_private.fx_cash_balances(st,NULL)),'revision',rev); END IF;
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
     'products', coalesce((select jsonb_agg(CASE WHEN p.permissions ? 'menu' OR p.permissions ? 'recetas' THEN x WHEN p.permissions ? 'cocina' THEN x - 'costUsd' ELSE x - 'recipe' - 'costUsd' END) from jsonb_array_elements(coalesce(st->'products','[]'::jsonb)) x),'[]'::jsonb),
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
     'authorizations','[]'::jsonb,'inventoryClosings',CASE WHEN p.permissions ? 'sucursal' THEN coalesce(st->'inventoryClosings','[]') ELSE '[]'::jsonb END
   );
   -- Shared expenses are not divided by branch. Cash writes remain branch-checked.
   IF p.permissions ? 'gastos' THEN
     v_result:=v_result||jsonb_build_object('suppliers',coalesce(st->'suppliers','[]'),'expenses',coalesce(st->'expenses','[]'));
   END IF;
   -- Staff payroll is independent of delivery. Only the assigned branch is visible.
   IF p.permissions ? 'empleados' OR p.permissions ? 'nomina' OR p.permissions ? 'vales' THEN
     v_result:=v_result||jsonb_build_object('employees',coalesce((SELECT jsonb_agg(CASE WHEN p.permissions ? 'empleados' OR p.permissions ? 'nomina' THEN x ELSE x-'salaryBs'-'salaryCents' END) FROM jsonb_array_elements(coalesce(st->'employees','[]')) x WHERE true),'[]'));
     IF p.permissions ? 'empleados' OR p.permissions ? 'nomina' THEN
       v_result:=v_result||jsonb_build_object('employeePurchases',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(coalesce(st->'employeePurchases','[]')) x WHERE true),'[]'),'payroll',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(coalesce(st->'payroll','[]')) x WHERE true),'[]'));
     END IF;
     v_result:=v_result||jsonb_build_object('employeeAdvances',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(coalesce(st->'employeeAdvances','[]')) x WHERE true),'[]'));
   END IF;
   -- Consolidated administration: no cash/operational order access from reporting alone.
   IF p.permissions ? 'consumos' THEN
     v_result:=v_result||jsonb_build_object('employees',coalesce((SELECT jsonb_agg(CASE WHEN p.permissions ? 'empleados' OR p.permissions ? 'nomina' THEN x ELSE x-'salaryBs'-'salaryCents' END) FROM jsonb_array_elements(coalesce(st->'employees','[]')) x),'[]'));
   END IF;
   IF p.permissions ? 'divisas' THEN
     v_result:=v_result||jsonb_build_object('fxTrades',coalesce((SELECT jsonb_agg(t) FROM jsonb_array_elements(coalesce(st->'fxTrades','[]')) t WHERE global_admin OR t->>'branchId'=b),'[]'),'fxCash',keiko_private.fx_cash_balances(st,CASE WHEN global_admin THEN NULL ELSE b END));
   END IF;
   -- Reporting access never expands operational access or exposes customer contacts.
   IF p.permissions ? 'reportes' THEN
     v_result:=v_result||jsonb_build_object('reportData',jsonb_build_object(
       'workSession',j,'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x->'id','name',x->'name','active',x->'active')) FROM jsonb_array_elements(coalesce(st->'branches','[]')) x WHERE p.role='manager' OR x->>'id'=b),'[]'),
       'allBranches',p.role='manager',
       'globalFinance',p.role='manager',
       'expenses',CASE WHEN p.role='manager' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('at',e->'at','currency',e->'currency','total',e->'total','paid',e->'paid','balance',e->'balance')) FROM jsonb_array_elements(coalesce(st->'expenses','[]')) e),'[]') ELSE '[]'::jsonb END,
       'payroll',CASE WHEN p.role='manager' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('at',e->'at','branchId',e->'branchId','netBs',e->'netBs')) FROM jsonb_array_elements(coalesce(st->'payroll','[]')) e),'[]') ELSE '[]'::jsonb END,
       'fxTrades',CASE WHEN p.role='manager' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',t->'id','at',t->'at','branchId',t->'branchId','kind',t->'kind','usd',t->'usd','bs',t->'bs','bsPerUsd',t->'bsPerUsd')) FROM jsonb_array_elements(coalesce(st->'fxTrades','[]')) t),'[]') ELSE '[]'::jsonb END,
       'delivery',CASE WHEN p.role='manager' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('branchId',o->'branchId','paidAt',o->'paidAt','driverCurrency',o->'driverCurrency','driverFeeCents',o->'driverFeeCents','settled',o->'settled','cashUsdCents',o->'cashUsdCents','receivedCents',o->'receivedCents')) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'origin'='delivery' AND nullif(o->>'driverId','') IS NOT NULL AND o->>'paidAt' IS NOT NULL),'[]') ELSE '[]'::jsonb END,
       'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','branchId',coalesce(o->'branchId','"central"'::jsonb),'paidAt',o->'paidAt','status',o->'status','discountPercent',o->'discountPercent','customerFeeCents',o->'customerFeeCents','items',coalesce((SELECT jsonb_agg(jsonb_build_object('qty',i->'qty','price',i->'price')) FROM jsonb_array_elements(coalesce(o->'items','[]')) i),'[]'),'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('method',pay->'method','amountUsd',pay->'amountUsd')) FROM jsonb_array_elements(coalesce(o->'payments','[]')) pay),'[]'))) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'paidAt' IS NOT NULL AND (p.role='manager' OR coalesce(o->>'branchId','central')=b)),'[]'),
       'stockMovements',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m->'id','at',m->'at','branchId',m->'branchId')) FROM jsonb_array_elements(coalesce(st->'stockMovements','[]')) m WHERE p.role='manager' OR m->>'branchId'=b),'[]')
     ));
   END IF;
   IF p.permissions ? 'comandas' OR p.permissions ? 'ventas' OR p.permissions ? 'cocina' THEN
     v_result:=v_result||jsonb_build_object('comandaHistory',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','branchId',coalesce(o->'branchId','"central"'::jsonb),'origin',o->'origin','tableId',o->'tableId','status',o->'status','createdAt',o->'createdAt','paidAt',o->'paidAt','createdBy',o->'createdBy','cashierId',o->'cashierId','preparingAt',o->'preparingAt','preparedBy',o->'preparedBy','readyAt',o->'readyAt','readyBy',o->'readyBy','deliveredAt',o->'deliveredAt','deliveredBy',o->'deliveredBy','cancelledAt',o->'cancelledAt','cancelReason',o->'cancelReason','items',coalesce((SELECT jsonb_agg(jsonb_build_object('name',i->'name','qty',i->'qty','productId',i->'productId','note',i->'note','recipeSnapshot',i->'recipeSnapshot')) FROM jsonb_array_elements(coalesce(o->'items','[]')) i),'[]')) || CASE WHEN p.permissions ? 'ventas' THEN jsonb_build_object('payments',coalesce((SELECT jsonb_agg(jsonb_build_object('method',v->'method','changeBs',v->'changeBs','changeUsd',v->'changeUsd')) FROM jsonb_array_elements(coalesce(o->'payments','[]')) v),'[]')) ELSE '{}'::jsonb END) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE global_admin OR coalesce(o->>'branchId','central')=b),'[]'));
     v_result:=v_result||jsonb_build_object('comandaActors',coalesce((SELECT jsonb_object_agg(pr.id::text,pr.full_name) FROM public.profiles pr WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(v_result->'comandaHistory') o WHERE pr.id::text IN (o->>'createdBy',o->>'cashierId',o->>'preparedBy',o->>'readyBy',o->>'deliveredBy'))),'{}'));
   END IF;
   IF p.permissions ? 'empleados' OR p.permissions ? 'nomina' OR p.permissions ? 'vales' THEN
     v_result:=v_result||jsonb_build_object('payrollDrivers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',pr.id,'name',pr.full_name,'active',pr.active)) FROM public.profiles pr WHERE pr.role='delivery'),'[]'));
   END IF;
   IF p.permissions ? 'nomina' OR p.permissions ? 'empleados' THEN
     v_result:=v_result||jsonb_build_object('deliveryPayrollOrders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o->'id','driverId',o->'driverId','status',o->'status','driverCurrency',o->'driverCurrency','driverFeeCents',o->'driverFeeCents','settled',o->'settled','settledAt',o->'settledAt','settledNetCents',o->'settledNetCents','driverAdvanceCents',o->'driverAdvanceCents','cashUsdCents',o->'cashUsdCents','receivedCents',o->'receivedCents','deliveredAt',o->'deliveredAt','branchId',o->'branchId')) FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'origin'='delivery' AND o->>'driverId' IS NOT NULL),'[]'));
   END IF;
   IF p.permissions ? 'delivery' AND p.permissions ? 'delivery_settle' THEN
     v_result:=v_result||jsonb_build_object('driverAdvanceBalances',coalesce((SELECT jsonb_object_agg(x.driver_id,keiko_private.driver_advance_balance(st,x.driver_id)) FROM (SELECT DISTINCT o->>'driverId' AS driver_id FROM jsonb_array_elements(coalesce(st->'orders','[]')) o WHERE o->>'branchId'=b AND o->>'driverId' IS NOT NULL) x),'{}'));
   END IF;
   st:=v_result;
 END IF;
 RETURN jsonb_build_object('payload',st,'revision',rev);
END $function$;
