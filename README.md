# Réseau Garages — mise en production

Version connectée : les 5 garages partagent la même base de données. Un
vendeur au Garage Bouaké voit le stock mis à jour en temps réel (au
rechargement de l'écran) par une vente faite à San Pedro cinq minutes plus tôt.

## Architecture

- **Base de données + authentification : Supabase** (PostgreSQL managé).
  Le fichier `supabase/schema.sql` crée toutes les tables, la sécurité par
  ligne (chaque garage ne voit que ses données) et deux fonctions critiques
  (`fn_record_sale`, `fn_record_purchase`) qui font le mouvement de stock et
  l'enregistrement de la vente/achat comme une seule opération indivisible —
  ça évite qu'une vente concurrente vende deux fois le même dernier article.
- **Interface : React (ce dossier)**, hébergée comme site statique.
- Pas de serveur applicatif à faire tourner et surveiller toi-même :
  Supabase expose une API directement depuis la base de données.

## Étape 1 — Créer le projet Supabase (10 min)

1. Va sur https://supabase.com → *Start your project* → crée un compte
2. *New project* → choisis un nom, un mot de passe de base de données
   (note-le en lieu sûr), une région proche de tes utilisateurs
3. Une fois le projet créé : **SQL Editor** → *New query* → colle le
   contenu de `supabase/schema.sql` → *Run*
4. Toujours dans **SQL Editor** → *New query* → colle le contenu de
   `supabase/002_repairs_and_invoices.sql` → *Run* (ajoute le module
   réparations et la numérotation automatique des factures)
5. Toujours dans **SQL Editor** → *New query* → colle le contenu de
   `supabase/003_audit_log.sql` → *Run* (ajoute l'historique/audit)
6. **Project Settings > API** : note `Project URL` et la clé `anon public`

## Étape 2 — Créer les comptes des employés

Pas d'auto-inscription dans l'app (choix volontaire, pour éviter que
n'importe qui se crée un accès) :

1. **Authentication > Users > Add user** → un compte par employé (email + mot de passe)
2. **Table Editor > profiles** → trouve ta propre ligne → mets
   `is_network_admin` à `true` (toi seul, ou les 1-2 personnes qui pilotent
   le réseau)
3. **Table Editor > garage_members** → *Insert row* pour chaque employé :
   `profile_id` (son id, visible dans Authentication > Users),
   `garage_id` (le garage où il travaille, visible dans la table `garages`),
   `role` (`staff` ou `manager`)

Un employé sans ligne dans `garage_members` peut se connecter mais ne voit
aucun garage. C'est le comportement attendu tant qu'on ne lui a pas
explicitement donné accès à un site.

Il n'y a pas encore d'écran dans l'app pour faire ça au clic — c'est du
clic dans le tableau de bord Supabase. Une vraie page "Gestion des
employés" dans l'app est le prochain chantier logique si le nombre
d'employés grandit.

## Étape 3 — Configurer le projet localement

```bash
cp .env.example .env
```
Ouvre `.env` et colle le `Project URL` et la clé `anon public` de l'étape 1.

```bash
npm install
npm run dev
```

Connecte-toi avec le compte admin créé à l'étape 2. Tu dois voir les 5
garages, le catalogue produit, et pouvoir enregistrer une vente qui
décrémente le stock immédiatement.

## Étape 4 — Mettre en ligne le site (frontend)

**Netlify (recommandé, gratuit pour ce volume d'usage) :**
1. Crée un compte sur https://netlify.com
2. *Add new site > Import an existing project* → connecte ton dépôt GitHub
   (ou utilise `netlify deploy` en ligne de commande si tu ne veux pas
   passer par GitHub)
3. Dans **Site settings > Environment variables**, ajoute
   `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` avec les mêmes valeurs
   que ton `.env`
4. Build command : `npm run build` — Publish directory : `dist`
5. Netlify te donne une URL publique (`https://xxxx.netlify.app`), ou
   connecte un nom de domaine que tu achètes séparément (ex. Namecheap,
   ~10-15 €/an)

Vercel fonctionne pareil (mêmes variables d'environnement à définir dans
les réglages du projet).

## Étape 5 — "Installer" l'app sur les téléphones/postes des garages

Une fois l'URL publique en ligne :
- **Mobile** : ouvrir l'URL → menu du navigateur → *Ajouter à l'écran d'accueil*
- **Ordinateur (Chrome/Edge)** : icône d'installation dans la barre d'adresse

## Mode hors ligne (ventes uniquement)

**Ce qui marche hors ligne :**
- L'app s'ouvre même sans réseau (le navigateur garde une copie de
  l'application grâce au service worker généré automatiquement au build)
- Le tableau de bord et le stock affichent les dernières données connues
- Une vente peut être enregistrée hors ligne : elle part dans une file
  d'attente locale (visible en haut de l'onglet Ventes), et le stock
  affiché en tient compte immédiatement pour éviter de survendre
  **sur ce même appareil**

**Ce qui NE marche PAS hors ligne (limite assumée, pas un oubli) :**
- Achats, réparations, correction de stock, gestion clients/produits —
  ces actions ont besoin du réseau, seules les ventes sont mises en file
- **Deux téléphones hors ligne en même temps, sur le même produit, au
  même garage, peuvent tous les deux "vendre" le dernier article.** Ce
  n'est détectable qu'au retour du réseau. C'est le compromis assumé —
  voir plus bas.

**Comment ça se réconcilie au retour du réseau :**
1. Dès que l'appareil retrouve une connexion, la file d'attente se
   synchronise automatiquement
2. Chaque vente en attente est revérifiée par la base de données au
   moment de la synchronisation, dans l'ordre où elle a été créée
3. Si le stock ne suit plus (vendu ailleurs entre-temps), la vente est
   marquée **"conflit"** avec le message d'erreur exact, et reste visible
   dans la file d'attente jusqu'à ce qu'un humain décide : *Réessayer*
   (si entre-temps du stock est revenu) ou *Abandonner* (renoncer à cette
   vente précise — il faudra alors gérer le client autrement)
4. Une vente en attente n'a pas de numéro de facture tant qu'elle n'est
   pas synchronisée (le numéro est généré par le serveur) — pas de
   facture PDF possible avant la synchronisation
5. Les ventes en attente ne comptent **pas encore** dans les Rapports —
   seules les ventes confirmées par le serveur y figurent, pour ne jamais
   afficher un chiffre d'affaires qui n'est pas garanti

**Tester le mode hors ligne en local :**
```bash
npm run build
npm run preview
```
(le serveur de développement `npm run dev` ne génère pas le service
worker — il faut tester sur un vrai build). Ouvre l'app, puis dans
Chrome DevTools : onglet *Network* → coche *Offline*, essaie
d'enregistrer une vente, puis décoche *Offline* et observe la
synchronisation automatique.

## Combien ça coûte réellement, par mois

| Poste | Gratuit possible ? | Coût réaliste en production |
|---|---|---|
| Supabase (base de données + auth) | Oui, jusqu'à ~50k requêtes/mois, le projet **se met en pause après 7 jours d'inactivité** sur le plan gratuit | Plan Pro : 25 $/mois — recommandé dès que c'est un outil de travail quotidien, pour éviter la mise en pause |
| Hébergement du site (Netlify/Vercel) | Oui, largement suffisant à cette échelle | 0 € |
| Nom de domaine (optionnel) | — | ~10-15 €/an |
| **Total réaliste** | | **~25 $/mois**, soit environ 15 000 FCFA/mois |

Le plan gratuit Supabase suffit pour tester, mais un projet qui se met en
pause après une semaine sans connexion n'est pas viable pour un outil que
les 5 garages utilisent tous les jours — passe au plan payant avant la
mise en service réelle.

## Ce qui manque encore pour un vrai "tout en 1"

Sois honnête avec toi-même sur l'état d'avancement : ceci couvre achats,
ventes, stock, clients, fournisseurs, réparations, facturation PDF,
historique/audit et un bilan simplifié. Il manque encore :

- **Écran de gestion des employés dans l'app** (au lieu du tableau Supabase)
- **Suivi structuré des techniciens** — aujourd'hui c'est un simple champ
  texte sur chaque réparation, pas une fiche avec historique/charge de
  travail par personne
- **Sauvegardes** : Supabase fait des sauvegardes automatiques sur le plan
  payant — vérifie la politique de rétention dans les réglages du projet
- **Envoi de la facture par email/SMS directement** — pour l'instant elle
  se télécharge en PDF sur l'appareil, il faut l'envoyer manuellement

Chacun de ces points est un chantier distinct. Dis-moi lequel est
prioritaire pour toi et je le fais.


## Installation comme application — mobile et ordinateur

Cette version est une **PWA installable**. Elle peut être installée comme une application sur Android, iPhone/iPad et ordinateur (Chrome/Edge), sans passer obligatoirement par un store.

### Android
1. Ouvrir l'adresse de l'application dans Chrome.
2. Se connecter si nécessaire.
3. Menu ⋮ → **Installer l'application** ou **Ajouter à l'écran d'accueil**.
4. L'application apparaît ensuite comme une application indépendante.

### iPhone / iPad
1. Ouvrir l'adresse dans Safari.
2. Bouton **Partager**.
3. **Sur l'écran d'accueil** → Ajouter.
4. L'application s'ouvre ensuite en mode autonome.

### Windows / Linux / macOS
1. Ouvrir l'adresse dans Chrome ou Edge.
2. Cliquer sur l'icône **Installer** dans la barre d'adresse, si elle apparaît.
3. Confirmer l'installation.
4. L'application est ensuite accessible depuis le menu des applications et peut être épinglée à la barre des tâches/dock.

### Important
Cette installation PWA utilise la même application et la même base Supabase sur tous les appareils. Les données ne sont donc pas stockées dans une application distincte par appareil.

Pour une **vraie application Android APK/IOS native distribuable via Play Store/App Store**, une étape supplémentaire avec Capacitor est nécessaire. La présente version est déjà installable sur mobile et ordinateur via PWA et conserve le mode hors connexion prévu par le projet.
