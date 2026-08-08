-- ============================================================
-- RÉSEAU GARAGES — Schéma Supabase (PostgreSQL)
-- À coller dans Supabase Dashboard > SQL Editor > New query > Run
-- ============================================================

create extension if not exists pgcrypto;

-- ============================================================
-- 1) Référentiels
-- ============================================================

create table garages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  created_at timestamptz not null default now()
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references garages(id) on delete cascade,
  name text not null,
  phone text,
  created_at timestamptz not null default now()
);

-- Fournisseurs partagés entre les 5 garages (pas de garage_id)
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  created_at timestamptz not null default now()
);

-- Catalogue produit partagé (mêmes prix sur le réseau) ; le stock, lui,
-- est propre à chaque garage (table stock ci-dessous).
create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null check (type in ('Engin','Pièce')),
  brand text,
  purchase_price numeric(14,2) not null default 0,
  sale_price numeric(14,2) not null default 0,
  min_stock numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create table stock (
  garage_id uuid not null references garages(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  quantity numeric(14,2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (garage_id, product_id)
);

-- ============================================================
-- 2) Ventes / Achats
-- ============================================================

create table sales (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references garages(id),
  client_id uuid references clients(id),
  total numeric(14,2) not null default 0,
  sold_at date not null default current_date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  product_id uuid not null references products(id),
  qty numeric(14,2) not null,
  unit_price numeric(14,2) not null
);

create table purchases (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references garages(id),
  supplier_id uuid references suppliers(id),
  total numeric(14,2) not null default 0,
  bought_at date not null default current_date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  product_id uuid not null references products(id),
  qty numeric(14,2) not null,
  unit_price numeric(14,2) not null
);

-- ============================================================
-- 3) Utilisateurs & rôles
-- ============================================================

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  is_network_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- Qui a accès à quel garage, et avec quel rôle
create table garage_members (
  profile_id uuid not null references profiles(id) on delete cascade,
  garage_id uuid not null references garages(id) on delete cascade,
  role text not null default 'staff' check (role in ('staff','manager')),
  primary key (profile_id, garage_id)
);

-- Crée automatiquement un profil quand un compte est ajouté dans Supabase Auth
create function handle_new_user() returns trigger as $$
begin
  insert into profiles (id, full_name) values (new.id, new.raw_user_meta_data->>'full_name');
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure handle_new_user();

-- ============================================================
-- 4) Fonctions utilitaires pour la sécurité
-- ============================================================

create function is_network_admin() returns boolean as $$
  select coalesce((select is_network_admin from profiles where id = auth.uid()), false);
$$ language sql stable;

create function member_garage_ids() returns setof uuid as $$
  select garage_id from garage_members where profile_id = auth.uid();
$$ language sql stable;

-- ============================================================
-- 5) Fonctions métier — transactions atomiques
--    (une vente = mouvement de stock, exécutés ensemble ou pas du tout ;
--    empêche deux ventes simultanées de vendre le même dernier article)
-- ============================================================

create function fn_record_sale(p_garage_id uuid, p_client_id uuid, p_items jsonb)
returns uuid as $$
declare
  v_sale_id uuid;
  v_total numeric := 0;
  item jsonb;
  v_qty numeric;
  v_price numeric;
  v_available numeric;
  v_product_name text;
begin
  if not (is_network_admin() or p_garage_id in (select member_garage_ids())) then
    raise exception 'Accès refusé à ce garage';
  end if;

  -- verrouille les lignes de stock concernées pour éviter une vente concurrente
  for item in select * from jsonb_array_elements(p_items) loop
    v_qty := (item->>'qty')::numeric;
    select quantity into v_available from stock
      where garage_id = p_garage_id and product_id = (item->>'productId')::uuid
      for update;
    if coalesce(v_available, 0) < v_qty then
      select name into v_product_name from products where id = (item->>'productId')::uuid;
      raise exception 'Stock insuffisant pour "%": disponible %, demandé %', v_product_name, coalesce(v_available,0), v_qty;
    end if;
  end loop;

  insert into sales (garage_id, client_id, total, created_by)
  values (p_garage_id, p_client_id, 0, auth.uid())
  returning id into v_sale_id;

  for item in select * from jsonb_array_elements(p_items) loop
    v_qty := (item->>'qty')::numeric;
    v_price := (item->>'unitPrice')::numeric;
    v_total := v_total + v_qty * v_price;

    insert into sale_items (sale_id, product_id, qty, unit_price)
    values (v_sale_id, (item->>'productId')::uuid, v_qty, v_price);

    update stock set quantity = quantity - v_qty, updated_at = now()
      where garage_id = p_garage_id and product_id = (item->>'productId')::uuid;
  end loop;

  update sales set total = v_total where id = v_sale_id;
  return v_sale_id;
end;
$$ language plpgsql security definer;

create function fn_record_purchase(p_garage_id uuid, p_supplier_id uuid, p_items jsonb)
returns uuid as $$
declare
  v_purchase_id uuid;
  v_total numeric := 0;
  item jsonb;
  v_qty numeric;
  v_price numeric;
