import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react';
import {
  LayoutDashboard, Warehouse, Users, Truck, PackageSearch, Boxes,
  ShoppingCart, ReceiptText, BarChart3, Plus, Trash2, AlertTriangle,
  LogOut, Loader2, Wrench, FileDown, History, CloudOff, Wifi,
} from 'lucide-react';
import { supabase } from './supabaseClient';
import Login from './Login';
import { downloadInvoice } from './invoice';
import {
  saveSnapshot, loadSnapshot, getQueue, enqueueSale, updateQueueItem,
  removeQueueItem, effectiveStock, looksLikeNetworkError,
} from './offline';

const INK = '#1B1E20';
const STEEL = '#2F6690';
const STEEL_DARK = '#2E3336';
const PAPER = '#EEF0EC';
const ACCENT = '#E8590C';
const SUCCESS = '#2F7A4D';
const DANGER = '#C1272D';

const fmt = (n) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(n || 0)) + ' F';
const todayISO = () => new Date().toISOString().slice(0, 10);

async function fetchAll() {
  const [gq, cq, sq, pq, stq, saq, puq, roq] = await Promise.all([
    supabase.from('garages').select('*').order('name'),
    supabase.from('clients').select('*').order('name'),
    supabase.from('suppliers').select('*').order('name'),
    supabase.from('products').select('*').order('name'),
    supabase.from('stock').select('*'),
    supabase.from('sales').select('*, sale_items(product_id, qty, unit_price)').order('sold_at', { ascending: false }),
    supabase.from('purchases').select('*, purchase_items(product_id, qty, unit_price)').order('bought_at', { ascending: false }),
    supabase.from('repair_orders').select('*, repair_parts(id, product_id, qty, unit_price)').order('received_at', { ascending: false }),
  ]);

  const firstError = [gq, cq, sq, pq, stq, saq, puq, roq].find((r) => r.error);
  if (firstError) throw firstError.error;

  return {
    garages: gq.data.map((g) => ({ id: g.id, name: g.name, city: g.city })),
    clients: cq.data.map((c) => ({ id: c.id, name: c.name, phone: c.phone, garageId: c.garage_id })),
    suppliers: sq.data.map((s) => ({ id: s.id, name: s.name, phone: s.phone })),
    products: pq.data.map((p) => ({
      id: p.id, name: p.name, type: p.type, brand: p.brand,
      purchasePrice: Number(p.purchase_price), salePrice: Number(p.sale_price), minStock: Number(p.min_stock),
    })),
    stock: stq.data.map((s) => ({ garageId: s.garage_id, productId: s.product_id, quantity: Number(s.quantity) })),
    sales: saq.data.map((s) => ({
      id: s.id, garageId: s.garage_id, partnerId: s.client_id, total: Number(s.total), date: s.sold_at,
      invoiceNumber: s.invoice_number,
      items: (s.sale_items || []).map((i) => ({ productId: i.product_id, qty: Number(i.qty), unitPrice: Number(i.unit_price) })),
    })),
    purchases: puq.data.map((p) => ({
      id: p.id, garageId: p.garage_id, partnerId: p.supplier_id, total: Number(p.total), date: p.bought_at,
      items: (p.purchase_items || []).map((i) => ({ productId: i.product_id, qty: Number(i.qty), unitPrice: Number(i.unit_price) })),
    })),
    repairs: roq.data.map((r) => ({
      id: r.id, garageId: r.garage_id, partnerId: r.client_id, technicianName: r.technician_name,
      vehicleLabel: r.vehicle_label, problem: r.problem_description, status: r.status,
      laborCost: Number(r.labor_cost), total: Number(r.total), invoiceNumber: r.invoice_number,
      date: r.received_at, completedAt: r.completed_at,
      items: (r.repair_parts || []).map((i) => ({ id: i.id, productId: i.product_id, qty: Number(i.qty), unitPrice: Number(i.unit_price) })),
    })),
  };
}

const TABS = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'garages', label: 'Garages', icon: Warehouse },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'fournisseurs', label: 'Fournisseurs', icon: Truck },
  { id: 'produits', label: 'Produits', icon: PackageSearch },
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'ventes', label: 'Ventes', icon: ShoppingCart },
  { id: 'achats', label: 'Achats', icon: ReceiptText },
  { id: 'reparations', label: 'Réparations', icon: Wrench },
  { id: 'historique', label: 'Historique', icon: History },
  { id: 'rapports', label: 'Rapports', icon: BarChart3 },
];

const REPAIR_STATUSES = ['reçu', 'en_cours', 'terminé', 'livré', 'annulé'];
const STATUS_LABELS = { reçu: 'Reçu', en_cours: 'En cours', terminé: 'Terminé', livré: 'Livré', annulé: 'Annulé' };
const STATUS_COLORS = { reçu: '#5B6266', en_cours: STEEL, terminé: SUCCESS, livré: SUCCESS, annulé: DANGER };

function FullScreenLoader({ error }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3" style={{ background: PAPER }}>
      <Loader2 className="animate-spin" size={28} style={{ color: STEEL }} />
      {error && <div className="text-sm max-w-sm text-center px-4" style={{ color: DANGER }}>{error}</div>}
    </div>
  );
}

function KpiCard({ label, value, accent }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="text-xs uppercase tracking-wide text-gray-400 font-mono mb-1">{label}</div>
      <div className="font-display text-2xl" style={{ color: accent || INK }}>{value}</div>
    </div>
  );
}

function PlateLabel({ code, title, subtitle }) {
  return (
    <div className="flex items-center gap-3">
      <span className="font-mono text-xs px-1.5 py-1 border-2 rounded" style={{ borderColor: INK, color: INK }}>{code}</span>
      <div>
        <div className="font-display text-lg tracking-wide" style={{ color: INK }}>{title}</div>
        {subtitle && <div className="text-xs text-gray-400">{subtitle}</div>}
      </div>
    </div>
  );
}

