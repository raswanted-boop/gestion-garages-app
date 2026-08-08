# Comment obtenir le fichier .apk (Android)

Je ne peux pas fabriquer le .apk moi-même dans mon environnement actuel :
sa construction nécessite les serveurs Google/Android (Gradle, SDK Android),
qui sont bloqués depuis mon espace de travail. Le dossier Android (Capacitor)
est déjà entièrement préparé dans ce projet — il ne manque que l'étape de
compilation, que **GitHub peut faire gratuitement à ta place**, sans rien
installer sur ton ordinateur.

## Étape 1 — Mettre ce dossier sur GitHub (5 min)

1. Crée un compte sur https://github.com si tu n'en as pas
2. *New repository* → nomme-le par exemple `gestion-garages-app` → *Create*
3. Sur ta machine, dans ce dossier :
   ```bash
   git init
   git add .
   git commit -m "Version initiale"
   git branch -M main
   git remote add origin https://github.com/TON-COMPTE/gestion-garages-app.git
   git push -u origin main
   ```
   (Ou utilise le bouton "Upload files" sur le site GitHub si tu préfères
   glisser-déposer les fichiers sans ligne de commande.)

## Étape 2 — Ajouter tes clés Supabase en secret (2 min)

Dans le dépôt GitHub : **Settings > Secrets and variables > Actions >
New repository secret**, ajoute :
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

(les mêmes valeurs que dans ton fichier `.env`, voir README.md étape 1 et 3)

## Étape 3 — Lancer la construction

Le fichier `.github/workflows/build-apk.yml` est déjà inclus. Dès que tu
pousses le code (étape 1), la construction démarre automatiquement.
Tu peux aussi la relancer manuellement : onglet **Actions** du dépôt →
*Build APK Android* → *Run workflow*.

## Étape 4 — Récupérer le .apk

Une fois le workflow terminé (~3-4 min, coche verte) : ouvre l'exécution →
en bas, section **Artifacts** → télécharge `ReseauGarages-apk` → dézippe →
tu obtiens `app-debug.apk`.

Transfère ce fichier sur les téléphones Android (WhatsApp, câble USB, clé
USB...), ouvre-le, autorise "sources inconnues" si demandé → l'appli
s'installe.

**Note** : c'est un APK "debug", installable directement, parfait pour un
usage interne dans le réseau de garages. Si un jour tu veux le publier sur
le Google Play Store, il faudra une version "release" signée — dis-le moi
et je prépare cette variante.
