-- Sushi Keiko: hardening de superficie publica Supabase.
-- Evita accesos de anon/auth a tablas historicas no usadas por el POS V4.
-- Preserva acceso explicitamente acotado: perfiles, estado del propietario, catalogo publico.
-- Los comandos de negocio actuales usan keiko_operate/keiko_employee_operate.

-- RLS ya estaba habilitado en las 15 tablas publicas. Los GRANT amplios
-- (incluyendo TRUNCATE/TRIGGER) evadian protecciones que no cubre RLS.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- El publico solo puede leer el tablero sanitizado que actualiza el trigger
-- de keiko_app_state. No dar anon SELECT al estado con datos internos.
GRANT SELECT ON TABLE public.keiko_public_board TO anon, authenticated;

-- Dueño: el frontend y las funciones SECURITY INVOKER necesitan acceso a
-- perfiles y al registro de estado. RLS define qué filas y operaciones permite.
-- Los perfiles de nuevos usuarios son administrados solamente por el dueño.
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.keiko_app_state TO authenticated;

-- El backend V4 nunca llama estas cuatro funciones antiguas; estas escriben
-- otras tablas y podrían crear una contabilidad paralela no sincronizada.
REVOKE ALL ON FUNCTION public.adjust_inventory(uuid,numeric,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_counter_order(jsonb,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.open_cash_shift(numeric,numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pay_order(uuid,text,text,numeric,numeric,text) FROM PUBLIC, anon, authenticated;

-- El creador 'postgres' no debe regalar permisos nuevos a futuro.
-- Supabase tiene otros creadores (supabase_admin) con ACL propias; requiere
-- revisión de despliegues nuevos por separado.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

-- En particular deben continuar operativas las RPCs actuales:
-- keiko_operate / keiko_employee_operate / keiko_operator_snapshot
-- keiko_commit_state (solo dueño), cuatro funciones QR publicas.
-- No tocamos sus ACL existentes, ni servicio service_role, ni pg_catalog/auth.
