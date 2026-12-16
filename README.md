# Générateur de devis Ortzia

Devis, bons de commande, factures d'acompte, de solde et factures d'Ortzia Digital.
Il s'utilise sur ordinateur et sur iPhone, où l'on peut l'ajouter à l'écran d'accueil.

## Fonctionnement

- **`public/`** : la page (`index.html`), les CGV de référence (`cgv.js`), la page de connexion, le manifest, les icônes et les bibliothèques PDF.
  C'est le seul dossier servi par le site.
- **`middleware.js`** : aucun fichier et aucune route ne sont accessibles sans session.
  La session est un cookie signé valable 30 jours, créé par `/connexion`.
- **`api/`** : les fonctions Vercel.
  - `emettre` : numéro définitif ;
  - `documents` : enregistrement automatique et liste ;
  - `envoyer` : email via Resend ;
  - `cgv`, `registre`, `import` ;
  - `connexion` et `deconnexion`.
- **Base Neon (Postgres)** : tables `documents`, `compteurs` et `reglages`.
  Elles sont créées automatiquement au premier appel.

### Numérotation

Elle prend la forme `DEV|BC|FA|FS|FAC-AAAA-NNN`. Il y a une série par type et par année, qui repart à 001 chaque 1er janvier.

- Le numéro est attribué **à la première émission** : envoi, partage, PDF ou impression. Il est créé dans la même transaction que le document : ni doublon, ni trou.
- Une ré-émission garde le même numéro.
- Une facture émise ne change plus de montant. En cas d'erreur, on émet un avoir puis une nouvelle facture.
- Changer le type d'un document émis crée un nouveau brouillon qui fait référence au document d'origine, par exemple devis → bon de commande → facture d'acompte.

### PDF

Il est généré dans le navigateur (html2canvas + jsPDF, une image par page A4) :

- environ 300 dpi pour l'export et le partage ;
- environ 200 dpi pour l'email, pour rester sous la limite de 4,5 Mo des fonctions Vercel.

## Développement local

```bash
npm install
cp .env.example .env.local   # puis remplir AUTH_USER, AUTH_PASSWORD, SESSION_SECRET
npm run dev                  # http://localhost:3000
npm test                     # numérotation, droits d'accès, import
```

Sans `DATABASE_URL`, la base est temporaire, en mémoire.
Sans `RESEND_API_KEY`, les emails ne partent pas : ils sont écrits dans `.dev-mails/`.

Autres commandes :
- `npm run icones` régénère les icônes à partir du logo (Chrome nécessaire) ;
- `npm run vendor` recopie les bibliothèques PDF dans `public/vendor/`.

## Variables d'environnement

Elles sont décrites dans [.env.example](.env.example). Aucun secret n'est écrit dans le code.
