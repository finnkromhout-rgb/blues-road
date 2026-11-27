// Stuurt een melding naar je telefoon. De app zelf bepaalt de tekst op basis van je voortgang.
import webpush from "web-push";

const { VAPID_PRIVATE, PUSH_SUBSCRIPTIONS, FORCE_SLOT } = process.env;
const VAPID_PUBLIC = "BMwW1sujIxx9I8j2r-HNU3bQL6sGLodMP-GPrO8bRanRyRPVYiccItucoth3T6o4za4j0uYUroBo1hlmVBxzYAI"; // openbaar deel, mag zichtbaar zijn
if( !VAPID_PRIVATE || !PUSH_SUBSCRIPTIONS){ console.log("Nog geen meldingssleutels of telefoon ingesteld; niets te doen."); process.exit(0); }

// Welk moment van de dag is het in Nederland? Alleen rond 12, 18 en 21 uur sturen.
const hour = +new Intl.DateTimeFormat("en-GB", {timeZone: "Europe/Amsterdam", hour: "2-digit", hour12: false}).format(new Date());
const SLOTS = {12: "middag", 13: "middag", 18: "avond", 19: "avond", 21: "laat", 22: "laat"};
const slot = FORCE_SLOT || SLOTS[hour];
if(!slot){ console.log("Geen meldmoment (Amsterdam " + hour + " uur)."); process.exit(0); }

webpush.setVapidDetails("mailto:noreply@example.com", VAPID_PUBLIC, VAPID_PRIVATE);
let subs = JSON.parse(PUSH_SUBSCRIPTIONS); if(!Array.isArray(subs)) subs = [subs];
for(const s of subs){
  try{ const r = await webpush.sendNotification(s, JSON.stringify({slot}), {TTL: 3 * 3600, urgency: "normal"}); console.log("Verstuurd (" + slot + "):", r.statusCode); }
  catch(err){ console.log("Mislukt:", err.statusCode, err.body || err.message); if(err.statusCode === 404 || err.statusCode === 410) console.log("Deze telefoon is afgemeld; zet meldingen opnieuw aan in de app."); }
}
