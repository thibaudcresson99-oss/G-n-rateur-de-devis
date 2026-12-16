/* =====================================================================
   SESSION — cookie signé (HMAC-SHA256), valable 30 jours.
   Utilisé par middleware.js et par chaque fonction /api (double
   vérification). Uniquement Web Crypto : fonctionne en Edge comme en
   Node.js.

   La clé de signature mêle SESSION_SECRET, AUTH_USER et AUTH_PASSWORD :
   changer le mot de passe (ou le secret) déconnecte tous les appareils.
   ===================================================================== */

export const COOKIE = "ortzia_session";
export const DUREE_S = 30 * 24 * 3600;   /* 30 jours */

const enc = new TextEncoder();

function config() {
  const secret = process.env.SESSION_SECRET || "";
  const user = process.env.AUTH_USER || "";
  const pass = process.env.AUTH_PASSWORD || "";
  if (secret.length < 32 || !user || !pass) return null;   /* mal configuré : personne n'entre */
  return { secret, user, pass };
}

async function hmac(cle, message) {
  const k = await crypto.subtle.importKey("raw", enc.encode(cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

function b64url(octets) {
  let s = "";
  for (const o of octets) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* Comparaison en temps constant : on compare des empreintes de même taille. */
async function egal(a, b) {
  const sel = "comparaison";
  const [ha, hb] = await Promise.all([hmac(sel, String(a)), hmac(sel, String(b))]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

function cleSignature(c) { return c.secret + "\u0000" + c.user + "\u0000" + c.pass; }

/* Vérifie identifiant + mot de passe (les deux comparés, toujours). */
export async function identifiantsValides(user, pass) {
  const c = config();
  if (!c) return false;
  const [u, p] = await Promise.all([egal(user, c.user), egal(pass, c.pass)]);
  return u && p;
}

export async function creerJeton() {
  const c = config();
  if (!c) throw new Error("Authentification non configurée (AUTH_USER, AUTH_PASSWORD, SESSION_SECRET).");
  const exp = Math.floor(Date.now() / 1000) + DUREE_S;
  const corps = "v1." + exp;
  return corps + "." + b64url(await hmac(cleSignature(c), corps));
}

export async function jetonValide(jeton) {
  const c = config();
  if (!c || !jeton) return false;
  const m = /^v1\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(jeton);
  if (!m) return false;
  if (Number(m[1]) < Date.now() / 1000) return false;
  const attendu = b64url(await hmac(cleSignature(c), "v1." + m[1]));
  return egal(m[2], attendu);
}

export function lireCookie(request, nom = COOKIE) {
  const brut = request.headers.get("cookie") || "";
  for (const part of brut.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === nom) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export async function sessionValide(request) {
  return jetonValide(lireCookie(request));
}

/* Secure dès que la requête arrive en https (toujours le cas sur Vercel).
   En http (serveur local, y compris depuis un téléphone sur le réseau),
   Safari refuserait un cookie Secure : on l'omet. */
function enHttps(request) {
  if (new URL(request.url).protocol === "https:") return true;
  return (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim() === "https";
}

export function cookieSession(jeton, request) {
  return COOKIE + "=" + jeton + "; Path=/; Max-Age=" + DUREE_S + "; HttpOnly; SameSite=Lax"
       + (enHttps(request) ? "; Secure" : "");
}

export function cookieEfface(request) {
  return COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" + (enHttps(request) ? "; Secure" : "");
}
