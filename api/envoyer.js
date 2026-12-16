/* POST /api/envoyer — envoie un document émis par email (Resend), PDF en
   pièce jointe, copie à MAIL_COPIE, réponse adressée à MAIL_COPIE.
   Corps : multipart/form-data
     id, a (destinataire), objet, message (texte brut), envoi (clé
     d'idempotence : un « Réessayer » ne produit jamais de double envoi),
     pdf (fichier). */
import { db, TYPES } from "../lib/db.js";
import { route, json, erreur, UUID, texteCourt } from "../lib/http.js";

const EMAIL = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i;
const PDF_MAX = 4_200_000;   /* sous la limite de 4,5 Mo des fonctions Vercel */

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/* Message en texte brut -> HTML sobre (paragraphes, retours à la ligne). */
function enHTML(message, pied) {
  const paras = message.trim().split(/\n{2,}/).map((p) => '<p style="margin:0 0 14px">' + esc(p).replace(/\n/g, "<br>") + "</p>").join("");
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#EDF1F3;padding:24px 12px">
<div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1D2A30">
<div style="background:#24728D;color:#ffffff;padding:16px 24px;font-size:17px;font-style:italic;letter-spacing:.3px">Ortzia Digital</div>
<div style="padding:24px">${paras}</div>
<div style="border-top:1px solid #DDE4E7;padding:12px 24px;font-size:12px;color:#5E6C72">${esc(pied)}</div>
</div></body></html>`;
}

export const POST = route(async (request) => {
  let f;
  try { f = await request.formData(); } catch { return erreur("Requête illisible (PDF trop lourd ?)."); }
  const id = String(f.get("id") || "").toLowerCase();
  const a = String(f.get("a") || "").trim();
  const objet = texteCourt(String(f.get("objet") || "").replace(/[\r\n]+/g, " ").trim(), 200);
  const message = texteCourt(String(f.get("message") || ""), 10000);
  const envoi = String(f.get("envoi") || "");
  const pdf = f.get("pdf");

  if (!UUID.test(id)) return erreur("Identifiant de document invalide.");
  if (!EMAIL.test(a)) return erreur("Adresse email du destinataire invalide : « " + a + " ».");
  if (!objet) return erreur("L'objet du mail est vide.");
  if (!message.trim()) return erreur("Le message est vide.");
  if (!pdf || typeof pdf === "string") return erreur("PDF manquant.");
  if (pdf.size > PDF_MAX) return erreur("PDF trop lourd pour l'envoi (" + (pdf.size / 1e6).toFixed(1) + " Mo).", 413);
  const octets = Buffer.from(await pdf.arrayBuffer());
  if (octets.subarray(0, 5).toString("latin1") !== "%PDF-") return erreur("Le fichier joint n'est pas un PDF.");

  const base = await db();
  const [doc] = await base.query("SELECT numero, type FROM documents WHERE id = $1", [id]);
  if (!doc) return erreur("Document introuvable : il doit être émis avant l'envoi.", 404);
  if (!doc.numero) return erreur("Document non émis : aucun numéro attribué.", 409);

  const nomFichier = (TYPES[doc.type].label + " " + doc.numero).normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^0-9A-Za-z]+/g, "-").replace(/^-+|-+$/g, "") + ".pdf";
  const expediteur = process.env.MAIL_EXPEDITEUR || "Ortzia Digital <devis@ortzia.fr>";
  const copie = (process.env.MAIL_COPIE || "").trim();
  const pied = "Ortzia Digital — pour nous répondre, répondez simplement à ce message.";

  const courriel = {
    from: expediteur,
    to: [a],
    subject: objet,
    text: message.trim() + "\n\n--\n" + pied,
    html: enHTML(message, pied),
    attachments: [{ filename: nomFichier, content: octets.toString("base64") }]
  };
  if (copie) {
    courriel.reply_to = copie;
    if (copie.toLowerCase() !== a.toLowerCase()) courriel.cc = [copie];
  }

  let resendId;
  const cle = process.env.RESEND_API_KEY;
  if (!cle) {
    if (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") {
      return erreur("Envoi d'email non configuré (RESEND_API_KEY manquante).", 500, "CONFIG");
    }
    /* Développement local : l'email n'est pas envoyé, il est écrit dans .dev-mails/ */
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(".dev-mails", { recursive: true });
    const pfx = ".dev-mails/" + Date.now() + "-" + doc.numero;
    writeFileSync(pfx + ".json", JSON.stringify({ ...courriel, attachments: [{ filename: nomFichier, taille: octets.length }] }, null, 2));
    writeFileSync(pfx + ".pdf", octets);
    resendId = "simulation-locale";
  } else {
    const entetes = { authorization: "Bearer " + cle, "content-type": "application/json" };
    if (/^[\w-]{8,64}$/.test(envoi)) entetes["idempotency-key"] = "envoi-" + envoi;
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: entetes, body: JSON.stringify(courriel) });
    const rep = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("Resend", r.status, rep);
      return erreur("Le service d'envoi a refusé le message : " + (rep.message || "erreur " + r.status) + ".", 502, "RESEND");
    }
    resendId = rep.id;
  }

  const le = new Date().toISOString();
  await base.query(
    "UPDATE documents SET envois = envois || $2::jsonb WHERE id = $1",
    [id, JSON.stringify([{ a, cc: copie || null, objet, le, resend: resendId }])]);

  return json({ ok: true, numero: doc.numero, a, cc: courriel.cc ? copie : null, le, simulation: !cle });
});
