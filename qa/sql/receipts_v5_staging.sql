-- STAGING ONLY: private bucket. No access for anonymous or non-owner users.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('keiko-expense-receipts','keiko-expense-receipts',false,5242880,ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=5242880,allowed_mime_types=EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS keiko_receipt_read ON storage.objects;
DROP POLICY IF EXISTS keiko_receipt_insert ON storage.objects;
CREATE POLICY keiko_receipt_read ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='keiko-expense-receipts' AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.active AND p.role='owner'));
CREATE POLICY keiko_receipt_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK(bucket_id='keiko-expense-receipts' AND split_part(name,'/',1)=(SELECT auth.uid())::text AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.active AND p.role='owner'));
-- Restrictive policy blocks broader existing permissive policies for this bucket.
DROP POLICY IF EXISTS keiko_receipt_guard ON storage.objects;
CREATE POLICY keiko_receipt_guard ON storage.objects AS RESTRICTIVE FOR ALL TO public
USING(bucket_id<>'keiko-expense-receipts' OR EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.active AND p.role='owner'))
WITH CHECK(bucket_id<>'keiko-expense-receipts' OR (split_part(name,'/',1)=(SELECT auth.uid())::text AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.active AND p.role='owner')));
