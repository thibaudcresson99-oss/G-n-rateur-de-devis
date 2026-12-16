/* POST /api/deconnexion — efface le cookie de session de cet appareil. */
import { cookieEfface } from "../lib/session.js";

export async function POST(request) {
  return new Response(null, {
    status: 303,
    headers: { location: "/connexion", "set-cookie": cookieEfface(request), "cache-control": "no-store" }
  });
}