function SimpleCrudTable({ items, fields, onAdd, onDelete, emptyLabel, readOnly }) {
  const emptyDraft = Object.fromEntries(fields.map((f) => [f.key, '']));
  const [draft, setDraft] = useState(emptyDraft);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (fields.some((f) => f.required && !draft[f.key])) return;
    const record = {};
    fields.forEach((f) => { record[f.key] = f.type === 'number' ? Number(draft[f.key] || 0) : draft[f.key]; });
    setBusy(true);
    await onAdd(record);
    setBusy(false);
    setDraft(emptyDraft);
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      {readOnly && (
        <div className="px-4 py-2 text-xs text-gray-400 border-b border-gray-100">
          Lecture seule — réservé à l'administrateur réseau.
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
            {fields.map((f) => <th key={f.key} className="px-4 py-2 font-medium">{f.label}</th>)}
            {!readOnly && <th className="px-4 py-2"></th>}
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && (
            <tr><td colSpan={fields.length + 1} className="px-4 py-6 text-center text-gray-400 text-sm">{emptyLabel}</td></tr>
          )}
          {items.map((item) => (
            <tr key={item.id} className="border-b border-gray-50">
              {fields.map((f) => (
                <td key={f.key} className="px-4 py-2">{f.type === 'number' && f.money ? fmt(item[f.key]) : item[f.key]}</td>
              ))}
              {!readOnly && (
                <td className="px-4 py-2 text-right">
                  <button onClick={() => onDelete(item.id)} className="text-gray-300 hover:text-red-500">
                    <Trash2 size={16} />
                  </button>
                </td>
              )}
            </tr>
          ))}
          {!readOnly && (
            <tr className="bg-gray-50">
              {fields.map((f) => (
                <td key={f.key} className="px-4 py-2">
                  {f.type === 'select' ? (
                    <select value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                      className="border border-gray-300 rounded px-2 py-1 text-sm w-full">
                      <option value="">—</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input type={f.type === 'number' ? 'number' : 'text'} placeholder={f.label} value={draft[f.key]}
                      onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                      className="border border-gray-300 rounded px-2 py-1 text-sm w-full" />
                  )}
                </td>
              ))}
              <td className="px-4 py-2 text-right">
                <button onClick={submit} disabled={busy} className="px-2 py-1 rounded text-white" style={{ background: STEEL, opacity: busy ? 0.6 : 1 }}>
                  <Plus size={16} />
                </button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Dashboard({ data, garageFilter }) {
  const garages = garageFilter === 'all' ? data.garages : data.garages.filter((g) => g.id === garageFilter);
  const garageIds = garages.map((g) => g.id);
  const monthKey = todayISO().slice(0, 7);

  const salesMonth = data.sales.filter((s) => garageIds.includes(s.garageId) && s.date.startsWith(monthKey));
  const repairsMonth = data.repairs.filter((r) => garageIds.includes(r.garageId) && r.date.startsWith(monthKey));
  const purchasesMonth = data.purchases.filter((p) => garageIds.includes(p.garageId) && p.date.startsWith(monthKey));
  const caMonth = salesMonth.reduce((s, x) => s + x.total, 0) + repairsMonth.reduce((s, x) => s + x.total, 0);
  const achatsMonth = purchasesMonth.reduce((s, x) => s + x.total, 0);
  const openRepairs = data.repairs.filter((r) => garageIds.includes(r.garageId) && ['reçu', 'en_cours'].includes(r.status));

  const lowStock = data.stock
    .filter((st) => garageIds.includes(st.garageId))
    .map((st) => ({ ...st, product: data.products.find((p) => p.id === st.productId), garage: data.garages.find((g) => g.id === st.garageId) }))
    .filter((st) => st.product && st.quantity < st.product.minStock)
    .sort((a, b) => a.quantity - b.quantity);

  const recentSales = data.sales
    .filter((s) => garageIds.includes(s.garageId))
    .slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-5 gap-4">
        <KpiCard label="CA du mois" value={fmt(caMonth)} />
        <KpiCard label="Achats du mois" value={fmt(achatsMonth)} />
        <KpiCard label="Résultat simplifié" value={fmt(caMonth - achatsMonth)} accent={caMonth - achatsMonth >= 0 ? SUCCESS : DANGER} />
        <KpiCard label="Alertes stock" value={lowStock.length} accent={lowStock.length > 0 ? ACCENT : undefined} />
        <KpiCard label="Réparations ouvertes" value={openRepairs.length} accent={openRepairs.length > 0 ? STEEL : undefined} />
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div className="bg-white rounded-lg border border-gray-200">
          <div className="px-4 py-3 border-b border-gray-100 font-display text-base flex items-center gap-2" style={{ color: INK }}>
            <AlertTriangle size={16} style={{ color: ACCENT }} /> Stock sous le seuil
          </div>
          <div className="divide-y divide-gray-50">
            {lowStock.length === 0 && <div className="px-4 py-6 text-center text-sm text-gray-400">Aucune alerte pour le moment.</div>}
            {lowStock.map((st) => (
              <div key={st.garageId + st.productId} className="flex items-center justify-between px-4 py-2.5 border-l-4" style={{ borderColor: ACCENT }}>
                <div>
                  <div className="text-sm">{st.product.name}</div>
                  <div className="text-xs text-gray-400">{st.garage.name}</div>
                </div>
                <div className="font-mono text-sm" style={{ color: ACCENT }}>{st.quantity} / {st.product.minStock}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-gray-200">
          <div className="px-4 py-3 border-b border-gray-100 font-display text-base" style={{ color: INK }}>
            Ventes récentes
          </div>
          <div className="divide-y divide-gray-50">
            {recentSales.length === 0 && <div className="px-4 py-6 text-center text-sm text-gray-400">Aucune vente enregistrée.</div>}
            {recentSales.map((s) => {
              const garage = data.garages.find((g) => g.id === s.garageId);
              return (
                <div key={s.id} className="flex items-center justify-between px-4 py-2.5">
                  <div>
                    <div className="text-sm">{garage?.name}</div>
                    <div className="text-xs text-gray-400 font-mono">{s.date}</div>
                  </div>
                  <div className="font-mono text-sm font-semibold">{fmt(s.total)}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function GaragesTab({ data, isAdmin, onUpdate }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      {!isAdmin && <div className="px-4 py-2 text-xs text-gray-400 border-b border-gray-100">Lecture seule — réservé à l'administrateur réseau.</div>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
            <th className="px-4 py-2 font-medium">Nom</th>
            <th className="px-4 py-2 font-medium">Ville</th>
          </tr>
        </thead>
        <tbody>
          {data.garages.map((g) => (
            <tr key={g.id} className="border-b border-gray-50">
              <td className="px-4 py-2">
                {isAdmin ? (
                  <input defaultValue={g.name} onBlur={(e) => e.target.value !== g.name && onUpdate(g.id, 'name', e.target.value)}
                    className="border border-transparent hover:border-gray-300 focus:border-gray-300 rounded px-2 py-1 w-full" />
                ) : g.name}
              </td>
              <td className="px-4 py-2">
                {isAdmin ? (
                  <input defaultValue={g.city} onBlur={(e) => e.target.value !== g.city && onUpdate(g.id, 'city', e.target.value)}
                    className="border border-transparent hover:border-gray-300 focus:border-gray-300 rounded px-2 py-1 w-full" />
                ) : g.city}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StockTab({ data, garageFilter, onAdjust }) {
  const garages = garageFilter === 'all' ? data.garages : data.garages.filter((g) => g.id === garageFilter);
  const [editing, setEditing] = useState(null);
  const [editVal, setEditVal] = useState('');

  return (
    <div className="space-y-6">
      {garages.map((g) => (
        <div key={g.id} className="bg-white rounded-lg border border-gray-200">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <PlateLabel code={g.name.slice(0, 3).toUpperCase()} title={g.name} />
            <span className="text-xs font-mono text-gray-400">{g.city}</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
                <th className="px-4 py-2 font-medium">Article</th>
                <th className="px-4 py-2 font-medium">Type</th>
                <th className="px-4 py-2 font-medium text-right">Seuil min.</th>
                <th className="px-4 py-2 font-medium text-right">Quantité</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {data.products.map((p) => {
                const st = data.stock.find((s) => s.garageId === g.id && s.productId === p.id);
                const qty = st ? st.quantity : 0;
                const low = qty < p.minStock;
                const key = `${g.id}-${p.id}`;
                return (
                  <tr key={p.id} className={`border-b border-gray-50 ${low ? 'bg-orange-50' : ''}`}>
                    <td className="px-4 py-2">{p.name}</td>
                    <td className="px-4 py-2 text-gray-500">{p.type}</td>
                    <td className="px-4 py-2 text-right font-mono text-gray-500">{p.minStock}</td>
                    <td className="px-4 py-2 text-right font-mono">
                      {editing === key ? (
                        <input autoFocus type="number" value={editVal} onChange={(e) => setEditVal(e.target.value)}
                          className="w-20 border border-gray-300 rounded px-1 py-0.5 text-right" />
                      ) : (
                        <span className={low ? 'font-semibold' : ''} style={{ color: low ? ACCENT : undefined }}>{qty}</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {editing === key ? (
                        <div className="flex gap-1 justify-end">
                          <button onClick={() => { onAdjust(g.id, p.id, Number(editVal) || 0); setEditing(null); }}
                            className="text-xs px-2 py-1 rounded text-white" style={{ background: STEEL }}>OK</button>
                          <button onClick={() => setEditing(null)} className="text-xs px-2 py-1 rounded border border-gray-300">Annuler</button>
                        </div>
                      ) : (
                        <button onClick={() => { setEditing(key); setEditVal(String(qty)); }} className="text-xs text-gray-500 hover:text-gray-800 underline">
                          corriger
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function TransactionForm({ type, data, garages, defaultGarageId, onSubmit }) {
  const isSale = type === 'vente';
  const partners = isSale ? data.clients.filter((c) => !defaultGarageId || defaultGarageId === 'all' || c.garageId === defaultGarageId) : data.suppliers;
  const priceField = isSale ? 'salePrice' : 'purchasePrice';
  const [garageId, setGarageId] = useState(defaultGarageId !== 'all' ? defaultGarageId : (garages[0]?.id || ''));
  const [partnerId, setPartnerId] = useState('');
  const [items, setItems] = useState([]);
  const [draftProduct, setDraftProduct] = useState('');
  const [draftQty, setDraftQty] = useState(1);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addItem = () => {
    if (!draftProduct || Number(draftQty) <= 0) return;
    const product = data.products.find((p) => p.id === draftProduct);
    if (!product) return;
    setItems((prev) => {
      const existing = prev.find((i) => i.productId === draftProduct);
      if (existing) {
        return prev.map((i) => (i.productId === draftProduct ? { ...i, qty: i.qty + Number(draftQty) } : i));
      }
      return [...prev, { productId: draftProduct, qty: Number(draftQty), unitPrice: product[priceField] }];
    });
    setDraftProduct('');
    setDraftQty(1);
  };

  const removeItem = (productId) => setItems((prev) => prev.filter((i) => i.productId !== productId));
  const total = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);

  const handleSubmit = async () => {
    setError('');
    if (!garageId) { setError('Choisissez un garage.'); return; }
    if (items.length === 0) { setError('Ajoutez au moins un article.'); return; }
    if (isSale) {
      for (const it of items) {
        const st = data.stock.find((s) => s.garageId === garageId && s.productId === it.productId);
        const avail = st ? st.quantity : 0;
        if (it.qty > avail) {
          const p = data.products.find((pp) => pp.id === it.productId);
          setError(`Stock insuffisant pour "${p?.name}" (disponible : ${avail}).`);
          return;
        }
      }
    }
    setSubmitting(true);
    try {
      await onSubmit({ garageId, partnerId: partnerId || null, items, total, date: todayISO() });
      setItems([]);
      setPartnerId('');
    } catch (err) {
      setError(err.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="font-display text-base mb-3" style={{ color: INK }}>
        Nouvelle {isSale ? 'vente' : "entrée d'achat"}
      </div>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className="text-xs text-gray-400 font-mono uppercase block mb-1">Garage</label>
          <select value={garageId} onChange={(e) => setGarageId(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
            {garages.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-400 font-mono uppercase block mb-1">{isSale ? 'Client' : 'Fournisseur'}</label>
          <select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
            <option value="">{isSale ? 'Client de passage' : 'Non renseigné'}</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      <div className="flex gap-2 mb-3">
        <select value={draftProduct} onChange={(e) => setDraftProduct(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm flex-1">
          <option value="">Choisir un article…</option>
          {data.products.map((p) => <option key={p.id} value={p.id}>{p.name} — {fmt(p[priceField])}</option>)}
        </select>
        <input type="number" min="1" value={draftQty} onChange={(e) => setDraftQty(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-20" />
        <button onClick={addItem} className="px-3 py-1.5 rounded text-white text-sm flex items-center gap-1" style={{ background: STEEL }}>
          <Plus size={14} /> Ajouter
        </button>
      </div>

      {items.length > 0 && (
        <ul className="mb-3 divide-y divide-gray-100 border border-gray-100 rounded">
          {items.map((it) => {
            const p = data.products.find((pp) => pp.id === it.productId);
            return (
              <li key={it.productId} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{p?.name} × {it.qty}</span>
                <div className="flex items-center gap-3">
                  <span className="font-mono">{fmt(it.qty * it.unitPrice)}</span>
                  <button onClick={() => removeItem(it.productId)} className="text-gray-300 hover:text-red-500">
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <div className="flex items-center gap-2 text-sm px-3 py-2 rounded mb-3" style={{ background: '#FDECEA', color: DANGER }}>
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="font-display text-xl" style={{ color: INK }}>Total : {fmt(total)}</div>
        <button onClick={handleSubmit} disabled={submitting} className="px-4 py-2 rounded text-white text-sm font-medium" style={{ background: ACCENT, opacity: submitting ? 0.6 : 1 }}>
          {submitting ? 'Enregistrement…' : `Valider ${isSale ? 'la vente' : "l'achat"}`}
        </button>
      </div>
    </div>
  );
}

function TransactionList({ type, data, transactions, partners }) {
  const [expanded, setExpanded] = useState(null);
  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));

  const printInvoice = (t, garage, partner) => {
    downloadInvoice({
      kind: 'vente',
      invoiceNumber: t.invoiceNumber,
      date: t.date,
      garage,
      partnerName: partner?.name,
      lines: t.items.map((it) => {
        const product = data.products.find((p) => p.id === it.productId);
        return { label: product?.name || 'Article', qty: it.qty, unitPrice: it.unitPrice };
      }),
      total: t.total,
    });
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 font-display text-base" style={{ color: INK }}>
        Historique des {type === 'vente' ? 'ventes' : 'achats'}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
            <th className="px-4 py-2 font-medium">Date</th>
            <th className="px-4 py-2 font-medium">Garage</th>
            <th className="px-4 py-2 font-medium">{type === 'vente' ? 'Client' : 'Fournisseur'}</th>
            <th className="px-4 py-2 font-medium text-right">Articles</th>
            <th className="px-4 py-2 font-medium text-right">Total</th>
            {type === 'vente' && <th className="px-4 py-2"></th>}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-400">Aucune opération enregistrée.</td></tr>
          )}
          {sorted.map((t) => {
            const garage = data.garages.find((g) => g.id === t.garageId);
            const partner = partners.find((p) => p.id === t.partnerId);
            const open = expanded === t.id;
            return (
              <Fragment key={t.id}>
                <tr className="border-b border-gray-50 cursor-pointer hover:bg-gray-50" onClick={() => setExpanded(open ? null : t.id)}>
                  <td className="px-4 py-2 font-mono text-gray-500">{t.date}</td>
                  <td className="px-4 py-2">{garage?.name}</td>
                  <td className="px-4 py-2">{partner?.name || '—'}</td>
                  <td className="px-4 py-2 text-right font-mono text-gray-500">{t.items.length}</td>
                  <td className="px-4 py-2 text-right font-mono font-semibold">{fmt(t.total)}</td>
                  {type === 'vente' && (
                    <td className="px-4 py-2 text-right">
                      <button onClick={(e) => { e.stopPropagation(); printInvoice(t, garage, partner); }}
                        className="text-gray-400 hover:text-gray-800" title="Télécharger la facture">
                        <FileDown size={16} />
                      </button>
                    </td>
                  )}
                </tr>
                {open && (
                  <tr className="bg-gray-50">
                    <td colSpan={6} className="px-4 py-3">
                      <div className="text-xs text-gray-400 font-mono mb-2">N° {t.invoiceNumber || '—'}</div>
                      <ul className="space-y-1">
                        {t.items.map((it) => {
                          const product = data.products.find((p) => p.id === it.productId);
                          return (
                            <li key={it.productId} className="flex justify-between text-xs text-gray-600 font-mono">
                              <span>{product?.name || 'Article supprimé'} × {it.qty}</span>
                              <span>{fmt(it.qty * it.unitPrice)}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OfflineQueuePanel({ queue, garages, onRetry, onDiscard }) {
  if (queue.length === 0) return null;
  return (
    <div className="bg-white rounded-lg border p-4" style={{ borderColor: ACCENT }}>
      <div className="font-display text-base mb-2 flex items-center gap-2" style={{ color: INK }}>
        <CloudOff size={16} style={{ color: ACCENT }} /> File d'attente hors ligne ({queue.length})
      </div>
      <p className="text-xs text-gray-400 mb-3">
        Ces ventes ne sont pas encore dans les rapports ni sur le serveur. Elles n'ont pas de numéro de facture
        tant qu'elles ne sont pas synchronisées.
      </p>
      <ul className="divide-y divide-gray-100">
        {queue.map((item) => {
          const garage = garages.find((g) => g.id === item.payload.garageId);
          return (
            <li key={item.localId} className="py-2 flex items-center justify-between text-sm gap-3">
              <div>
                <div>{garage?.name} — {fmt(item.payload.total)}</div>
                {item.status === 'conflict' ? (
                  <div className="text-xs" style={{ color: DANGER }}>{item.error}</div>
                ) : (
                  <div className="text-xs text-gray-400">En attente de synchronisation</div>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                {item.status === 'conflict' && (
                  <button onClick={() => onRetry(item.localId)} className="text-xs px-2 py-1 rounded text-white" style={{ background: STEEL }}>
                    Réessayer
                  </button>
                )}
                <button onClick={() => onDiscard(item.localId)} className="text-xs px-2 py-1 rounded border border-gray-300">
                  Abandonner
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function VentesTab({ data, garageFilter, onSubmit, queue, onRetryQueue, onDiscardQueue }) {
  return (
    <div className="space-y-6">
      <OfflineQueuePanel queue={queue} garages={data.garages} onRetry={onRetryQueue} onDiscard={onDiscardQueue} />
      <TransactionForm type="vente" data={data} garages={data.garages} defaultGarageId={garageFilter} onSubmit={onSubmit} />
      <TransactionList type="vente" data={data} transactions={data.sales} partners={data.clients} />
    </div>
  );
}

function AchatsTab({ data, garageFilter, onSubmit }) {
  return (
    <div className="space-y-6">
      <TransactionForm type="achat" data={data} garages={data.garages} defaultGarageId={garageFilter} onSubmit={onSubmit} />
      <TransactionList type="achat" data={data} transactions={data.purchases} partners={data.suppliers} />
    </div>
  );
}

function NewRepairForm({ data, garageFilter, onCreate }) {
  const [garageId, setGarageId] = useState(garageFilter !== 'all' ? garageFilter : (data.garages[0]?.id || ''));
  const [clientId, setClientId] = useState('');
  const [technicianName, setTechnicianName] = useState('');
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const clientsForGarage = data.clients.filter((c) => c.garageId === garageId);

  const submit = async () => {
    if (!garageId || !vehicleLabel.trim()) return;
    setBusy(true);
    await onCreate({ garageId, clientId: clientId || null, technicianName, vehicleLabel, problem });
    setBusy(false);
    setVehicleLabel('');
    setProblem('');
    setClientId('');
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="font-display text-base mb-3" style={{ color: INK }}>Nouvelle réparation</div>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className="text-xs text-gray-400 font-mono uppercase block mb-1">Garage</label>
          <select value={garageId} onChange={(e) => setGarageId(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
            {data.garages.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-400 font-mono uppercase block mb-1">Client</label>
          <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
            <option value="">Client de passage</option>
            {clientsForGarage.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-400 font-mono uppercase block mb-1">Engin (marque, modèle, plaque…)</label>
          <input value={vehicleLabel} onChange={(e) => setVehicleLabel(e.target.value)} placeholder="Ex : TVS Star — 1234 CI 01"
            className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
        </div>
        <div>
          <label className="text-xs text-gray-400 font-mono uppercase block mb-1">Technicien (optionnel)</label>
          <input value={technicianName} onChange={(e) => setTechnicianName(e.target.value)}
            className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
        </div>
      </div>
      <label className="text-xs text-gray-400 font-mono uppercase block mb-1">Description de la panne</label>
      <textarea value={problem} onChange={(e) => setProblem(e.target.value)} rows={2}
        className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full mb-3" />
      <button onClick={submit} disabled={busy || !vehicleLabel.trim()} className="px-4 py-2 rounded text-white text-sm font-medium"
        style={{ background: ACCENT, opacity: busy || !vehicleLabel.trim() ? 0.6 : 1 }}>
        Créer la fiche de réparation
      </button>
    </div>
  );
}

function RepairDetail({ repair, data, garage, partner, onAddPart, onRemovePart, onUpdateLabor, onUpdateStatus }) {
  const [draftProduct, setDraftProduct] = useState('');
  const [draftQty, setDraftQty] = useState(1);
  const [laborInput, setLaborInput] = useState(String(repair.laborCost));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const addPart = async () => {
    if (!draftProduct || Number(draftQty) <= 0) return;
    const product = data.products.find((p) => p.id === draftProduct);
    setError('');
    setBusy(true);
    try {
      await onAddPart(repair.id, draftProduct, Number(draftQty), product.salePrice);
      setDraftProduct('');
      setDraftQty(1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveLabor = async () => {
    setBusy(true);
    await onUpdateLabor(repair.id, Number(laborInput) || 0);
    setBusy(false);
  };

  const printInvoice = () => {
    const lines = repair.items.map((it) => {
      const product = data.products.find((p) => p.id === it.productId);
      return { label: product?.name || 'Pièce', qty: it.qty, unitPrice: it.unitPrice };
    });
    if (repair.laborCost > 0) lines.push({ label: 'Main d\'œuvre', qty: 1, unitPrice: repair.laborCost });
    downloadInvoice({
      kind: 'reparation', invoiceNumber: repair.invoiceNumber, date: repair.date, garage,
      partnerName: partner?.name, lines, total: repair.total,
      extraNote: repair.vehicleLabel ? `Engin : ${repair.vehicleLabel}` : undefined,
    });
  };

  return (
    <div className="px-4 py-4 bg-gray-50 border-t border-gray-100 space-y-4">
      <div className="flex items-center gap-2">
        <label className="text-xs text-gray-400 font-mono uppercase">Statut</label>
        <select value={repair.status} onChange={(e) => onUpdateStatus(repair.id, e.target.value)}
          className="border border-gray-300 rounded px-2 py-1 text-sm">
          {REPAIR_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <button onClick={printInvoice} className="ml-auto flex items-center gap-1 text-xs px-3 py-1.5 rounded text-white" style={{ background: STEEL }}>
          <FileDown size={14} /> Facture PDF
        </button>
      </div>

      {repair.problem && <p className="text-sm text-gray-600">{repair.problem}</p>}

      <div>
        <div className="text-xs text-gray-400 font-mono uppercase mb-1">Pièces utilisées</div>
        <ul className="divide-y divide-gray-100 border border-gray-200 rounded bg-white mb-2">
          {repair.items.length === 0 && <li className="px-3 py-2 text-sm text-gray-400">Aucune pièce ajoutée.</li>}
          {repair.items.map((it) => {
            const product = data.products.find((p) => p.id === it.productId);
            return (
              <li key={it.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{product?.name} × {it.qty}</span>
                <div className="flex items-center gap-3">
                  <span className="font-mono">{fmt(it.qty * it.unitPrice)}</span>
                  <button onClick={() => onRemovePart(it.id)} className="text-gray-300 hover:text-red-500">
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex gap-2">
          <select value={draftProduct} onChange={(e) => setDraftProduct(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm flex-1">
            <option value="">Choisir une pièce…</option>
            {data.products.filter((p) => p.type === 'Pièce').map((p) => <option key={p.id} value={p.id}>{p.name} — {fmt(p.salePrice)}</option>)}
          </select>
          <input type="number" min="1" value={draftQty} onChange={(e) => setDraftQty(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-16" />
          <button onClick={addPart} disabled={busy} className="px-3 py-1.5 rounded text-white text-sm" style={{ background: STEEL, opacity: busy ? 0.6 : 1 }}>
            <Plus size={14} />
          </button>
        </div>
        {error && <div className="text-xs mt-2" style={{ color: DANGER }}>{error}</div>}
      </div>

      <div className="flex items-center gap-2">
        <label className="text-xs text-gray-400 font-mono uppercase">Main d'œuvre</label>
        <input type="number" value={laborInput} onChange={(e) => setLaborInput(e.target.value)}
          className="border border-gray-300 rounded px-2 py-1 text-sm w-28" />
        <button onClick={saveLabor} disabled={busy} className="text-xs px-2 py-1 rounded text-white" style={{ background: STEEL }}>Enregistrer</button>
      </div>

      <div className="font-display text-lg text-right" style={{ color: INK }}>Total : {fmt(repair.total)}</div>
    </div>
  );
}

function RepairsTab({ data, garageFilter, onCreate, onAddPart, onRemovePart, onUpdateLabor, onUpdateStatus }) {
  const [expanded, setExpanded] = useState(null);
  const repairs = (garageFilter === 'all' ? data.repairs : data.repairs.filter((r) => r.garageId === garageFilter))
    .slice().sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="space-y-6">
      <NewRepairForm data={data} garageFilter={garageFilter} onCreate={onCreate} />

      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 font-display text-base" style={{ color: INK }}>
          Fiches de réparation
        </div>
        {repairs.length === 0 && <div className="px-4 py-6 text-center text-sm text-gray-400">Aucune réparation enregistrée.</div>}
        <div className="divide-y divide-gray-100">
          {repairs.map((r) => {
            const garage = data.garages.find((g) => g.id === r.garageId);
            const partner = data.clients.find((c) => c.id === r.partnerId);
            const open = expanded === r.id;
            return (
              <div key={r.id}>
                <button onClick={() => setExpanded(open ? null : r.id)} className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50">
                  <div>
                    <div className="text-sm font-medium">{r.vehicleLabel}</div>
                    <div className="text-xs text-gray-400">{garage?.name} · {partner?.name || 'Client de passage'} · {r.date}</div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-xs font-mono px-2 py-1 rounded" style={{ background: `${STATUS_COLORS[r.status]}1A`, color: STATUS_COLORS[r.status] }}>
                      {STATUS_LABELS[r.status]}
                    </span>
                    <span className="font-mono text-sm font-semibold">{fmt(r.total)}</span>
                  </div>
                </button>
                {open && (
                  <RepairDetail repair={r} data={data} garage={garage} partner={partner}
                    onAddPart={onAddPart} onRemovePart={onRemovePart} onUpdateLabor={onUpdateLabor} onUpdateStatus={onUpdateStatus} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const AUDIT_TABLE_LABELS = {
  sales: 'Vente', purchases: 'Achat', repair_orders: 'Réparation',
  stock: 'Stock', clients: 'Client', products: 'Produit', garages: 'Garage',
};
const AUDIT_ACTION_LABELS = { INSERT: 'créé', UPDATE: 'modifié', DELETE: 'supprimé' };

function summarizeAudit(entry) {
  const label = AUDIT_TABLE_LABELS[entry.table_name] || entry.table_name;
  if (entry.table_name === 'stock' && entry.old_data && entry.new_data) {
    return `Stock : ${entry.old_data.quantity} → ${entry.new_data.quantity}`;
  }
  if (entry.table_name === 'sales' && entry.action === 'INSERT') {
    return `Vente enregistrée — ${fmt(entry.new_data?.total)}`;
  }
  if (entry.table_name === 'purchases' && entry.action === 'INSERT') {
    return `Achat enregistré — ${fmt(entry.new_data?.total)}`;
  }
  if (entry.table_name === 'repair_orders' && entry.old_data && entry.new_data && entry.old_data.status !== entry.new_data.status) {
    return `Statut : ${entry.old_data.status} → ${entry.new_data.status}`;
  }
  if (entry.table_name === 'repair_orders' && entry.old_data && entry.new_data && entry.old_data.total !== entry.new_data.total) {
    return `Total : ${fmt(entry.old_data.total)} → ${fmt(entry.new_data.total)}`;
  }
  if (entry.table_name === 'clients' && entry.action === 'INSERT') {
    return `Client ajouté : ${entry.new_data?.name}`;
  }
  return `${label} ${AUDIT_ACTION_LABELS[entry.action] || entry.action}`;
}

function HistoriqueTab({ garageFilter, garages }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setEntries(null);
    setError('');
    (async () => {
      let q = supabase.from('audit_log').select('*, profiles(full_name)').order('changed_at', { ascending: false }).limit(300);
      if (garageFilter !== 'all') q = q.eq('garage_id', garageFilter);
      const { data, error } = await q;
      if (cancelled) return;
      if (error) { setError(error.message); return; }
      setEntries(data);
    })();
    return () => { cancelled = true; };
  }, [garageFilter]);

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 font-display text-base" style={{ color: INK }}>
        Historique des opérations
      </div>
      {error && <div className="px-4 py-3 text-sm" style={{ color: DANGER }}>{error}</div>}
      {!error && entries === null && (
        <div className="px-4 py-8 flex justify-center"><Loader2 className="animate-spin" size={20} style={{ color: STEEL }} /></div>
      )}
      {entries && entries.length === 0 && <div className="px-4 py-6 text-center text-sm text-gray-400">Aucune opération enregistrée pour le moment.</div>}
      {entries && entries.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
              <th className="px-4 py-2 font-medium">Date / heure</th>
              <th className="px-4 py-2 font-medium">Garage</th>
              <th className="px-4 py-2 font-medium">Auteur</th>
              <th className="px-4 py-2 font-medium">Détail</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const garage = garages.find((g) => g.id === e.garage_id);
              return (
                <tr key={e.id} className="border-b border-gray-50">
                  <td className="px-4 py-2 font-mono text-gray-500 whitespace-nowrap">
                    {new Date(e.changed_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="px-4 py-2">{garage?.name || '—'}</td>
                  <td className="px-4 py-2 text-gray-500">{e.profiles?.full_name || 'Système'}</td>
                  <td className="px-4 py-2">{summarizeAudit(e)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="px-4 py-3 text-xs text-gray-400 border-t border-gray-100">
        Les 300 opérations les plus récentes pour le périmètre sélectionné. Ces entrées sont générées
        automatiquement par la base de données et ne peuvent pas être modifiées ni supprimées depuis l'application.
      </p>
    </div>
  );
}

function RapportsTab({ data }) {
  const rows = data.garages.map((g) => {
    const ventes = data.sales.filter((s) => s.garageId === g.id).reduce((s, x) => s + x.total, 0);
    const reparations = data.repairs.filter((r) => r.garageId === g.id).reduce((s, x) => s + x.total, 0);
    const achats = data.purchases.filter((p) => p.garageId === g.id).reduce((s, x) => s + x.total, 0);
    return { garage: g, ventes, reparations, achats, resultat: ventes + reparations - achats };
  });
  const totalVentes = rows.reduce((s, r) => s + r.ventes, 0);
  const totalReparations = rows.reduce((s, r) => s + r.reparations, 0);
  const totalAchats = rows.reduce((s, r) => s + r.achats, 0);

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
            <th className="px-4 py-2 font-medium">Garage</th>
            <th className="px-4 py-2 font-medium text-right">Ventes</th>
            <th className="px-4 py-2 font-medium text-right">Réparations</th>
            <th className="px-4 py-2 font-medium text-right">Achats</th>
            <th className="px-4 py-2 font-medium text-right">Résultat (simplifié)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.garage.id} className="border-b border-gray-50">
              <td className="px-4 py-2">{r.garage.name}</td>
              <td className="px-4 py-2 text-right font-mono">{fmt(r.ventes)}</td>
              <td className="px-4 py-2 text-right font-mono">{fmt(r.reparations)}</td>
              <td className="px-4 py-2 text-right font-mono">{fmt(r.achats)}</td>
              <td className="px-4 py-2 text-right font-mono" style={{ color: r.resultat >= 0 ? SUCCESS : DANGER }}>{fmt(r.resultat)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-gray-50 font-semibold">
            <td className="px-4 py-2">Total réseau</td>
            <td className="px-4 py-2 text-right font-mono">{fmt(totalVentes)}</td>
            <td className="px-4 py-2 text-right font-mono">{fmt(totalReparations)}</td>
            <td className="px-4 py-2 text-right font-mono">{fmt(totalAchats)}</td>
            <td className="px-4 py-2 text-right font-mono" style={{ color: totalVentes + totalReparations - totalAchats >= 0 ? SUCCESS : DANGER }}>
              {fmt(totalVentes + totalReparations - totalAchats)}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="px-4 py-3 text-xs text-gray-400 border-t border-gray-100">
        Résultat simplifié = (ventes + réparations) − achats, tous produits confondus, y compris les réparations
        non encore livrées. Ne remplace pas un vrai compte de résultat (charges fixes, salaires, TVA non inclus).
      </p>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('dashboard');
  const [garageFilter, setGarageFilter] = useState('all');
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queue, setQueue] = useState(() => getQueue());
  const syncingRef = useRef(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setSession(session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const reload = useCallback(async () => {
    try {
      const next = await fetchAll();
      setData(next);
      setLoadError('');
      saveSnapshot(next, profile);
      return next;
    } catch (e) {
      const snap = loadSnapshot();
      if (snap) {
        setData(snap.data);
        if (!profile && snap.profile) setProfile(snap.profile);
        setLoadError(`Hors ligne — données du ${new Date(snap.savedAt).toLocaleString('fr-FR')}.`);
      } else {
        setLoadError(e.message || "Aucune connexion et aucune donnée hors ligne disponible. Connecte-toi au moins une fois en ligne d'abord.");
      }
      return null;
    }
  }, [profile]);

  useEffect(() => {
    if (!session) { setProfile(null); setData(null); return; }
    (async () => {
      try {
        const { data: prof, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).single();
        if (error) throw error;
        setProfile(prof);
      } catch {
        const snap = loadSnapshot();
        if (snap?.profile) setProfile(snap.profile);
      }
      await reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    })();
  }, [session]);

  const syncQueue = useCallback(async () => {
    if (syncingRef.current || !navigator.onLine) return;
    syncingRef.current = true;
    try {
      const current = getQueue();
      for (const item of current) {
        if (item.status !== 'pending') continue;
        const { error } = await supabase.rpc('fn_record_sale', {
          p_garage_id: item.payload.garageId,
          p_client_id: item.payload.partnerId,
          p_items: item.payload.items.map((i) => ({ productId: i.productId, qty: i.qty, unitPrice: i.unitPrice })),
        });
        if (!error) {
          removeQueueItem(item.localId);
        } else if (looksLikeNetworkError(error.message)) {
          break; // toujours pas vraiment de réseau, on réessaiera plus tard
        } else {
          updateQueueItem(item.localId, { status: 'conflict', error: error.message });
        }
      }
      setQueue(getQueue());
      await reload();
    } finally {
      syncingRef.current = false;
    }
  }, [reload]);

  useEffect(() => {
    const goOnline = () => { setIsOnline(true); syncQueue(); };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [syncQueue]);

  useEffect(() => {
    if (data && isOnline && queue.some((q) => q.status === 'pending')) syncQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (session === undefined) return <FullScreenLoader />;
  if (!session) return <Login />;
  if (!data) return <FullScreenLoader error={loadError} />;

  const isAdmin = !!profile?.is_network_admin;
  const visibleData = { ...data, stock: effectiveStock(data.stock, queue) };

  const retryQueueItem = async (localId) => {
    const item = getQueue().find((q) => q.localId === localId);
    if (!item) return;
    const { error } = await supabase.rpc('fn_record_sale', {
      p_garage_id: item.payload.garageId,
      p_client_id: item.payload.partnerId,
      p_items: item.payload.items.map((i) => ({ productId: i.productId, qty: i.qty, unitPrice: i.unitPrice })),
    });
    if (error) {
      updateQueueItem(localId, { status: 'conflict', error: error.message });
    } else {
      removeQueueItem(localId);
      await reload();
    }
    setQueue(getQueue());
  };
  const discardQueueItem = (localId) => {
    removeQueueItem(localId);
    setQueue(getQueue());
  };

  const addClient = async (rec) => {
    const { error } = await supabase.from('clients').insert({ name: rec.name, phone: rec.phone, garage_id: garageFilter });
    if (error) { alert(error.message); return; }
    await reload();
  };
  const deleteClient = async (id) => {
    const { error } = await supabase.from('clients').delete().eq('id', id);
    if (error) { alert(error.message); return; }
    await reload();
  };
  const addSupplier = async (rec) => {
    const { error } = await supabase.from('suppliers').insert({ name: rec.name, phone: rec.phone });
    if (error) { alert(error.message); return; }
    await reload();
  };
  const deleteSupplier = async (id) => {
    const { error } = await supabase.from('suppliers').delete().eq('id', id);
    if (error) { alert(error.message); return; }
    await reload();
  };
  const addProduct = async (rec) => {
    const { error } = await supabase.from('products').insert({
      name: rec.name, type: rec.type, brand: rec.brand,
      purchase_price: rec.purchasePrice, sale_price: rec.salePrice, min_stock: rec.minStock,
    });
    if (error) { alert(error.message); return; }
    await reload();
  };
  const deleteProduct = async (id) => {
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) { alert(error.message); return; }
    await reload();
  };
  const updateGarage = async (id, field, value) => {
    const { error } = await supabase.from('garages').update({ [field]: value }).eq('id', id);
    if (error) { alert(error.message); return; }
    await reload();
  };
  const adjustStock = async (garageId, productId, quantity) => {
    const { error } = await supabase.from('stock').upsert(
      { garage_id: garageId, product_id: productId, quantity },
      { onConflict: 'garage_id,product_id' }
    );
    if (error) { alert(error.message); return; }
    await reload();
  };
  const recordSale = async (payload) => {
    if (!isOnline) {
      enqueueSale(payload);
      setQueue(getQueue());
      return;
    }
    try {
      const { error } = await supabase.rpc('fn_record_sale', {
        p_garage_id: payload.garageId,
        p_client_id: payload.partnerId,
        p_items: payload.items.map((i) => ({ productId: i.productId, qty: i.qty, unitPrice: i.unitPrice })),
      });
      if (error) {
        if (looksLikeNetworkError(error.message)) { enqueueSale(payload); setQueue(getQueue()); return; }
        throw new Error(error.message);
      }
      await reload();
    } catch (err) {
      if (err instanceof TypeError || looksLikeNetworkError(err.message)) {
        enqueueSale(payload);
        setQueue(getQueue());
        return;
      }
      throw err;
    }
  };
  const recordPurchase = async (payload) => {
    const { error } = await supabase.rpc('fn_record_purchase', {
      p_garage_id: payload.garageId,
      p_supplier_id: payload.partnerId,
      p_items: payload.items.map((i) => ({ productId: i.productId, qty: i.qty, unitPrice: i.unitPrice })),
    });
    if (error) throw new Error(error.message);
    await reload();
  };

  const createRepair = async ({ garageId, clientId, technicianName, vehicleLabel, problem }) => {
    const { error } = await supabase.from('repair_orders').insert({
      garage_id: garageId, client_id: clientId, technician_name: technicianName || null,
      vehicle_label: vehicleLabel, problem_description: problem || null,
    });
    if (error) { alert(error.message); return; }
    await reload();
  };
  const addRepairPart = async (repairOrderId, productId, qty, unitPrice) => {
    const { error } = await supabase.rpc('fn_add_repair_part', {
      p_repair_order_id: repairOrderId, p_product_id: productId, p_qty: qty, p_unit_price: unitPrice,
    });
    if (error) throw new Error(error.message);
    await reload();
  };
  const removeRepairPart = async (repairPartId) => {
    const { error } = await supabase.rpc('fn_remove_repair_part', { p_repair_part_id: repairPartId });
    if (error) { alert(error.message); return; }
    await reload();
  };
  const updateRepairLabor = async (repairOrderId, laborCost) => {
    const { error } = await supabase.rpc('fn_update_repair_labor', { p_repair_order_id: repairOrderId, p_labor_cost: laborCost });
    if (error) { alert(error.message); return; }
    await reload();
  };
  const updateRepairStatus = async (repairOrderId, status) => {
    const patch = { status };
    if (status === 'terminé' || status === 'livré') patch.completed_at = todayISO();
    const { error } = await supabase.from('repair_orders').update(patch).eq('id', repairOrderId);
    if (error) { alert(error.message); return; }
    await reload();
  };

  return (
    <div className="min-h-screen flex font-body" style={{ background: PAPER }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600&display=swap');
        .font-display { font-family: 'Oswald', sans-serif; }
        .font-body { font-family: 'Inter', sans-serif; }
        .font-mono { font-family: 'JetBrains Mono', monospace; }
      `}</style>

      <aside className="w-56 shrink-0 flex flex-col" style={{ background: INK }}>
        <div className="px-4 py-5 border-b" style={{ borderColor: STEEL_DARK }}>
          <div className="font-mono text-xs px-1.5 py-1 inline-block border rounded mb-1" style={{ borderColor: ACCENT, color: ACCENT }}>
            CI · 5 SITES
          </div>
          <div className="font-display text-white text-xl tracking-wide leading-tight">RÉSEAU<br />GARAGES</div>
        </div>
        <nav className="flex-1 py-3">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button key={t.id} onClick={() => setTab(t.id)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left"
                style={{
                  color: active ? '#fff' : '#9AA3A8',
                  background: active ? 'rgba(232,89,12,0.15)' : 'transparent',
                  borderLeft: active ? `3px solid ${ACCENT}` : '3px solid transparent',
                }}>
                <Icon size={16} />
                {t.label}
              </button>
            );
          })}
        </nav>
        <div className="p-4 border-t" style={{ borderColor: STEEL_DARK }}>
          <div className="text-xs text-gray-400 mb-2 truncate">
            {profile?.full_name || session.user.email} {isAdmin && '· admin'}
          </div>
          <button onClick={() => supabase.auth.signOut()} className="w-full flex items-center gap-2 text-xs px-3 py-2 rounded border"
            style={{ color: '#9AA3A8', borderColor: STEEL_DARK }}>
            <LogOut size={14} /> Se déconnecter
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-h-screen">
        <header className="flex items-center justify-between px-6 py-4 bg-white border-b border-gray-200">
          <div className="flex items-center gap-3">
            <label className="text-xs text-gray-400 font-mono uppercase">Périmètre</label>
            <select value={garageFilter} onChange={(e) => setGarageFilter(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm">
              <option value="all">Tous les garages</option>
              {data.garages.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5 text-xs font-mono" style={{ color: isOnline ? SUCCESS : ACCENT }}>
              {isOnline ? <Wifi size={14} /> : <CloudOff size={14} />}
              {isOnline ? 'En ligne' : 'Hors ligne'}
            </div>
            <div className="text-xs text-gray-400 font-mono">
              {new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}
            </div>
          </div>
        </header>

        {loadError && (
          <div className="px-6 py-2 text-sm" style={{ background: '#FDECEA', color: DANGER }}>{loadError}</div>
        )}
        {!isOnline && !loadError && (
          <div className="px-6 py-2 text-sm flex items-center gap-2" style={{ background: '#FFF4E8', color: ACCENT }}>
            <CloudOff size={14} /> Hors ligne — les ventes sont enregistrées sur cet appareil et seront envoyées au serveur dès que le réseau revient.
          </div>
        )}
        {isOnline && queue.length > 0 && (
          <div className="px-6 py-2 text-sm flex items-center gap-2" style={{ background: '#EAF1F6', color: STEEL }}>
            <Wifi size={14} /> {queue.length} vente(s) en attente de synchronisation — onglet Ventes.
          </div>
        )}

        <div className="flex-1 p-6 overflow-auto">
          {tab === 'dashboard' && <Dashboard data={visibleData} garageFilter={garageFilter} />}
          {tab === 'garages' && <GaragesTab data={data} isAdmin={isAdmin} onUpdate={updateGarage} />}

          {tab === 'clients' && (
            garageFilter === 'all' ? (
              <div className="bg-white rounded-lg border border-gray-200 p-6 text-sm text-gray-500">
                Choisis un garage précis en haut de page pour voir et gérer ses clients — chaque client appartient à un seul garage.
              </div>
            ) : (
              <SimpleCrudTable
                items={data.clients.filter((c) => c.garageId === garageFilter)}
                fields={[{ key: 'name', label: 'Nom', required: true }, { key: 'phone', label: 'Téléphone' }]}
                onAdd={addClient}
                onDelete={deleteClient}
                emptyLabel="Aucun client enregistré pour ce garage."
              />
            )
          )}

          {tab === 'fournisseurs' && (
            <SimpleCrudTable
              items={data.suppliers}
              fields={[{ key: 'name', label: 'Nom', required: true }, { key: 'phone', label: 'Téléphone' }]}
              onAdd={addSupplier}
              onDelete={deleteSupplier}
              emptyLabel="Aucun fournisseur enregistré."
            />
          )}

          {tab === 'produits' && (
            <SimpleCrudTable
              items={data.products}
              readOnly={!isAdmin}
              fields={[
                { key: 'name', label: 'Désignation', required: true },
                { key: 'type', label: 'Type', type: 'select', options: ['Engin', 'Pièce'], required: true },
                { key: 'brand', label: 'Marque' },
                { key: 'purchasePrice', label: 'Prix achat', type: 'number', money: true },
                { key: 'salePrice', label: 'Prix vente', type: 'number', money: true },
                { key: 'minStock', label: 'Seuil min.', type: 'number' },
              ]}
              onAdd={addProduct}
              onDelete={deleteProduct}
              emptyLabel="Aucun produit enregistré."
            />
          )}

          {tab === 'stock' && <StockTab data={visibleData} garageFilter={garageFilter} onAdjust={adjustStock} />}
          {tab === 'ventes' && (
            <VentesTab
              data={visibleData}
              garageFilter={garageFilter}
              onSubmit={recordSale}
              queue={queue}
              onRetryQueue={retryQueueItem}
              onDiscardQueue={discardQueueItem}
            />
          )}
          {tab === 'achats' && <AchatsTab data={visibleData} garageFilter={garageFilter} onSubmit={recordPurchase} />}
          {tab === 'reparations' && (
            <RepairsTab
              data={data}
              garageFilter={garageFilter}
              onCreate={createRepair}
              onAddPart={addRepairPart}
              onRemovePart={removeRepairPart}
              onUpdateLabor={updateRepairLabor}
              onUpdateStatus={updateRepairStatus}
            />
          )}
          {tab === 'rapports' && <RapportsTab data={data} />}
          {tab === 'historique' && <HistoriqueTab garageFilter={garageFilter} garages={data.garages} />}
        </div>
      </main>
    </div>
  );
}
