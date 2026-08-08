import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  console.warn(
    'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY manquants. ' +
    'Copie .env.example vers .env et renseigne tes clés Supabase (voir README.md).'
  );
}

export const supabase = createClient(url || '', anonKey || '');
