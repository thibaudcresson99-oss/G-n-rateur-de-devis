/* /api/emetteur — coordonnées de l'entreprise (SIRET, TVA, adresse, contact),
   partagées entre appareils et reprises sur chaque nouveau document.
   GET : { emetteur: { siret, tvaEm, adrSiege, mailEm, telEm, webEm } | null }
   PUT : { emetteur: { … } } */
import { db } from "../lib/db.js";
import { route, json, erreur, lireJSON, texteCourt } from "../lib/http.js";

const CHAMPS = ["siret", "tvaEm", "adrSiege", "mailEm", "telEm", "webEm"];

/* Anciens noms de champs (version précédente du générateur). */
const ANCIENS = { siret: "siretOrtzi", mailEm: "mailOrtzi" };

export const GET = route(async () => {
  const base = await db();
  const [r] = await base.query("SELECT valeur, maj_le FROM reglages WHERE cle = 'emetteur'");
  if (r) return json({ emetteur: r.valeur, maj_le: r.maj_le });

  /* Pas encore enregistrées : reprises du document le plus récent qui en contient,
     pour ne pas avoir à ressaisir ce qui l'a déjà été. */
  const docs = await base.query(
    `SELECT etat->'champs' AS champs FROM documents
      WHERE etat ? 'champs' ORDER BY maj_le DESC LIMIT 200`);
  for (const { champs } of docs) {
    if (!champs || typeof champs !== "object") continue;
    const e = {};
    for (const c of CHAMPS) {
      const v = champs[c] ?? champs[ANCIENS[c]];
      e[c] = typeof v === "string" ? texteCourt(v.trim()) : "";
    }
    if (CHAMPS.some((c) => e[c])) return json({ emetteur: e, maj_le: null, repris: true });
  }
  return json({ emetteur: null, maj_le: null });
});

export const PUT = route(async (request) => {
  const b = await lireJSON(request, 10_000);
  const e = b && b.emetteur;
  if (!e || typeof e !== "object" || Array.isArray(e)) return erreur("Coordonnées invalides.");
  const propre = {};
  for (const c of CHAMPS) propre[c] = typeof e[c] === "string" ? texteCourt(e[c]) : "";
  const base = await db();
  await base.query(
    `INSERT INTO reglages (cle, valeur) VALUES ('emetteur', $1)
     ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`, [JSON.stringify(propre)]);
  return json({ ok: true });
});
