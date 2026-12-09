-- Remove duplicate permissive SELECT policies without changing who can read or write.
-- The original *_manage policies were FOR ALL and overlapped with *_read / *_staff.
-- Keep the existing read policies; scope management policies to INSERT, UPDATE and DELETE.

begin;

drop policy if exists categories_manage on public.categories;
drop policy if exists categories_insert on public.categories;
drop policy if exists categories_update on public.categories;
drop policy if exists categories_delete on public.categories;
create policy categories_insert on public.categories
  for insert to authenticated
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy categories_update on public.categories
  for update to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]))
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy categories_delete on public.categories
  for delete to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]));

drop policy if exists ingredients_manage on public.ingredients;
drop policy if exists ingredients_insert on public.ingredients;
drop policy if exists ingredients_update on public.ingredients;
drop policy if exists ingredients_delete on public.ingredients;
create policy ingredients_insert on public.ingredients
  for insert to authenticated
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy ingredients_update on public.ingredients
  for update to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]))
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy ingredients_delete on public.ingredients
  for delete to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]));

drop policy if exists products_manage on public.products;
drop policy if exists products_insert on public.products;
drop policy if exists products_update on public.products;
drop policy if exists products_delete on public.products;
create policy products_insert on public.products
  for insert to authenticated
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy products_update on public.products
  for update to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]))
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy products_delete on public.products
  for delete to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]));

drop policy if exists profiles_manage on public.profiles;
drop policy if exists profiles_insert on public.profiles;
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_delete on public.profiles;
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (public.is_staff(ARRAY['owner'::text]));
create policy profiles_update on public.profiles
  for update to authenticated
  using (public.is_staff(ARRAY['owner'::text]))
  with check (public.is_staff(ARRAY['owner'::text]));
create policy profiles_delete on public.profiles
  for delete to authenticated
  using (public.is_staff(ARRAY['owner'::text]));

drop policy if exists recipes_manage on public.recipes;
drop policy if exists recipes_insert on public.recipes;
drop policy if exists recipes_update on public.recipes;
drop policy if exists recipes_delete on public.recipes;
create policy recipes_insert on public.recipes
  for insert to authenticated
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy recipes_update on public.recipes
  for update to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]))
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy recipes_delete on public.recipes
  for delete to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]));

drop policy if exists tables_manage on public.tables;
drop policy if exists tables_insert on public.tables;
drop policy if exists tables_update on public.tables;
drop policy if exists tables_delete on public.tables;
create policy tables_insert on public.tables
  for insert to authenticated
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy tables_update on public.tables
  for update to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]))
  with check (public.is_staff(ARRAY['owner'::text, 'manager'::text]));
create policy tables_delete on public.tables
  for delete to authenticated
  using (public.is_staff(ARRAY['owner'::text, 'manager'::text]));

commit;
