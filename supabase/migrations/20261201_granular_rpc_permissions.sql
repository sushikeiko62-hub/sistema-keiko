
CREATE OR REPLACE FUNCTION keiko_private.has_permission(permission_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS(
    SELECT 1 FROM public.profiles p
    WHERE p.id=(SELECT auth.uid()) AND p.active
      AND (
        p.role='owner'
        OR (p.role IN ('manager','cashier','kitchen')
          AND COALESCE(p.permissions,'[]'::jsonb) ? permission_key)
      )
  );
$function$;
REVOKE ALL ON FUNCTION keiko_private.has_permission(text) FROM PUBLIC,anon,authenticated;

DO $migration$
DECLARE rec record; ddl text; needle text; replacement text;
BEGIN
  FOR rec IN
    SELECT p.oid,p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN
      ('adjust_inventory','create_counter_order','open_cash_shift','pay_order')
  LOOP
    ddl:=pg_get_functiondef(rec.oid);
    CASE rec.proname
      WHEN 'adjust_inventory' THEN
        needle:='if not public.is_staff(array[''owner'',''manager'']) then';
        replacement:='if not public.is_staff(array[''owner'',''manager'']) or not keiko_private.has_permission(''sucursal'') then';
      WHEN 'create_counter_order' THEN
        needle:='if not public.is_staff(array[''owner'',''manager'',''cashier'']) then';
        replacement:='if not public.is_staff(array[''owner'',''manager'',''cashier'']) or not keiko_private.has_permission(''ventas'') then';
      WHEN 'open_cash_shift' THEN
        needle:='if not public.is_staff(array[''owner'',''manager'',''cashier'']) then';
        replacement:='if not public.is_staff(array[''owner'',''manager'',''cashier'']) or not keiko_private.has_permission(''caja'') then';
      WHEN 'pay_order' THEN
        needle:='if not public.is_staff(array[''owner'',''manager'',''cashier'']) then';
        replacement:='if not public.is_staff(array[''owner'',''manager'',''cashier'']) or not keiko_private.has_permission(''ventas'') then';
    END CASE;
    IF position(needle in ddl)=0 THEN
      RAISE EXCEPTION 'Cannot add permission check to %. Existing function changed.',rec.proname;
    END IF;
    EXECUTE replace(ddl,needle,replacement);
  END LOOP;
END
$migration$;
