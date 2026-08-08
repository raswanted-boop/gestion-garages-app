-- ============================================================
-- MIGRATION 003 — Historique / audit
-- À exécuter APRÈS schema.sql et 002_repairs_and_invoices.sql
-- ============================================================

create table audit_log (
  id bigint generated always as identity primary key,
  garage_id uuid references garages(id) on delete set null,
  table_name text not null,
  record_id uuid,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid references profiles(id),
  changed_at timestamptz not null default now()
);

alter table audit_log enable row level security;

-- Un employé voit l'historique de son/ses garage(s) ; l'admin voit tout.
-- Personne ne peut insérer/modifier/supprimer directement une ligne
-- d'audit à la main : seul le trigger (security definer) le peut.
create policy audit_log_select on audit_log for select
  using (is_network_admin() or garage_id in (select member_garage_ids()));

create function fn_audit_trigger() returns trigger as $$
declare
  v_garage_id uuid;
  v_record_id uuid;
begin
  if TG_TABLE_NAME = 'stock' then
    v_garage_id := coalesce(new.garage_id, old.garage_id);
    v_record_id := coalesce(new.product_id, old.product_id);
  elsif TG_TABLE_NAME = 'garages' then
    v_garage_id := coalesce(new.id, old.id);
    v_record_id := coalesce(new.id, old.id);
  elsif TG_TABLE_NAME in ('sales','purchases','repair_orders','clients') then
    v_garage_id := coalesce(new.garage_id, old.garage_id);
    v_record_id := coalesce(new.id, old.id);
  else
    v_garage_id := null;
    v_record_id := coalesce(new.id, old.id);
  end if;

  insert into audit_log (garage_id, table_name, record_id, action, old_data, new_data, changed_by)
  values (
    v_garage_id, TG_TABLE_NAME, v_record_id, TG_OP,
    case when TG_OP in ('UPDATE','DELETE') then to_jsonb(old) else null end,
    case when TG_OP in ('INSERT','UPDATE') then to_jsonb(new) else null end,
    auth.uid()
  );
  return coalesce(new, old);
end;
$$ language plpgsql security definer;

-- Tables sensibles à tracer : ventes, achats, réparations, stock,
-- clients, catalogue produit, garages. On ne trace pas sale_items /
-- purchase_items / repair_parts en détail (trop bavard) — leurs effets
-- se voient déjà dans les mouvements de stock et le total du document.

create trigger trg_audit_sales after insert or update or delete on sales
  for each row execute procedure fn_audit_trigger();
create trigger trg_audit_purchases after insert or update or delete on purchases
  for each row execute procedure fn_audit_trigger();
create trigger trg_audit_repair_orders after insert or update or delete on repair_orders
  for each row execute procedure fn_audit_trigger();
create trigger trg_audit_stock after insert or update on stock
  for each row execute procedure fn_audit_trigger();
create trigger trg_audit_clients after insert or update or delete on clients
  for each row execute procedure fn_audit_trigger();
create trigger trg_audit_products after insert or update or delete on products
  for each row execute procedure fn_audit_trigger();
create trigger trg_audit_garages after update on garages
  for each row execute procedure fn_audit_trigger();
