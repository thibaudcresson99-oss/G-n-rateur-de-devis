/* GET /api/registre — factures émises, pour le contrôle de conformité
   (chronologie, facture déjà émise). Même forme que l'ancien registre local. */
import { db } from "../lib/db.js";
import { route, json } from "../lib/http.js";

export const GET = route(async () => {
  const base = await db();
  const lignes = await base.query(
    `SELECT numero AS num, type, date_doc AS date, total_ttc AS ttc, emis_le AS le
       FROM documents
      WHERE numero IS NOT NULL AND type IN ('factAc', 'factSolde', 'facture')
      ORDER BY emis_le`);
  return json(lignes.map((l) => ({ ...l, ttc: l.ttc === null ? null : Number(l.ttc) })));
});
