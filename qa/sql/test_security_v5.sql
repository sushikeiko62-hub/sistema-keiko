-- PostgreSQL RLS checks under actual non-superuser role, with simulated JWT subject.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
INSERT INTO storage.objects(bucket_id,name) VALUES ('keiko-expense-receipts','00000000-0000-4000-8000-000000000001/gasto/test.pdf');
DO $$ BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='keiko-expense-receipts')<>1 THEN RAISE EXCEPTION 'FAIL: dueño no puede leer comprobante'; END IF;
 IF (SELECT count(*) FROM public.keiko_app_state)<>1 THEN RAISE EXCEPTION 'FAIL: dueño no lee estado'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
DO $$ DECLARE rejected boolean:=false; BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='keiko-expense-receipts')<>0 THEN RAISE EXCEPTION 'FAIL: cajera accede comprobantes'; END IF;
 IF (SELECT count(*) FROM public.keiko_app_state)<>0 THEN RAISE EXCEPTION 'FAIL: cajera accede estado privado'; END IF;
 BEGIN INSERT INTO storage.objects(bucket_id,name) VALUES('keiko-expense-receipts','00000000-0000-4000-8000-000000000002/gasto/test.pdf'); EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'FAIL: cajera sube comprobantes'; END IF;
 UPDATE public.profiles SET role='owner' WHERE id=(SELECT auth.uid());
 IF FOUND THEN RAISE EXCEPTION 'FAIL: escalada de rol'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.keiko_app_state)<>0 OR (SELECT count(*) FROM storage.objects WHERE bucket_id='keiko-expense-receipts')<>0 THEN RAISE EXCEPTION 'FAIL: perfil inactivo'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
DO $$ BEGIN
 BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id='keiko-expense-receipts')<>0 THEN RAISE EXCEPTION 'FAIL: anónimo accede comprobantes'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
DO $$ BEGIN RAISE NOTICE 'RLS: dueño, cajera, perfil inactivo y anónimo verificados'; END $$;
