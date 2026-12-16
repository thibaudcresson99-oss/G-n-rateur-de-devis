/* /api/documents
   GET            liste des 200 derniers documents (sans leur contenu)
   GET    ?id=…   un document complet
   PUT    ?id=…   enregistrement automatique (brouillon, ou document émis
                  non figé : un devis émis peut être retouché, une facture
                  émise ne change plus de montant)
   DELETE ?id=…   suppression d'un brouillon (jamais d'un document numéroté) */
import { db, TYPES } from "../lib/db.js";
import { route, json, erreur, lireJSON, UUID, montant, texteCourt } from "../lib/http.js";

const COLONNES_LISTE = `id, type, produit, numero, statut, client, objet, date_doc, total_ttc,
  jsonb_array_length(envois) AS nb_envois, maj_le, emis_le, origine`;

function idDe(request) {
  const id = new URL(request.url).searchParams.get("id");
  return id && UUID.test(id) ? id.toLowerCase() : null;
}

export const GET = route(async (request) => {
  const base = await db();
  const id = idDe(request);
  if (id) {
    const [doc] = await base.query("SELECT * FROM documents WHERE id = $1", [id]);
    return doc ? json(doc) : erreur("Document introuvable.", 404, "INTROUVABLE");
  }
  return json(await base.query(`SELECT ${COLONNES_LISTE} FROM documents ORDER BY maj_le DESC LIMIT 200`));
});

export const PUT = route(async (request) => {
  const id = idDe(request);
  if (!id) return erreur("Identifiant de document invalide.");
  const b = await lireJSON(request);
  if (!TYPES[b.type]) return erreur("Type de document inconnu.");
  if (!b.etat || typeof b.etat !== "object") return erreur("Contenu du document manquant.");

  const base = await db();
  const lignes = await base.query(
    `INSERT INTO documents AS d (id, type, produit, etat, client, objet, date_doc, total_ht, total_ttc)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE SET
       type = EXCLUDED.type, produit = EXCLUDED.produit, etat = EXCLUDED.etat, client = EXCLUDED.client,
       objet = EXCLUDED.objet, date_doc = EXCLUDED.date_doc, total_ht = EXCLUDED.total_ht,
       total_ttc = EXCLUDED.total_ttc, maj_le = now()
     WHERE d.numero IS NULL
        OR (d.type = EXCLUDED.type
            AND (d.type NOT IN ('factAc', 'factSolde', 'facture') OR d.total_ttc = EXCLUDED.total_ttc))
     RETURNING id, numero, statut, maj_le`,
    [id, b.type, texteCourt(b.produit, 20), JSON.stringify(b.etat), texteCourt(b.client), texteCourt(b.objet),
     texteCourt(b.date, 20), montant(b.ht), montant(b.ttc)]);

  if (lignes.length) return json(lignes[0]);
  const [doc] = await base.query("SELECT numero, type, total_ttc FROM documents WHERE id = $1", [id]);
  return erreur("Le document " + (doc && doc.numero) + " est émis : "
    + (doc && doc.type !== b.type ? "son type ne peut plus changer." : "une facture émise ne se modifie pas (avoir + nouvelle facture)."),
    409, "FIGE");
});

export const DELETE = route(async (request) => {
  const id = idDe(request);
  if (!id) return erreur("Identifiant de document invalide.");
  const base = await db();
  const sup = await base.query("DELETE FROM documents WHERE id = $1 AND numero IS NULL RETURNING id", [id]);
  if (sup.length) return json({ ok: true });
  const [doc] = await base.query("SELECT numero FROM documents WHERE id = $1", [id]);
  return doc ? erreur("Un document numéroté (" + doc.numero + ") ne se supprime pas.", 409, "FIGE")
             : json({ ok: true });
});
