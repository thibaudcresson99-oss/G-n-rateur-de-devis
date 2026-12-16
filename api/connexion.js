/* POST /api/connexion — formulaire de la page /connexion.
   Seule route accessible sans session (avec la page de connexion). */
import { identifiantsValides, creerJeton, cookieSession } from "../lib/session.js";

function suiteSure(s) {
  s = String(s || "/");
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/";
}

function rediriger(url, entetes = {}) {
  return new Response(null, { status: 303, headers: { location: url, "cache-control": "no-store", ...entetes } });
}

export async function POST(request) {
  let f;
  try { f = await request.formData(); } catch { return rediriger("/connexion?erreur=1"); }
  const suite = suiteSure(f.get("suite"));
  const ok = await identifiantsValides(String(f.get("identifiant") || "").trim(), String(f.get("motdepasse") || ""));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 1000));   /* freine les essais en rafale */
    return rediriger("/connexion?erreur=1&suite=" + encodeURIComponent(suite));
  }
  return rediriger(suite, { "set-cookie": cookieSession(await creerJeton(), request) });
}
