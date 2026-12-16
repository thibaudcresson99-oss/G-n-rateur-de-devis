/* /api/cgv — CGV personnalisées, partagées entre appareils.
   GET : { cgv: [[titre, texte], …] } ou { cgv: null } (= modèle cgv.js)
   PUT : { cgv: [[titre, texte], …] }      DELETE : retour au modèle */
import { db } from "../lib/db.js";
import { route, json, erreur, lireJSON, cgvValides } from "../lib/http.js";

export const GET = route(async () => {
  const base = await db();
  const [r] = await base.query("SELECT valeur, maj_le FROM reglages WHERE cle = 'cgv'");
  return json({ cgv: r ? r.valeur : null, maj_le: r ? r.maj_le : null });
});

export const PUT = route(async (request) => {
  const b = await lireJSON(request);
  if (!cgvValides(b.cgv)) return erreur("CGV invalides.");
  const cgv = b.cgv.map((a) => [a[0], a[1]]);
  const base = await db();
  await base.query(
    `INSERT INTO reglages (cle, valeur) VALUES ('cgv', $1)
     ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`, [JSON.stringify(cgv)]);
  return json({ ok: true });
});

export const DELETE = route(async () => {
  const base = await db();
  await base.query("DELETE FROM reglages WHERE cle = 'cgv'");
  return json({ ok: true });
});
