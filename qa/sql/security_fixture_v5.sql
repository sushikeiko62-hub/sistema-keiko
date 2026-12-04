-- Real PostgreSQL policies against fake storage and identities. Never apply to production.
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anon NOLOGIN;
GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
CREATE FUNCTION public.is_staff(allowed text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.active AND p.role=ANY(allowed))
$$;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.keiko_app_state ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.profiles TO authenticated;
GRANT SELECT,UPDATE ON public.keiko_app_state TO authenticated;
CREATE POLICY profiles_manage ON public.profiles FOR ALL TO authenticated USING(public.is_staff(ARRAY['owner'])) WITH CHECK(public.is_staff(ARRAY['owner']));
CREATE POLICY profiles_read ON public.profiles FOR SELECT TO authenticated USING(id=(SELECT auth.uid()) OR public.is_staff(ARRAY['owner','manager']));
CREATE POLICY owner_read_state ON public.keiko_app_state FOR SELECT TO authenticated USING(public.is_staff(ARRAY['owner']));
CREATE POLICY owner_update_state ON public.keiko_app_state FOR UPDATE TO authenticated USING(public.is_staff(ARRAY['owner'])) WITH CHECK(public.is_staff(ARRAY['owner']));
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO authenticated,anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated,anon;
-- Simulate accidental broad policy to exercise restrictive guard.
CREATE POLICY qa_broad ON storage.objects FOR ALL TO authenticated,anon USING(true) WITH CHECK(true);
