-- SUSHI KEIKO V4 — estructura inicial multi-sucursal para Supabase PostgreSQL.
-- NO ejecutar en producción sin pruebas de permisos y migración de datos.
-- La aplicación V3 todavía no escribe en estas tablas: integración pendiente.
create extension if not exists pgcrypto;

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.branch_members (
  branch_id uuid not null references public.branches(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','cashier','branch','kitchen','delivery')),
  active boolean not null default true,
  primary key (branch_id,profile_id)
);

create table if not exists public.page_permissions (
  branch_id uuid not null,
  profile_id uuid not null,
  page text not null check (length(page) between 1 and 60),
  allowed boolean not null default false,
  primary key(branch_id,profile_id,page),
  foreign key (branch_id,profile_id) references public.branch_members(branch_id,profile_id) on delete cascade
);

-- SECURITY DEFINER: consultas de membresía evitando recursión en RLS.
-- Son SOLO de consulta; nunca deben aceptar un identificador de actor como autoridad.
create or replace function public.member_of(p_branch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.branch_members bm
 where bm.branch_id=p_branch and bm.profile_id=(select auth.uid()) and bm.active)
$$;
create or replace function public.has_branch_page(p_branch uuid,p_page text)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (
 select 1 from public.branch_members bm
 left join public.page_permissions pp on pp.branch_id=bm.branch_id
 and pp.profile_id=bm.profile_id and pp.page=p_page
 where bm.branch_id=p_branch and bm.profile_id=(select auth.uid()) and bm.active
 and (case when bm.role='owner' then true else coalesce(pp.allowed,false) end))
$$;
create or replace function public.is_branch_manager(p_branch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.branch_members bm where
 bm.branch_id=p_branch and bm.profile_id=(select auth.uid())
 and bm.active and bm.role in ('owner','admin'))
$$;
revoke all on function public.member_of(uuid) from public;
revoke all on function public.has_branch_page(uuid,text) from public;
revoke all on function public.is_branch_manager(uuid) from public;
grant execute on function public.member_of(uuid),public.has_branch_page(uuid,text),public.is_branch_manager(uuid) to authenticated;

create table if not exists public.products (
 id uuid primary key default gen_random_uuid(),
 name text not null, category text not null default 'General', description text,
 price_usd numeric(14,2) not null check(price_usd>=0),
 image_path text, available boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.ingredients (
 id uuid primary key default gen_random_uuid(),
 name text not null, unit text not null,
 unit_cost_usd numeric(14,6) not null default 0 check(unit_cost_usd>=0),
 min_qty numeric(16,3) not null default 0
);
create table if not exists public.recipes (
 product_id uuid references public.products(id) on delete cascade,
 ingredient_id uuid references public.ingredients(id),
 qty numeric(16,3) not null check(qty>0),
 primary key(product_id,ingredient_id)
);
create table if not exists public.branch_stock (
 branch_id uuid not null references public.branches(id),
 ingredient_id uuid not null references public.ingredients(id),
 qty numeric(16,3) not null default 0 check(qty>=0),
 version bigint not null default 0,
 primary key(branch_id,ingredient_id)
);
create table if not exists public.stock_movements (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 ingredient_id uuid not null references public.ingredients(id),
 qty_delta numeric(16,3) not null check(qty_delta<>0),
 reason text not null, source_id uuid,
 performed_by uuid references public.profiles(id),
 created_at timestamptz not null default now()
);

create table if not exists public.cash_sessions (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 opened_by uuid not null references public.profiles(id),
 closed_by uuid references public.profiles(id),
 opened_at timestamptz not null default now(),
 closed_at timestamptz,
 opening_usd numeric(14,2) not null default 0,
 opening_ves numeric(16,2) not null default 0,
 counted_usd numeric(14,2),counted_ves numeric(16,2),
 check (closed_at is null or closed_at >= opened_at)
);
create unique index if not exists one_open_cash_per_branch
 on public.cash_sessions(branch_id) where closed_at is null;

create table if not exists public.orders (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 created_by uuid references public.profiles(id),
 origin text not null check(origin in ('local','qr','delivery','employee')),
 status text not null default 'pending' check(status in ('pending','approved','preparing','ready','delivered','cancelled')),
 table_label text, customer_name text, address text,
 total_usd numeric(14,2) not null check(total_usd>=0),
 created_at timestamptz not null default now(),
 paid_at timestamptz, cancelled_at timestamptz,
 version bigint not null default 1,
 client_request_id uuid not null unique -- evita duplicación de una petición reenviada
);
create table if not exists public.order_items (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 product_id uuid references public.products(id),
 name_snapshot text not null,
 unit_price_usd numeric(14,2) not null check(unit_price_usd>=0),
 qty numeric(12,3) not null check(qty>0)
);
create table if not exists public.payments (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 cash_session_id uuid references public.cash_sessions(id),
 method text not null,
 received_amount numeric(16,2) not null check(received_amount>0),
 received_currency text not null check(received_currency in ('USD','VES')),
 applied_usd numeric(14,2) not null check(applied_usd>=0),
 change_usd numeric(14,2) not null default 0,
 change_ves numeric(16,2) not null default 0,
 rate_ves_per_usd numeric(16,4),
 payment_reference text, verified boolean not null default false,
 created_at timestamptz not null default now()
);

create table if not exists public.employees (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 profile_id uuid references public.profiles(id),
 full_name text not null,
 salary_ves numeric(16,2) not null default 0,
 active boolean not null default true
);
create table if not exists public.attendance (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 employee_id uuid not null references public.employees(id),
 event_type text not null check(event_type in ('entrada','salida','falta','retardo')),
 occurred_at timestamptz not null default now()
);
create table if not exists public.employee_consumptions (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 employee_id uuid not null references public.employees(id),
 order_id uuid unique references public.orders(id),
 total_usd numeric(14,2) not null check(total_usd>=0),
 authorized_by uuid not null references public.profiles(id),
 status text not null default 'pending' check(status in ('pending','deducted','reversed')),
 payroll_run_id uuid,
 created_at timestamptz not null default now()
);
create table if not exists public.payroll_runs (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 employee_id uuid not null references public.employees(id),
 period_start date not null,period_end date not null,
 gross_ves numeric(16,2) not null,
 consumption_deduction_ves numeric(16,2) not null default 0,
 advance_deduction_ves numeric(16,2) not null default 0,
 net_ves numeric(16,2) not null,
 rate_ves_per_usd numeric(16,4) not null,
 authorized_by uuid references public.profiles(id),
 paid_at timestamptz,
 unique(employee_id,period_start,period_end)
);
alter table public.employee_consumptions add constraint employee_consumptions_payroll_fk
 foreign key(payroll_run_id) references public.payroll_runs(id);
create table if not exists public.salary_advances (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 employee_id uuid not null references public.employees(id),
 amount_ves numeric(16,2) not null check(amount_ves>0),
 remaining_ves numeric(16,2) not null check(remaining_ves>=0),
 issued_at timestamptz not null default now()
);
create table if not exists public.delivery_trips (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 driver_id uuid references public.employees(id),
 assigned_by uuid references public.profiles(id),
 status text not null default 'assigned',
 created_at timestamptz not null default now(),
 delivered_at timestamptz
);
create table if not exists public.trip_orders (
 trip_id uuid not null references public.delivery_trips(id),
 order_id uuid not null unique references public.orders(id),
 primary key(trip_id,order_id)
);
create table if not exists public.extra_trips (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 driver_id uuid references public.employees(id),
 description text not null,
 fee_ves numeric(16,2) not null check(fee_ves>=0),
 authorized_by uuid references public.profiles(id),
 created_at timestamptz not null default now()
);
create table if not exists public.audit_log (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id),
 actor_id uuid references public.profiles(id),
 approver_id uuid references public.profiles(id),
 action text not null, target_table text, target_id uuid,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);

-- Seguridad: ninguna tabla operativa se modifica directamente desde el navegador.
-- Para cobrar, consumir inventario, anular o procesar nómina se requieren RPC transaccionales.
do $$
declare t text;
begin
 foreach t in array array[
  'branches','profiles','branch_members','page_permissions','products','ingredients','recipes',
  'branch_stock','stock_movements','cash_sessions','orders','order_items','payments',
  'employees','attendance','employee_consumptions','payroll_runs','salary_advances',
  'delivery_trips','trip_orders','extra_trips','audit_log'
 ] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke insert,update,delete on public.%I from anon,authenticated',t);
 end loop;
end $$;

-- Lectura por sucursal; nunca lectura global para una cajera.
create policy branch_read on public.branches for select to authenticated
 using (public.member_of(id));
create policy profile_self on public.profiles for select to authenticated
 using (id=(select auth.uid()));
create policy membership_self on public.branch_members for select to authenticated
 using (profile_id=(select auth.uid()));
create policy permissions_self on public.page_permissions for select to authenticated
 using (profile_id=(select auth.uid()));
create policy products_read on public.products for select to authenticated using (true);
create policy ingredients_read on public.ingredients for select to authenticated using (true);
create policy recipes_read on public.recipes for select to authenticated using (true);
create policy stock_read on public.branch_stock for select to authenticated
 using (public.member_of(branch_id));
create policy movement_read on public.stock_movements for select to authenticated
 using (public.member_of(branch_id));
create policy cash_read on public.cash_sessions for select to authenticated
 using (public.has_branch_page(branch_id,'caja'));
create policy order_read on public.orders for select to authenticated
 using (public.has_branch_page(branch_id,'ventas') or public.has_branch_page(branch_id,'cocina') or public.has_branch_page(branch_id,'delivery'));
create policy order_items_read on public.order_items for select to authenticated
 using (exists(select 1 from public.orders o where o.id=order_id and public.member_of(o.branch_id)));
create policy payment_read on public.payments for select to authenticated
 using (exists(select 1 from public.orders o where o.id=order_id and public.has_branch_page(o.branch_id,'caja')));
create policy employees_read on public.employees for select to authenticated
 using (public.has_branch_page(branch_id,'empleados'));
create policy attendance_read on public.attendance for select to authenticated
 using (public.has_branch_page(branch_id,'empleados'));
create policy employee_consumptions_read on public.employee_consumptions for select to authenticated
 using (public.has_branch_page(branch_id,'empleados') or public.has_branch_page(branch_id,'consumos'));
create policy payroll_read on public.payroll_runs for select to authenticated
 using (public.has_branch_page(branch_id,'empleados'));
create policy advance_read on public.salary_advances for select to authenticated
 using (public.has_branch_page(branch_id,'empleados'));
create policy trips_read on public.delivery_trips for select to authenticated
 using (public.has_branch_page(branch_id,'delivery'));
create policy trip_orders_read on public.trip_orders for select to authenticated
 using (exists(select 1 from public.delivery_trips t where t.id=trip_id and public.has_branch_page(t.branch_id,'delivery')));
create policy extra_trips_read on public.extra_trips for select to authenticated
 using (public.has_branch_page(branch_id,'delivery'));
create policy audit_read on public.audit_log for select to authenticated
 using (public.is_branch_manager(branch_id));

-- Autorizaciones con contraseña: implementar como endpoint seguro en servidor.
-- No confiar en datos de aprobación enviados solo por el navegador.
-- Backups: programar pg_dump/PITR y copia SEPARADA de objetos de Storage.
