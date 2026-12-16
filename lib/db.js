/* =====================================================================
   BASE DE DONNÉES — Postgres (Neon en production).
   En local, sans DATABASE_URL, une base PGlite en mémoire prend le relais
   (npm run dev, tests) : même SQL, même fonction de numérotation.

   La numérotation est faite par la fonction SQL emettre_document(), en
   une seule instruction donc une seule transaction :
     - le document est verrouillé (FOR UPDATE) ;
     - s'il a déjà un numéro, on le renvoie (ré-émission : même numéro) ;
     - sinon le compteur (série, année) est incrémenté — l'UPSERT verrouille
       sa ligne, deux appareils ne peuvent pas obtenir le même numéro — et
       le numéro est écrit sur le document dans la même transaction.
   Un numéro n'existe donc jamais sans son document : ni doublon, ni trou.
   ===================================================================== */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS compteurs (
     serie   text    NOT NULL,
     annee   integer NOT NULL,
     dernier integer NOT NULL DEFAULT 0,
     PRIMARY KEY (serie, annee)
   )`,
  `CREATE TABLE IF NOT EXISTS documents (
     id        uuid PRIMARY KEY,
     type      text NOT NULL,
     produit   text,
     numero    text UNIQUE,
     statut    text NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon', 'emis')),
     client    text,
     objet     text,
     date_doc  text,
     total_ht  numeric(12,2),
     total_ttc numeric(12,2),
     etat      jsonb,
     origine   text NOT NULL DEFAULT 'app',
     envois    jsonb NOT NULL DEFAULT '[]'::jsonb,
     cree_le   timestamptz NOT NULL DEFAULT now(),
     maj_le    timestamptz NOT NULL DEFAULT now(),
     emis_le   timestamptz
   )`,
  `CREATE INDEX IF NOT EXISTS documents_maj_idx ON documents (maj_le DESC)`,
  `CREATE TABLE IF NOT EXISTS reglages (
     cle    text PRIMARY KEY,
     valeur jsonb,
     maj_le timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE OR REPLACE FUNCTION emettre_document(
     p_id uuid, p_type text, p_produit text, p_serie text, p_annee integer,
     p_etat jsonb, p_client text, p_objet text, p_date text, p_ht numeric, p_ttc numeric
   ) RETURNS TABLE (numero text, emis_le timestamptz, nouveau boolean)
   LANGUAGE plpgsql AS $fn$
   #variable_conflict use_column
   DECLARE
     d documents%ROWTYPE;
     n integer;
     num text;
   BEGIN
     INSERT INTO documents (id, type, produit) VALUES (p_id, p_type, p_produit)
       ON CONFLICT (id) DO NOTHING;
     SELECT * INTO d FROM documents WHERE id = p_id FOR UPDATE;

     IF d.numero IS NOT NULL THEN
       IF d.type <> p_type THEN
         RAISE EXCEPTION 'TYPE_FIGE: le document % est déjà émis comme %', d.numero, d.type;
       END IF;
       IF d.type IN ('factAc', 'factSolde', 'facture') AND d.total_ttc IS NOT NULL AND d.total_ttc <> p_ttc THEN
         RAISE EXCEPTION 'FACTURE_FIGEE: la facture % a déjà été émise pour % TTC', d.numero, d.total_ttc;
       END IF;
       UPDATE documents SET etat = p_etat, client = p_client, objet = p_objet, date_doc = p_date,
              total_ht = p_ht, total_ttc = p_ttc, maj_le = now()
        WHERE id = p_id;
       RETURN QUERY SELECT d.numero, d.emis_le, false;
       RETURN;
     END IF;

     INSERT INTO compteurs AS c (serie, annee, dernier) VALUES (p_serie, p_annee, 1)
       ON CONFLICT (serie, annee) DO UPDATE SET dernier = c.dernier + 1
       RETURNING c.dernier INTO n;
     num := p_serie || '-' || p_annee || '-' || lpad(n::text, 3, '0');

     UPDATE documents SET numero = num, statut = 'emis', emis_le = now(), maj_le = now(),
            type = p_type, produit = p_produit, etat = p_etat, client = p_client, objet = p_objet,
            date_doc = p_date, total_ht = p_ht, total_ttc = p_ttc
      WHERE id = p_id;
     RETURN QUERY SELECT num, now(), true;
   END
   $fn$`
];

let instance = null;

async function ouvrir() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    return {
      query: (texte, params = []) => sql.query(texte, params),
      /* Instructions exécutées dans une seule transaction HTTP. */
      transaction: (liste) => sql.transaction(liste.map(([t, p]) => sql.query(t, p || [])))
    };
  }
  if (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error("Base de données non configurée : DATABASE_URL manquante.");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  return {
    query: async (texte, params = []) => (await pg.query(texte, params)).rows,
    transaction: (liste) => pg.transaction(async (tx) => {
      const res = [];
      for (const [t, p] of liste) res.push((await tx.query(t, p || [])).rows);
      return res;
    }),
    local: true
  };
}

/* Schéma créé au premier appel de chaque instance (idempotent), sous
   verrou consultatif pour que deux instances ne le créent pas en même temps. */
export function db() {
  if (!instance) {
    instance = (async () => {
      const base = await ouvrir();
      await base.transaction([["SELECT pg_advisory_xact_lock(727274)"], ...SCHEMA.map((s) => [s])]);
      return base;
    })();
    instance.catch(() => { instance = null; });   /* nouvel essai au prochain appel */
  }
  return instance;
}

/* Pour les tests : base neuve. */
export function reinitialiserPourTests() { instance = null; }

export const TYPES = {
  devis:     { prefix: "DEV", label: "Devis" },
  bon:       { prefix: "BC",  label: "Bon de commande" },
  factAc:    { prefix: "FA",  label: "Facture d'acompte" },
  factSolde: { prefix: "FS",  label: "Facture de solde" },
  facture:   { prefix: "FAC", label: "Facture" }
};
export const estFacture = (t) => t === "factAc" || t === "factSolde" || t === "facture";