begin
  if not (is_network_admin() or p_garage_id in (select member_garage_ids())) then
    raise exception 'Accès refusé à ce garage';
  end if;

  insert into purchases (garage_id, supplier_id, total, created_by)
  values (p_garage_id, p_supplier_id, 0, auth.uid())
  returning id into v_purchase_id;

  for item in select * from jsonb_array_elements(p_items) loop
    v_qty := (item->>'qty')::numeric;
    v_price := (item->>'unitPrice')::numeric;
    v_total := v_total + v_qty * v_price;

    insert into purchase_items (purchase_id, product_id, qty, unit_price)
    values (v_purchase_id, (item->>'productId')::uuid, v_qty, v_price);

    insert into stock (garage_id, product_id, quantity)
    values (p_garage_id, (item->>'productId')::uuid, v_qty)
    on conflict (garage_id, product_id)
    do update set quantity = stock.quantity + v_qty, updated_at = now();
  end loop;

  update purchases set total = v_total where id = v_purchase_id;
  return v_purchase_id;
end;
$$ language plpgsql security definer;

-- ============================================================
-- 6) Sécurité par ligne (Row Level Security)
--    Un employé ne voit et ne modifie que les garages où il est membre.
--    Un admin réseau (is_network_admin = true) voit tout.
-- ============================================================

alter table garages enable row level security;
alter table clients enable row level security;
alter table suppliers enable row level security;
alter table products enable row level security;
alter table stock enable row level security;
alter table sales enable row level security;
alter table sale_items enable row level security;
alter table purchases enable row level security;
alter table purchase_items enable row level security;
alter table profiles enable row level security;
alter table garage_members enable row level security;

create policy garages_select on garages for select
  using (is_network_admin() or id in (select member_garage_ids()));
create policy garages_update on garages for update
  using (is_network_admin());

create policy clients_all on clients for all
  using (is_network_admin() or garage_id in (select member_garage_ids()))
  with check (is_network_admin() or garage_id in (select member_garage_ids()));

-- Fournisseurs : répertoire partagé, tout employé connecté peut le gérer
create policy suppliers_all on suppliers for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- Catalogue produits : lisible par tous, modifiable par l'admin réseau
-- uniquement (évite que chaque garage ait ses propres prix incohérents)
create policy products_select on products for select using (true);
create policy products_insert on products for insert with check (is_network_admin());
create policy products_update on products for update using (is_network_admin());
create policy products_delete on products for delete using (is_network_admin());

create policy stock_select on stock for select
  using (is_network_admin() or garage_id in (select member_garage_ids()));
create policy stock_insert on stock for insert
  with check (is_network_admin() or garage_id in (select member_garage_ids()));
create policy stock_update on stock for update
  using (is_network_admin() or garage_id in (select member_garage_ids()));

create policy sales_select on sales for select
  using (is_network_admin() or garage_id in (select member_garage_ids()));
create policy sale_items_select on sale_items for select
  using (is_network_admin() or sale_id in (select id from sales where garage_id in (select member_garage_ids())));

create policy purchases_select on purchases for select
  using (is_network_admin() or garage_id in (select member_garage_ids()));
create policy purchase_items_select on purchase_items for select
  using (is_network_admin() or purchase_id in (select id from purchases where garage_id in (select member_garage_ids())));

create policy profiles_self on profiles for select using (id = auth.uid() or is_network_admin());
create policy garage_members_self on garage_members for select using (profile_id = auth.uid() or is_network_admin());

-- ============================================================
-- 7) Données de départ
-- ============================================================

insert into garages (name, city) values
  ('Garage Plateau', 'Abidjan'),
  ('Garage Yopougon', 'Abidjan'),
  ('Garage Bouaké', 'Bouaké'),
  ('Garage Yamoussoukro', 'Yamoussoukro'),
  ('Garage San Pedro', 'San Pedro');

insert into products (name, type, brand, purchase_price, sale_price, min_stock) values
  ('Scooter Sanya 125', 'Engin', 'Sanya', 550000, 690000, 2),
  ('Moto TVS Star', 'Engin', 'TVS', 780000, 950000, 2),
  ('Batterie 12V', 'Pièce', 'Générique', 12000, 18000, 5),
  ('Pneu 90/90-17', 'Pièce', 'Générique', 15000, 23000, 6),
  ('Kit chaîne', 'Pièce', 'Générique', 9000, 14000, 4);

-- ============================================================
-- 8) Après avoir exécuté ce script :
--    a) Authentication > Users > Add user, créer un compte pour toi
--    b) Table Editor > profiles : mets is_network_admin = true sur ta ligne
--    c) Table Editor > garage_members : ajoute une ligne par employé
--       (profile_id de l'employé + garage_id du garage + role)
--    Il n'y a pas encore d'écran dans l'appli pour faire ça au clic —
--    c'est le prochain chantier si vous voulez une gestion des comptes
--    en libre-service.
-- ============================================================
