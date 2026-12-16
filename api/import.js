/* POST /api/import — reprise, une seule fois, du fichier « Exporter mes
   données » de l'ancienne version (localStorage du PC).
   - registre : factures inscrites comme documents émis (origine « import »),
     et compteurs remontés au plus haut numéro importé de chaque série ;
   - cgv : CGV personnalisées ;
   - brouillon : document en cours, repris comme nouveau brouillon (sans
     son ancien numéro saisi à la main).
   Idempotent : un numéro déjà présent n'est pas réimporté. */
import { db, TYPES, estFacture } from "../lib/db.js";
import { route, json, erreur, lireJSON, montant, texteCourt, cgvValides } from "../lib/http.js";

const NUMERO = /^(DEV|BC|FA|FS|FAC)-(\d{4})-(\d+)$/;

export const POST = route(async (request) => {
  const d = await lireJSON(request, 5_000_000);
  if (!d || d.format !== "ortzia-export") return erreur("Ce fichier n'est pas un export du générateur Ortzia.");

  const registre = Array.isArray(d.registre) ? d.registre : [];
  const factures = registre.filter((e) => e && typeof e.num === "string" && e.num.trim() && estFacture(e.type));
  const base = await db();

  /* Numéros déjà présents : pour le compte rendu (l'insertion les ignore de toute façon). */
  const existants = new Set((await base.query("SELECT numero FROM documents WHERE numero IS NOT NULL")).map((r) => r.numero));
  const instructions = [];
  let importees = 0;

  for (const e of factures) {
    const num = e.num.trim();
    if (existants.has(num)) continue;
    existants.add(num);
    importees++;
    const le = e.le && !isNaN(Date.parse(e.le)) ? e.le : new Date().toISOString();
    instructions.push([
      `INSERT INTO documents (id, type, numero, statut, date_doc, total_ttc, origine, emis_le, cree_le, maj_le)
       VALUES (gen_random_uuid(), $1, $2, 'emis', $3, $4, 'import', $5, $5, $5)
       ON CONFLICT (numero) DO NOTHING`,
      [e.type, num, texteCourt(e.date, 20), montant(e.ttc), le]]);
    const m = NUMERO.exec(num);
    if (m) instructions.push([
      `INSERT INTO compteurs AS c (serie, annee, dernier) VALUES ($1, $2, $3)
       ON CONFLICT (serie, annee) DO UPDATE SET dernier = GREATEST(c.dernier, EXCLUDED.dernier)`,
      [m[1], Number(m[2]), Number(m[3])]]);
  }

  let cgv = false;
  if (d.cgv != null) {
    if (!cgvValides(d.cgv)) return erreur("Les CGV du fichier sont illisibles.");
    instructions.push([
      `INSERT INTO reglages (cle, valeur) VALUES ('cgv', $1)
       ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`,
      [JSON.stringify(d.cgv.map((a) => [a[0], a[1]]))]]);
    cgv = true;
  }

  /* Un même fichier (même date d'export) ne reprend son brouillon qu'une fois. */
  const marque = texteCourt(d.exporteLe, 40);
  const [dejaFait] = await base.query("SELECT 1 FROM reglages WHERE cle = $1", ["import:" + marque]);
  let brouillon = null;
  const b = d.brouillon;
  if (!dejaFait && b && typeof b === "object" && b.champs && typeof b.champs === "object") {
    const etat = JSON.parse(JSON.stringify(b));
    etat.champs.numero = "";
    delete etat.docId; delete etat.numero; delete etat.statut;
    const type = TYPES[etat.docType] ? etat.docType : "devis";
    brouillon = crypto.randomUUID();
    etat.docId = brouillon;
    instructions.push([
      `INSERT INTO documents (id, type, produit, etat, client, objet, date_doc, origine)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'import')`,
      [brouillon, type, texteCourt(etat.produit || "site", 20), JSON.stringify(etat),
       texteCourt(etat.champs.cNom), texteCourt(etat.champs.objet), texteCourt(etat.champs.date, 20)]]);
  }

  instructions.push([
    `INSERT INTO reglages (cle, valeur) VALUES ($1, $2) ON CONFLICT (cle) DO NOTHING`,
    ["import:" + marque, JSON.stringify({ le: new Date().toISOString(), factures: importees })]]);
  await base.transaction(instructions);
  return json({ factures: importees, dejaPresentes: factures.length - importees, cgv, brouillon, dejaImporte: !!dejaFait });
});
