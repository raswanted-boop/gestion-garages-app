// Gère deux choses distinctes en localStorage :
//  1) un instantané ("snapshot") des dernières données connues, pour que
//     l'app affiche encore quelque chose sans réseau ;
//  2) une file d'attente de ventes créées hors ligne, à synchroniser avec
//     Supabase dès que le réseau revient.
//
// Le stock affiché hors ligne est TOUJOURS le dernier stock connu du
// serveur, ajusté localement par les ventes encore en attente — jamais
// modifié "en dur", pour que l'annulation d'une vente en attente n'ait
// rien à réparer.

const SNAPSHOT_KEY = 'grg:snapshot';
const QUEUE_KEY = 'grg:sale_queue';

export function saveSnapshot(data, profile) {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ data, profile, savedAt: new Date().toISOString() }));
  } catch {
    // quota dépassé ou stockage indisponible : tant pis, pas bloquant
  }
}

export function loadSnapshot() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveQueue(queue) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export function enqueueSale(payload) {
  const queue = getQueue();
  const item = {
    localId: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    payload,
    status: 'pending', // 'pending' | 'conflict'
    error: null,
    createdAt: new Date().toISOString(),
  };
  queue.push(item);
  saveQueue(queue);
  return item;
}

export function updateQueueItem(localId, patch) {
  saveQueue(getQueue().map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
}

export function removeQueueItem(localId) {
  saveQueue(getQueue().filter((it) => it.localId !== localId));
}

// Calcule le stock "effectif" = stock serveur moins les ventes encore en
// attente de synchronisation (pas les ventes en conflit : celles-là ont
// déjà échoué, elles n'immobilisent plus rien).
export function effectiveStock(stock, queue) {
  const adjusted = stock.map((s) => ({ ...s }));
  queue.filter((q) => q.status === 'pending').forEach((q) => {
    q.payload.items.forEach((it) => {
      let entry = adjusted.find((s) => s.garageId === q.payload.garageId && s.productId === it.productId);
      if (!entry) {
        entry = { garageId: q.payload.garageId, productId: it.productId, quantity: 0 };
        adjusted.push(entry);
      }
      entry.quantity -= it.qty;
    });
  });
  return adjusted;
}

export function looksLikeNetworkError(message) {
  return /fetch|network|load failed|internet/i.test(message || '');
}
