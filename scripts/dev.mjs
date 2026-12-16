/* =====================================================================
   SERVEUR DE DÉVELOPPEMENT LOCAL — npm run dev
   Reproduit Vercel : middleware.js, fonctions /api/*.js, fichiers de
   public/ (URLs sans .html). Variables lues dans .env.local.
   Sans DATABASE_URL : base PGlite en mémoire (vidée à l'arrêt).
   Sans RESEND_API_KEY : les emails sont écrits dans .dev-mails/.
   ===================================================================== */
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";

const RACINE = resolve(import.meta.dirname, "..");
const PUBLIC = resolve(RACINE, "public");

/* .env.local (format KEY=valeur, guillemets facultatifs) */
const fichierEnv = resolve(RACINE, ".env.local");
if (existsSync(fichierEnv)) {
  for (const ligne of readFileSync(fichierEnv, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(ligne);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
process.chdir(RACINE);

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml"
};

function fichierStatique(chemin) {
  let p = decodeURIComponent(chemin);
  if (p.endsWith("/")) p += "index.html";
  const candidats = [resolve(PUBLIC, "." + p), resolve(PUBLIC, "." + p + ".html")];
  for (const c of candidats) {
    if ((c === PUBLIC || c.startsWith(PUBLIC + sep)) && existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

const middleware = (await import(pathToFileURL(resolve(RACINE, "middleware.js")).href)).default;
const modules = {};

async function traiter(req) {
  const port = server.address().port;
  const url = new URL(req.url, "http://localhost:" + port);
  const morceaux = [];
  for await (const m of req) morceaux.push(m);
  const corps = morceaux.length ? Buffer.concat(morceaux) : undefined;
  const request = new Request(url, {
    method: req.method, headers: req.headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : corps
  });

  const mw = await middleware(request.clone());
  if (mw && !mw.headers.get("x-middleware-next")) return mw;

  if (url.pathname.startsWith("/api/")) {
    const nom = url.pathname.slice(5);
    if (!/^[a-z-]+$/.test(nom) || !existsSync(resolve(RACINE, "api", nom + ".js"))) return new Response("Introuvable", { status: 404 });
    modules[nom] ||= await import(pathToFileURL(resolve(RACINE, "api", nom + ".js")).href);
    const h = modules[nom][req.method];
    return h ? h(request) : new Response("Méthode non autorisée", { status: 405 });
  }

  /* Une URL en .html redirige vers l'URL propre, comme cleanUrls sur Vercel. */
  if (url.pathname.endsWith(".html")) return Response.redirect(new URL(url.pathname.replace(/(index)?\.html$/, ""), url), 308);
  const f = fichierStatique(url.pathname);
  if (!f) return new Response("Introuvable", { status: 404 });
  return new Response(readFileSync(f), { headers: { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-cache" } });
}

const server = http.createServer(async (req, res) => {
  let r;
  try { r = await traiter(req); }
  catch (e) { console.error(e); r = new Response("Erreur : " + e.message, { status: 500 }); }
  const entetes = {};
  r.headers.forEach((v, k) => { if (k !== "set-cookie") entetes[k] = v; });
  const cookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (cookies.length) entetes["set-cookie"] = cookies;
  res.writeHead(r.status, entetes);
  res.end(r.body ? Buffer.from(await r.arrayBuffer()) : undefined);
  if (process.env.DEV_LOG) console.log(req.method, req.url, r.status);
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => {
  console.log("Générateur Ortzia : http://localhost:" + server.address().port);
  console.log("Base : " + (process.env.DATABASE_URL ? "Neon (DATABASE_URL)" : "PGlite en mémoire")
            + " · Emails : " + (process.env.RESEND_API_KEY ? "Resend (envoi réel !)" : "simulés dans .dev-mails/"));
  if (!process.env.AUTH_USER) console.log("⚠ AUTH_USER / AUTH_PASSWORD / SESSION_SECRET absents : copiez .env.example en .env.local");
});

export { server };
