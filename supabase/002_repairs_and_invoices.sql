-- ============================================================
-- MIGRATION 002 — Réparations + numérotation des factures
-- À exécuter APRÈS supabase/schema.sql (SQL Editor > New query > Run)
-- ============================================================

-- ============================================================
-- 1) Numérotation automatique des factures (ventes + réparations)
-- ============================================================

create sequence if not exists invoice_seq;

alter table sales add column if not exists invoice_number text;

create function fn_set_invoice_number() returns trigger as $$
declare
  prefix text;
begin
  prefix := case TG_TABLE_NAME when 'sales' then 'VTE' when 'repair_orders' then 'REP' else 'DOC' end;
  new.invoice_number := prefix || '-' || to_char(new.created_at, 'YYYY') || '-' || lpad(nextval('invoice_seq')::text, 5, '0');
  return new;
end;
$$ language plpgsql;

create trigger trg_sales_invoice
  before insert on sales
  for each row execute procedure fn_set_invoice_number();

-- ============================================================
-- 2) Module réparations / atelier
-- ============================================================

create table repair_orders (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references garages(id),
  client_id uuid references clients(id),
  technician_name text,
  vehicle_label text,
  problem_description text,
  status text not null default 'reçu' check (status in ('reçu','en_cours','terminé','livré','annulé')),
  labor_cost numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  invoice_number text,
  received_at date not null default current_date,
  completed_at date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table repair_parts (
  id uuid primary key default gen_random_uuid(),
  repair_order_id uuid not null references repair_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  qty numeric(14,2) not null,
  unit_price numeric(14,2) not null,
  created_at timestamptz not null default now()
);

create trigger trg_repairs_invoice
  before insert on repair_orders
  for each row execute procedure fn_set_invoice_number();

-- ============================================================
-- 3) Fonctions métier — ajout/retrait de pièce = mouvement de stock atomique
-- ============================================================

create function fn_add_repair_part(p_repair_order_id uuid, p_product_id uuid, p_qty numeric, p_unit_price numeric)
returns void as $$
declare
  v_garage_id uuid;
  v_available numeric;
  v_product_name text;
begin
  select garage_id into v_garage_id from repair_orders where id = p_repair_order_id;
  if v_garage_id is null then
    raise exception 'Ordre de réparation introuvable';
  end if;
  if not (is_network_admin() or v_garage_id in (select member_garage_ids())) then
    raise exception 'Accès refusé à ce garage';
  end if;

  select quantity into v_available from stock
    where garage_id = v_garage_id and product_id = p_product_id
    for update;
  if coalesce(v_available, 0) < p_qty then
    select name into v_product_name from products where id = p_product_id;
    raise exception 'Stock insuffisant pour "%": disponible %, demandé %', v_product_name, coalesce(v_available,0), p_qty;
  end if;

  insert into repair_parts (repair_order_id, product_id, qty, unit_price)
  values (p_repair_order_id, p_product_id, p_qty, p_unit_price);

  update stock set quantity = quantity - p_qty, updated_at = now()
    where garage_id = v_garage_id and product_id = p_product_id;

  update repair_orders set total = (
    select coalesce(sum(qty * unit_price), 0) from repair_parts where repair_order_id = p_repair_order_id
  ) + labor_cost
  where id = p_repair_order_id;
end;
$$ language plpgsql security definer;

create function fn_remove_repair_part(p_repair_part_id uuid)
returns void as $$
declare
  v_repair_order_id uuid;
  v_garage_id uuid;
  v_product_id uuid;
  v_qty numeric;
begin
  select repair_order_id, product_id, qty into v_repair_order_id, v_product_id, v_qty
    from repair_parts where id = p_repair_part_id;
  select garage_id into v_garage_id from repair_orders where id = v_repair_order_id;

  if not (is_network_admin() or v_garage_id in (select member_garage_ids())) then
    raise exception 'Accès refusé à ce garage';
  end if;

  delete from repair_parts where id = p_repair_part_id;

  update stock set quantity = quantity + v_qty, updated_at = now()
    where garage_id = v_garage_id and product_id = v_product_id;

  update repair_orders set total = (
    select coalesce(sum(qty * unit_price), 0) from repair_parts where repair_order_id = v_repair_order_id
  ) + labor_cost
  where id = v_repair_order_id;
end;
$$ language plpgsql security definer;

create function fn_update_repair_labor(p_repair_order_id uuid, p_labor_cost numeric)
returns void as $$
declare
  v_garage_id uuid;
begin
  select garage_id into v_garage_id from repair_orders where id = p_repair_order_id;
  if not (is_network_admin() or v_garage_id in (select member_garage_ids())) then
    raise exception 'Accès refusé à ce garage';
  end if;

  update repair_orders set
    labor_cost = p_labor_cost,
    total = (select coalesce(sum(qty * unit_price), 0) from repair_parts where repair_order_id = p_repair_order_id) + p_labor_cost
  where id = p_repair_order_id;
end;
$$ language plpgsql security definer;

-- ============================================================
-- 4) Sécurité par ligne
-- ============================================================

alter table repair_orders enable row level security;
alter table repair_parts enable row level security;

create policy repair_orders_select on repair_orders for select
  using (is_network_admin() or garage_id in (select member_garage_ids()));
create policy repair_orders_insert on repair_orders for insert
  with check (is_network_admin() or garage_id in (select member_garage_ids()));
create policy repair_orders_update on repair_orders for update
  using (is_network_admin() or garage_id in (select member_garage_ids()));

create policy repair_parts_select on repair_parts for select
  using (is_network_admin() or repair_order_id in (
    select id from repair_orders where garage_id in (select member_garage_ids())
  ));

-- ============================================================
-- Note de conception : le "technicien" est un simple champ texte
-- (technician_name), pas une table séparée avec ses propres comptes.
-- Suffisant pour savoir qui a fait quoi sur une facture. Si tu veux un
-- jour suivre la charge de travail ou les performances par technicien,
-- il faudra une vraie table technicians — pas fait ici pour rester simple.
-- ============================================================
