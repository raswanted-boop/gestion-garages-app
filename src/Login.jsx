import { useState } from 'react';
import { supabase } from './supabaseClient';

const INK = '#1B1E20';
const ACCENT = '#E8590C';
const PAPER = '#EEF0EC';
const DANGER = '#C1272D';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) setError("Identifiants incorrects, ou compte pas encore créé.");
  };

  return (
    <div className="min-h-screen flex items-center justify-center font-body" style={{ background: PAPER }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@600;700&family=Inter:wght@400;500;600&display=swap');
        .font-display { font-family: 'Oswald', sans-serif; }
        .font-body { font-family: 'Inter', sans-serif; }
      `}</style>
      <form onSubmit={submit} className="bg-white rounded-lg border border-gray-200 p-8 w-full max-w-sm">
        <div className="font-mono text-xs px-1.5 py-1 inline-block border rounded mb-2" style={{ borderColor: ACCENT, color: ACCENT }}>
          CI · 5 SITES
        </div>
        <h1 className="font-display text-2xl mb-6" style={{ color: INK }}>Réseau Garages</h1>

        <label className="text-xs text-gray-400 uppercase block mb-1">Email</label>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm w-full mb-3" placeholder="toi@exemple.com" />

        <label className="text-xs text-gray-400 uppercase block mb-1">Mot de passe</label>
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm w-full mb-4" placeholder="••••••••" />

        {error && (
          <div className="text-sm px-3 py-2 rounded mb-4" style={{ background: '#FDECEA', color: DANGER }}>{error}</div>
        )}

        <button type="submit" disabled={loading} className="w-full py-2 rounded text-white text-sm font-medium"
          style={{ background: ACCENT, opacity: loading ? 0.6 : 1 }}>
          {loading ? 'Connexion…' : 'Se connecter'}
        </button>

        <p className="text-xs text-gray-400 mt-4">
          Pas de compte ? Un administrateur doit t'en créer un depuis Supabase
          (Authentication → Users). Il n'y a pas d'auto-inscription.
        </p>
      </form>
    </div>
  );
}
