/* Petits utilitaires communs aux fonctions /api. */
import { sessionValide } from "./session.js";

export function json(donnees, statut = 200, entetes = {}) {
  return new Response(JSON.stringify(donnees), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...entetes }
  });
}

export function erreur(message, statut = 400, code) {
  return json({ erreur: message, code: code || undefined }, statut);
}

/* Toute route (sauf la connexion) passe par ici, en plus du middleware :
   session valide, et pour les écritures, requête venant du site lui-même. */
export async function proteger(request) {
  if (!(await sessionValide(request))) return erreur("Session expirée : reconnectez-vous.", 401, "SESSION");
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origine = request.headers.get("origin");
    if (origine && origine !== new URL(request.url).origin) return erreur("Origine refusée.", 403);
  }
  return null;
}

/* Enveloppe : protection + erreurs inattendues rendues en JSON lisible. */
export function route(gestionnaire) {
  return async (request) => {
    try {
      const refus = await proteger(request);
      if (refus) return refus;
      return await gestionnaire(request);
    } catch (e) {
      console.error(e);
      const msg = String(e && e.message || e);
      if (/DATABASE_URL|connect|fetch failed|ECONN/i.test(msg)) return erreur("Base de données injoignable. Réessayez dans un instant.", 503, "BASE");
      return erreur("Erreur serveur : " + msg, 500);
    }
  };
}

export async function lireJSON(request, max = 1_000_000) {
  const texte = await request.text();
  if (texte.length > max) throw new Error("Requête trop volumineuse.");
  try { return JSON.parse(texte || "{}"); } catch { throw new Error("JSON invalide."); }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* « jj/mm/aaaa » -> année ; à défaut, l'année en cours à Paris. */
export function anneeDe(date) {
  const m = /^\s*\d{1,2}[\/.\-]\d{1,2}[\/.\-](\d{2,4})\s*$/.exec(date || "");
  if (m) { let a = Number(m[1]); if (a < 100) a += 2000; if (a >= 2000 && a < 2100) return a; }
  return Number(new Intl.DateTimeFormat("fr-FR", { year: "numeric", timeZone: "Europe/Paris" }).format(new Date()));
}

export function montant(x) {
  const n = Math.round(Number(x) * 100) / 100;
  return Number.isFinite(n) ? n : null;
}

export function texteCourt(s, max = 300) {
  return String(s == null ? "" : s).slice(0, max);
}

export function cgvValides(c) {
  return Array.isArray(c) && c.length > 0 && c.length <= 60
    && c.every((a) => Array.isArray(a) && a.length >= 2 && typeof a[0] === "string" && typeof a[1] === "string"
                      && a[0].length <= 300 && a[1].length <= 20000);
}
