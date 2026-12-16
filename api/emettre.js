/* POST /api/emettre — attribue le numéro définitif (ou renvoie celui déjà
   attribué) et enregistre l'état émis du document, atomiquement.
   Voir emettre_document() dans lib/db.js. */
import { db, TYPES } from "../lib/db.js";
import { route, json, erreur, lireJSON, UUID, anneeDe, montant, texteCourt } from "../lib/http.js";

export const POST = route(async (request) => {
  const b = await lireJSON(request);
  if (!b.id || !UUID.test(b.id)) return erreur("Identifiant de document invalide.");
  const t = TYPES[b.type];
  if (!t) return erreur("Type de document inconnu.");
  if (!b.etat || typeof b.etat !== "object") return erreur("Contenu du document manquant.");
  const ht = montant(b.ht), ttc = montant(b.ttc);
  if (ht === null || ttc === null) return erreur("Montants invalides.");

  const base = await db();
  try {
    const [r] = await base.query(
      "SELECT * FROM emettre_document($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
      [b.id.toLowerCase(), b.type, texteCourt(b.produit, 20), t.prefix, anneeDe(b.date), JSON.stringify(b.etat),
       texteCourt(b.client), texteCourt(b.objet), texteCourt(b.date, 20), ht, ttc]);
    return json({ numero: r.numero, emis_le: r.emis_le, nouveau: r.nouveau });
  } catch (e) {
    const m = /(TYPE_FIGE|FACTURE_FIGEE): (.*)/.exec(String(e && e.message));
    if (m) return erreur(m[2].charAt(0).toUpperCase() + m[2].slice(1)
      + (m[1] === "FACTURE_FIGEE" ? ". Une facture émise ne se modifie pas : émettre un avoir puis une nouvelle facture." : "."), 409, m[1]);
    throw e;
  }
});
