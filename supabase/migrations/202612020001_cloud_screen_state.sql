-- Sushi Keiko: primera etapa de conexión de pantallas a un estado central.
-- Puente temporal para propietario. No sustituye a las transacciones POS normalizadas.
-- Sin credenciales, ventas ni existencias ficticias.
insert into public.keiko_app_state (id,payload,revision,updated_at)
values ('primary', jsonb_build_object(
 'settings', jsonb_build_object('businessName','SUSHI KEIKO','whatsapp','','bsPerUsd',null,'bcvRateMeta',null,'activeBranchId','central'),
 'branches',jsonb_build_array(jsonb_build_object('id','central','name','Sucursal principal','active',true)),
 'tables','[]'::jsonb,'products','[]'::jsonb,'ingredients','[]'::jsonb,
 'orders','[]'::jsonb,'sessions','[]'::jsonb,'stockMovements','[]'::jsonb,
 'branchStocks','{}'::jsonb,'authorizations','[]'::jsonb,'employees','[]'::jsonb,
 'employeePurchases','[]'::jsonb,'attendance','[]'::jsonb,'payroll','[]'::jsonb,
 'trips','[]'::jsonb,'extraTrips','[]'::jsonb
), 0,now())
on conflict (id) do nothing;

create or replace function public.keiko_commit_state(p_expected_revision bigint, p_payload jsonb)
returns bigint language plpgsql security invoker set search_path = ''
as $$
declare v_revision bigint;
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.profiles p where p.id = (select auth.uid())
      and p.active is true and p.role='owner'
  ) then raise exception 'Solo el dueño puede modificar el estado compartido' using errcode = '42501'; end if;
  if jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text)>2097152 then
    raise exception 'Estado inválido o demasiado grande' using errcode='22023'; end if;
  if p_payload ? 'users' or p_payload ? 'passwords' or p_payload ? 'auth' then
    raise exception 'No se admiten credenciales o cuentas en el estado compartido' using errcode='22023'; end if;
  if jsonb_typeof(p_payload->'products')<>'array'
     or jsonb_typeof(p_payload->'orders')<>'array'
     or jsonb_typeof(p_payload->'sessions')<>'array'
     or jsonb_typeof(p_payload->'settings')<>'object' then
    raise exception 'Faltan secciones obligatorias' using errcode='22023'; end if;
  update public.keiko_app_state
  set payload=p_payload, revision=revision+1, updated_at=now(),updated_by=(select auth.uid())
  where id='primary' and revision=p_expected_revision returning revision into v_revision;
  if v_revision is null then raise exception 'Conflicto de edición: actualiza antes de intentar nuevamente' using errcode='40001'; end if;
  return v_revision;
end $$;
revoke all on function public.keiko_commit_state(bigint,jsonb) from public, anon;
grant execute on function public.keiko_commit_state(bigint,jsonb) to authenticated;

-- Solo devuelve el estado de un pedido a quien conoce su token secreto.
create or replace function public.keiko_public_order_status(p_receipt uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status',o->>'status')
  from public.keiko_app_state s,
       lateral jsonb_array_elements(case when jsonb_typeof(s.payload->'orders')='array'
         then s.payload->'orders' else '[]'::jsonb end) o
  where s.id='primary' and o->>'editToken'=p_receipt::text
  limit 1
$$;
revoke all on function public.keiko_public_order_status(uuid) from public;
grant execute on function public.keiko_public_order_status(uuid) to anon, authenticated;