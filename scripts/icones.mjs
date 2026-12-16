/* Génère les icônes PWA (public/icons) à partir du logo blanc, sur le
   pétrole de la charte. Nécessite Chrome installé : npm run icones */
import puppeteer from "puppeteer-core";
import { readFileSync, existsSync } from "node:fs";

const CHROMES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome"
].filter(Boolean);
const executablePath = CHROMES.find((c) => existsSync(c));
const logo = "data:image/png;base64," + readFileSync("public/logo-ortzia-blanc.png").toString("base64");

/* zone : part de la largeur occupée par le logo (maskable : zone sûre de 80 %) */
const ICONES = [
  { fichier: "icon-192.png", taille: 192, zone: 0.84, rond: true },
  { fichier: "icon-512.png", taille: 512, zone: 0.84, rond: true },
  { fichier: "icon-maskable-512.png", taille: 512, zone: 0.66, rond: false },
  { fichier: "apple-touch-icon.png", taille: 180, zone: 0.84, rond: false },
  { fichier: "favicon-32.png", taille: 32, zone: 0.92, rond: true }
];

const navigateur = await puppeteer.launch({ executablePath, headless: true });
const page = await navigateur.newPage();
for (const i of ICONES) {
  await page.setViewport({ width: i.taille, height: i.taille, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <div style="width:${i.taille}px;height:${i.taille}px;display:flex;align-items:center;justify-content:center;
      background:linear-gradient(150deg,#2B86A5 0%,#24728D 45%,#1A5266 100%);border-radius:${i.rond ? Math.round(i.taille * 0.22) : 0}px">
      <img src="${logo}" style="width:${Math.round(i.taille * i.zone)}px;height:auto;display:block;margin-top:${Math.round(i.taille * 0.02)}px">
    </div></body></html>`);
  await page.screenshot({ path: "public/icons/" + i.fichier, omitBackground: i.rond });
  console.log("public/icons/" + i.fichier);
}
await navigateur.close();
