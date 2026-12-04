-- Fixtures exclusivamente ficticios para PostgreSQL efímero de CI.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE SCHEMA keiko_private;
CREATE TABLE public.profiles(id uuid primary key,role text,active boolean,permissions jsonb,branch_id text);
CREATE TABLE public.keiko_app_state(id text primary key,payload jsonb,revision bigint,updated_at timestamptz,updated_by uuid);
CREATE TABLE keiko_private.operation_receipts(request_id uuid primary key,actor_id uuid,action text,result jsonb);
INSERT INTO profiles VALUES
('00000000-0000-4000-8000-000000000001','owner',true,'[]','central'),
('00000000-0000-4000-8000-000000000002','cashier',true,'["ventas","caja"]','central'),
('00000000-0000-4000-8000-000000000003','cashier',false,'["ventas"]','central');
INSERT INTO keiko_app_state VALUES ('primary','{
 "branches":[{"id":"central","active":true}],
 "settings":{"activeBranchId":"central","bsPerUsd":100,"bcvRateMeta":{"moneda":"EUR","consultadoEn":"2026-12-04"}},
 "products":[{"id":"p","recipe":[{"ingredientId":"i","quantity":1}]}],
 "ingredients":[{"id":"i","stock":10,"unitCostUsd":1}],
 "orders":[
 {"id":"d1","branchId":"central","origin":"local","status":"pending","version":1,"items":[{"productId":"p","qty":1,"price":10}]},
 {"id":"d2","branchId":"central","origin":"local","status":"pending","version":1,"items":[{"productId":"p","qty":1,"price":10}]},
 {"id":"d3","branchId":"central","origin":"local","status":"pending","version":1,"items":[{"productId":"p","qty":1,"price":10}]}],
 "sessions":[{"id":"s","branchId":"central","openedAt":"2026-12-01","openedBy":"00000000-0000-4000-8000-000000000002","openingBs":1000,"openingUsd":100,"movements":[]}],
 "employees":[{"id":"e","active":true,"branchId":"central","salaryBs":700}],"employeePurchases":[],"payroll":[],"stockMovements":[]
}',0,now(),null);
