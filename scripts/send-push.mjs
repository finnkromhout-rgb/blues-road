// Stuurt een melding naar je telefoon. De app zelf bepaalt de tekst op basis van je voortgang.
// Draait elke 15 minuten; per moment (middag, avond, laat) gaat er hooguit één melding per dag uit.
import webpush from "web-push";
import fs from "fs";

const { VAPID_PRIVATE, PUSH_SUBSCRIPTIONS, FORCE_SLOT } = process.env;
const VAPID_PUBLIC = "BMwW1sujIxx9I8j2r-HNU3bQL6sGLodMP-GPrO8bRanRyRPVYiccItucoth3T6o4za4j0uYUroBo1hlmVBxzYAI"; // openbaar deel, mag zichtbaar zijn
if(!VAPID_PRIVATE || !PUSH_SUBSCRIPTIONS){ console.log("Nog geen meldingssleutel of telefoon ingesteld; niets te doen."); process.exit(0); }

const now = new Date();
const part = t => new Intl.DateTimeFormat("en-GB", {timeZone: "Europe/Amsterdam", [t]: t === "year" ? "numeric" : "2-digit", hour12: false}).format(now);
const date = new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit"}).format(now);
const mins = (+part("hour")) * 60 + (+part("minute"));

// Vensters: vanaf het meldmoment tot ruim een uur later (GitHub start geplande taken soms te laat).
const WINDOWS = [["middag", 12*60+45, 14*60+30], ["avond", 18*60+45, 20*60+30], ["laat", 21*60+45, 23*60+15]];
const found = WINDOWS.find(([, a, b]) => mins >= a && mins <= b);
const slot = FORCE_SLOT || (found && found[0]);
if(!slot){ console.log("Geen meldmoment nu (Amsterdam " + part("hour") + ":" + part("minute") + ")."); process.exit(0); }

const LOG = ".meldingen/verstuurd.json";
let log = {}; try{ log = JSON.parse(fs.readFileSync(LOG, "utf8")); }catch(e){}
if(!FORCE_SLOT && log[date + ":" + slot]){ console.log("Melding '" + slot + "' van " + date + " is al verstuurd."); process.exit(0); }

webpush.setVapidDetails("mailto:noreply@example.com", VAPID_PUBLIC, VAPID_PRIVATE);
let subs = JSON.parse(PUSH_SUBSCRIPTIONS); if(!Array.isArray(subs)) subs = [subs];
let ok = false;
for(const s of subs){
  try{ const r = await webpush.sendNotification(s, JSON.stringify({slot}), {TTL: 3 * 3600, urgency: "normal"}); console.log("Verstuurd (" + slot + "):", r.statusCode); ok = true; }
  catch(err){ console.log("Mislukt:", err.statusCode, err.body || err.message); if(err.statusCode === 404 || err.statusCode === 410) console.log("Deze telefoon is afgemeld; zet meldingen opnieuw aan in de app."); }
}
if(ok && !FORCE_SLOT){
  log[date + ":" + slot] = now.toISOString();
  const keep = Object.keys(log).sort().slice(-60); log = Object.fromEntries(keep.map(k => [k, log[k]]));
  fs.writeFileSync(LOG, JSON.stringify(log, null, 1) + "\n");
}
