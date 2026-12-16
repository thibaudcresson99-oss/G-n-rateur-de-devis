/* Tests de la numérotation et des règles d'émission (base PGlite en
   mémoire, fonctions /api appelées directement) : npm test */
import { test, before } from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_USER = "test";
process.env.AUTH_PASSWORD = "mot-de-passe-de-test";
process.env.SESSION_SECRET = "secret-de-test-0123456789abcdefghijklmnop";
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL;

const { creerJeton } = await import("../lib/session.js");
const emettre = await import("../api/emettre.js");
const documents = await import("../api/documents.js");
const importer = await import("../api/import.js");
const middleware = (await import("../middleware.js")).default;

let cookie;
before(async () => { cookie = "ortzia_session=" + (await creerJeton()); });

function req(methode, chemin, corps, avecSession = true) {
  return new Request("http://localhost" + chemin, {
    method: methode,
    headers: { "content-type": "application/json", ...(avecSession ? { cookie } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps)
  });
}
async function emission(id, type, date = "16/12/2026", ttc = 120) {
  const r = await emettre.POST(req("POST", "/api/emettre", { id, type, produit: "site", etat: {}, date, ht: ttc / 1.2, ttc }));
  return { statut: r.status, ...(await r.json()) };
}

test("sans session : API refusée, pages redirigées vers /connexion", async () => {
  assert.equal((await emettre.POST(req("POST", "/api/emettre", {}, false))).status, 401);
  assert.equal((await middleware(req("GET", "/api/documents", undefined, false))).status, 401);
  const r = await middleware(req("GET", "/", undefined, false));
  assert.equal(r.status, 303);
  assert.match(r.headers.get("location"), /\/connexion$/);
  assert.equal((await middleware(req("GET", "/connexion", undefined, false))).headers.get("x-middleware-next"), "1");
});

test("émissions simultanées : numéros uniques et continus", async () => {
  const res = await Promise.all(Array.from({ length: 30 }, () => emission(crypto.randomUUID(), "devis")));
  const nums = res.map((r) => r.numero).sort();
  assert.equal(new Set(nums).size, 30);
  assert.deepEqual(nums, Array.from({ length: 30 }, (_, i) => "DEV-2026-" + String(i + 1).padStart(3, "0")));
});

test("ré-émission : même numéro, aucun numéro consommé", async () => {
  const id = crypto.randomUUID();
  const a = await emission(id, "bon"), b = await emission(id, "bon"), c = await emission(crypto.randomUUID(), "bon");
  assert.equal(a.numero, b.numero);
  assert.equal(b.nouveau, false);
  assert.equal(Number(c.numero.slice(-3)), Number(a.numero.slice(-3)) + 1);
});

test("facture émise : montant et type figés, suppression refusée", async () => {
  const id = crypto.randomUUID();
  assert.equal((await emission(id, "facture", "16/12/2026", 120)).statut, 200);
  assert.equal((await emission(id, "facture", "16/12/2026", 240)).code, "FACTURE_FIGEE");
  assert.equal((await emission(id, "devis", "16/12/2026", 120)).code, "TYPE_FIGE");
  const put = await documents.PUT(req("PUT", "/api/documents?id=" + id, { type: "facture", etat: {}, ttc: 1 }));
  assert.equal(put.status, 409);
  assert.equal((await documents.DELETE(req("DELETE", "/api/documents?id=" + id))).status, 409);
});

test("compteurs par année : retour à 001 en 2027", async () => {
  assert.equal((await emission(crypto.randomUUID(), "factAc", "05/01/2027")).numero, "FA-2027-001");
});

test("import de l'ancien registre : compteurs remontés, idempotent", async () => {
  const fichier = { format: "ortzia-export", exporteLe: "2026-12-01T00:00:00Z",
    registre: [{ num: "FS-2026-007", type: "factSolde", date: "01/12/2026", ttc: 50, le: "2026-12-01T10:00:00Z" }],
    cgv: null, brouillon: { champs: { cNom: "Client" }, docType: "devis" } };
  const r1 = await (await importer.POST(req("POST", "/api/import", fichier))).json();
  const r2 = await (await importer.POST(req("POST", "/api/import", fichier))).json();
  assert.equal(r1.factures, 1); assert.ok(r1.brouillon);
  assert.equal(r2.factures, 0); assert.equal(r2.brouillon, null);
  assert.equal((await emission(crypto.randomUUID(), "factSolde")).numero, "FS-2026-008");
});
