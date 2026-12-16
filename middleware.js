/* =====================================================================
   PROTECTION D'ACCÈS (Vercel Routing Middleware)
   Toute requête — pages, fichiers, /api — exige une session valide,
   sauf la page de connexion et ce dont l'écran d'accueil du téléphone a
   besoin sans cookie (manifest, icônes, robots.txt). Ces fichiers publics
   ne contiennent aucune donnée.
   Sans session : les pages redirigent vers /connexion, l'API répond 401.
   ===================================================================== */
import { next } from "@vercel/functions";
import { sessionValide } from "./lib/session.js";

export const config = { matcher: "/:chemin*" };

const PUBLICS = new Set([
  "/connexion", "/connexion.html", "/api/connexion",
  "/manifest.webmanifest", "/robots.txt", "/favicon.ico"
]);

export function estPublic(chemin) {
  return PUBLICS.has(chemin) || chemin.startsWith("/icons/");
}

export default async function middleware(request) {
  const url = new URL(request.url);
  if (estPublic(url.pathname)) return next();
  if (await sessionValide(request)) return next();

  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ erreur: "Session expirée : reconnectez-vous.", code: "SESSION" }), {
      status: 401, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }
  const suite = url.pathname + url.search;
  return Response.redirect(new URL("/connexion" + (suite !== "/" ? "?suite=" + encodeURIComponent(suite) : ""), url), 303);
}
