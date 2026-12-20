-- Sushi Keiko v5.14: señal ligera para sincronizacion sin descargar imagenes
-- El estado de ventas sigue protegiendose con keiko_operator_snapshot.
-- Esta funcion SOLO revela revision + datos que el mismo usuario ya podia leer.
CREATE OR REPLACE FUNCTION public.keiko_operator_poll()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  p public.profiles%ROWTYPE;
  v_revision bigint;
  v_jornada jsonb;
  v_branch text;
  v_drivers jsonb := '[]'::jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Inicia sesion' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO p FROM public.profiles WHERE id = v_user AND active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario sin perfil activo' USING ERRCODE = '42501';
  END IF;

  SELECT revision INTO v_revision
  FROM public.keiko_app_state
  WHERE id = 'primary';
  IF v_revision IS NULL THEN
    RAISE EXCEPTION 'Sistema sin inicializar';
  END IF;

  v_jornada := keiko_private.jornada_actual(v_user);
  v_branch := COALESCE(keiko_private.jornada_sede(v_user), '__no_jornada__');

  -- Mismo alcance de deliveryDrivers que keiko_operator_snapshot:
  -- owner: global; personal autorizado: su sede; repartidores: sin lista.
  IF p.role = 'owner' THEN
    v_drivers := keiko_private.jornada_drivers(NULL);
  ELSIF p.role <> 'delivery' AND COALESCE(p.permissions, '[]'::jsonb) ? 'delivery' THEN
    v_drivers := keiko_private.jornada_drivers(v_branch);
  END IF;

  RETURN jsonb_build_object(
    'revision', v_revision,
    'workSession', v_jornada,
    'deliveryDrivers', COALESCE(v_drivers, '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.keiko_operator_poll() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.keiko_operator_poll() TO authenticated;
COMMENT ON FUNCTION public.keiko_operator_poll() IS
  'Lightweight authenticated poll for POS revision, work session and authorized drivers; no images or orders.';
