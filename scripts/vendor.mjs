/* Copie les bibliothèques PDF dans public/vendor : servies par le site
   lui-même (pas de CDN), donc disponibles derrière la page de connexion
   et sans dépendre d'un tiers sur le téléphone. Versions figées dans
   package.json (html2canvas 1.4.1, jspdf 2.5.1 : celles du CDN d'origine). */
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/html2canvas/dist/html2canvas.min.js", "public/vendor/html2canvas.min.js");
copyFileSync("node_modules/jspdf/dist/jspdf.umd.min.js", "public/vendor/jspdf.umd.min.js");
console.log("public/vendor à jour");
