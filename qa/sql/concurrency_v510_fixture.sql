-- Only for the isolated local CI database; never run against Supabase.
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anon NOLOGIN;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
CREATE TABLE keiko_private.work_jornadas(user_id uuid,auth_session_id uuid,mode text,branch_id text,work_day date);
CREATE TABLE keiko_private.jornada_legacy_window(user_id uuid,branch_id text,expires_at timestamptz);
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.jwt() TO authenticated;
INSERT INTO public.profiles VALUES ('00000000-0000-4000-8000-000000000006','cashier',true,'["ventas","caja"]','other','Cajera B');
INSERT INTO keiko_private.work_jornadas VALUES
('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012','worker','central',(now() AT TIME ZONE 'America/Caracas')::date),
('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000016','worker','other',(now() AT TIME ZONE 'America/Caracas')::date);
UPDATE public.keiko_app_state SET payload=payload||'{"branches":[{"id":"central","active":true},{"id":"other","active":true}],"settings":{"activeBranchId":"central","bsPerUsd":300},"products":[{"id":"p","name":"Roll QA","price":10,"available":true,"recipe":[{"ingredientId":"i","quantity":0.1}]}],"ingredients":[{"id":"i","name":"Arroz QA","unit":"kg","stock":10,"unitCostUsd":1}],"orders":[{"id":"a","branchId":"central","origin":"local","status":"pending","version":1,"items":[{"productId":"p","name":"Roll QA","qty":2,"price":10}]},{"id":"b","branchId":"other","origin":"local","status":"pending","version":1,"items":[{"productId":"p","name":"Roll QA","qty":2,"price":10}]}],"sessions":[{"id":"sa","branchId":"central","openedAt":"2026-12-01T00:00:00Z","openingBs":750,"openingUsd":35,"movements":[]},{"id":"sb","branchId":"other","openedAt":"2026-12-01T00:00:00Z","openingBs":900,"openingUsd":50,"movements":[]}],"stockMovements":[]}'::jsonb,revision=0 WHERE id='primary';
-- Helper definitions copied from the dedicated QA project's schema, not its records.
CREATE OR REPLACE FUNCTION keiko_private.round_bs(n numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
 SELECT sign(n)*(floor(abs(n))+CASE WHEN abs(n)-floor(abs(n))>=0.05 THEN 1 ELSE 0 END)
$function$;

CREATE OR REPLACE FUNCTION keiko_private.round_bs_cents(n numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
 SELECT keiko_private.round_bs(n/100)*100
$function$;

CREATE OR REPLACE FUNCTION keiko_private.canonical_cart(p_catalog jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION keiko_private.cobro_keiko(p_rows jsonb, p_rate numeric, p_total numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE x jsonb; rows jsonb:='[]'; result jsonb:='[]'; bs boolean; m text; raw numeric; n numeric;
 total numeric:=round(p_total*100); u numeric:=0; b numeric:=0; uc numeric:=0; bc numeric:=0; has_bs boolean:=false;
 lo numeric; hi numeric; mid numeric; cu numeric:=0; cb numeric:=0; due numeric:=0; ru numeric; rb numeric; left_usd numeric; left_bs numeric; change numeric; net numeric; applied numeric; record jsonb;
BEGIN
 FOR x IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   m:=x->>'method';raw:=(x->>'amountEntered')::numeric;bs:=m IN ('Punto de venta','Pago móvil','Transferencia','Efectivo Bs');
   n:=CASE WHEN bs THEN keiko_private.round_bs(raw) ELSE round(raw*100) END;
   IF n<=0 THEN RAISE EXCEPTION 'Importe recibido inválido tras redondear'; END IF;
   IF bs THEN
     IF p_rate IS NULL OR p_rate<=0 THEN RAISE EXCEPTION 'Tasa BCV no disponible'; END IF;
     has_bs:=true;b:=b+n;IF m='Efectivo Bs' THEN bc:=bc+n;END IF;
   ELSE u:=u+n;IF m='Efectivo USD' THEN uc:=uc+n;END IF;END IF;
   rows:=rows||jsonb_build_array(x||jsonb_build_object('isBs',bs,'raw',raw,'n',n));
 END LOOP;
 IF NOT has_bs THEN
   cu:=u-total;
   IF cu<0 THEN RAISE EXCEPTION 'El monto recibido no cubre el total del pedido'; END IF;
   IF cu>uc THEN RAISE EXCEPTION 'Exceso sin efectivo para vuelto'; END IF;
 ELSE
   lo:=greatest(0,u-total);hi:=uc;
   IF lo>hi OR keiko_private.round_bs((total-u+hi)*p_rate/100)<b-bc THEN RAISE EXCEPTION 'Exceso sin efectivo para vuelto'; END IF;
   WHILE lo<hi LOOP
     mid:=floor((lo+hi)/2);
     IF keiko_private.round_bs((total-u+mid)*p_rate/100)>=b-bc THEN hi:=mid;ELSE lo:=mid+1;END IF;
   END LOOP;
   cu:=lo;due:=keiko_private.round_bs((total-u+cu)*p_rate/100);
   IF due>b THEN RAISE EXCEPTION 'Pago insuficiente o mixto requiere ajustar importes'; END IF;
   cb:=b-due;
   IF cb>bc THEN RAISE EXCEPTION 'Vuelto supera efectivo'; END IF;
 END IF;
 ru:=cu;rb:=cb;left_usd:=total-u+cu;left_bs:=due;
 FOR x IN SELECT value FROM jsonb_array_elements(rows) LOOP
   m:=x->>'method';bs:=(x->>'isBs')::boolean;n:=(x->>'n')::numeric;raw:=(x->>'raw')::numeric;change:=0;
   IF m='Efectivo USD' THEN change:=least(n,ru);ru:=ru-change;ELSIF m='Efectivo Bs' THEN change:=least(n,rb);rb:=rb-change;END IF;
   net:=n-change;
   IF bs THEN applied:=CASE WHEN left_bs=0 THEN 0 ELSE least(left_usd,round(net*left_usd/left_bs)) END;left_bs:=left_bs-net;left_usd:=left_usd-applied;ELSE applied:=net;END IF;
   record:=jsonb_build_object('id',gen_random_uuid()::text,'method',m,'reference',left(coalesce(x->>'reference',''),64),'currency',CASE WHEN bs THEN 'Bs' ELSE 'USD' END,
    'amountEntered',CASE WHEN bs THEN n ELSE n/100 END,'amountUsd',applied/100,'changeUsd',CASE WHEN bs THEN 0 ELSE change/100 END,'changeBs',CASE WHEN bs THEN change ELSE 0 END,
    'cashImpactBs',CASE WHEN m='Efectivo Bs' THEN net ELSE 0 END,'cashImpactUsd',CASE WHEN m='Efectivo USD' THEN net/100 ELSE 0 END);
   IF bs THEN record:=record||jsonb_build_object('roundingRule','bs-entero-umbral-05-v1','originalAmountBs',raw,'roundingInputBs',round(n-raw,2));END IF;
   result:=result||jsonb_build_array(record);
 END LOOP;
 IF has_bs AND left_usd<>0 THEN RAISE EXCEPTION 'Error de conciliación';END IF;
 RETURN jsonb_build_object('payments',result,'rounding',jsonb_build_object('rule','bs-entero-umbral-05-v1','chargeBs',due,'originalChargeBs',CASE WHEN has_bs THEN (total-u+cu)*p_rate/100 ELSE 0 END,'adjustmentBs',CASE WHEN has_bs THEN round(due-(total-u+cu)*p_rate/100,2) ELSE 0 END));
END $function$;

CREATE OR REPLACE FUNCTION keiko_private.jornada_actual(p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('userId',j.user_id,'mode',j.mode,'branchId',j.branch_id,'day',j.work_day)
 FROM keiko_private.work_jornadas j JOIN public.profiles p ON p.id=j.user_id AND p.active
 WHERE j.user_id=p_user AND j.auth_session_id::text=auth.jwt()->>'session_id'
 AND j.work_day=(now() AT TIME ZONE 'America/Caracas')::date
 AND (j.mode='worker' OR p.role IN ('owner','manager'))
 AND (j.branch_id IS NULL OR EXISTS(SELECT 1 FROM public.keiko_app_state a CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.payload->'branches','[]')) b WHERE a.id='primary' AND b->>'id'=j.branch_id AND b->>'active'='true'));
$function$;

CREATE OR REPLACE FUNCTION keiko_private.jornada_sede(p_user uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN keiko_private.jornada_actual(p_user) IS NOT NULL
   THEN keiko_private.jornada_actual(p_user)->>'branchId'
   ELSE (SELECT w.branch_id FROM keiko_private.jornada_legacy_window w
     JOIN public.profiles p ON p.id=w.user_id AND p.active
     WHERE w.user_id=p_user AND w.expires_at>now()
       AND p.branch_id=w.branch_id
       AND NOT EXISTS(SELECT 1 FROM keiko_private.work_jornadas j WHERE j.user_id=p_user)
       AND EXISTS(SELECT 1 FROM public.keiko_app_state a CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.payload->'branches','[]')) b WHERE a.id='primary' AND b->>'id'=w.branch_id AND b->>'active'='true'))
   END;
$function$;
