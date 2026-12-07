-- Exclusivamente para el fixture de CI; todos los datos se revierten.
BEGIN;
CREATE OR REPLACE FUNCTION keiko_private.jornada_actual(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"mode":"admin"}'::jsonb $$;
CREATE OR REPLACE FUNCTION keiko_private.jornada_sede(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'central'::text $$;
\ir personal_v59.sql
REVOKE ALL ON FUNCTION public.keiko_employee_operate(text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.keiko_employee_operate(text,jsonb,uuid) TO authenticated;
UPDATE public.keiko_app_state SET payload=payload||'{"employees":[{"id":"e","active":true,"name":"QA"}],"attendance":[],"payroll":[{"id":"p","employeeId":"e"}],"employeeAdvances":[],"employeePurchases":[]}'::jsonb WHERE id='primary';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ DECLARE d date:=(now() AT TIME ZONE 'America/Caracas')::date; v jsonb; BEGIN
 v:=public.keiko_employee_operate('attendance_mark',jsonb_build_object('employeeId','e','type','inasistencia','day',(d-1)::text),gen_random_uuid());
 IF v#>>'{result,type}'<>'inasistencia' OR v#>>'{result,day}'<>(d-1)::text THEN RAISE EXCEPTION 'Falta incorrecta';END IF;
 BEGIN PERFORM public.keiko_employee_operate('attendance_mark',jsonb_build_object('employeeId','e','type','entrada','day',(d-1)::text),gen_random_uuid());RAISE EXCEPTION 'Debe rechazar duplicado';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Ya existe un registro para ese día' THEN RAISE;END IF;END;
 BEGIN PERFORM public.keiko_employee_operate('attendance_mark',jsonb_build_object('employeeId','e','day',(d+1)::text),gen_random_uuid());RAISE EXCEPTION 'Debe rechazar futuro';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'No puedes registrar días futuros' THEN RAISE;END IF;END;
 v:=public.keiko_employee_operate('employee_set_active','{"employeeId":"e","active":false}',gen_random_uuid());
 IF v#>>'{result,active}'<>'false' THEN RAISE EXCEPTION 'Baja incorrecta';END IF;
 v:=public.keiko_employee_operate('employee_set_active','{"employeeId":"e","active":true}',gen_random_uuid());
 IF v#>>'{result,active}'<>'true' THEN RAISE EXCEPTION 'Reactivación incorrecta';END IF;
END $$;
RESET ROLE;
DO $$ DECLARE s jsonb;BEGIN SELECT payload INTO s FROM public.keiko_app_state WHERE id='primary';IF jsonb_array_length(s->'attendance')<>1 OR jsonb_array_length(s->'payroll')<>1 OR jsonb_array_length(s->'employees')<>1 THEN RAISE EXCEPTION 'Historial alterado';END IF;END $$;
ROLLBACK;