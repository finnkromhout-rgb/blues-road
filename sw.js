/* Blues Road service worker: offline, updates en meldingen. */
const VERSION = "br-135";
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/badge-96.png", "./icons/bo-192.png", "./icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Pagina zelf: eerst het netwerk (zodat updates direct binnenkomen), anders de opgeslagen versie.
// Overige bestanden (iconen, lettertypes): eerst uit de cache, op de achtergrond verversen.
self.addEventListener("fetch", e => {
  const req = e.request;
  if(req.method !== "GET") return;
  const url = new URL(req.url);
  const isPage = req.mode === "navigate" || (url.origin === location.origin && /\/(index\.html)?$/.test(url.pathname));
  if(isPage){
    e.respondWith(fetch(req, {cache: "no-store"}).then(res => {
      const copy = res.clone(); caches.open(VERSION).then(c => c.put("./index.html", copy)); return res;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  if(url.origin !== location.origin && !/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return;
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => { if(res && (res.ok || res.type === "opaque")){ const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; }).catch(() => hit);
    return hit || net;
  }));
});

/* ---------- voortgang lezen (zelfde opslag als de app) ---------- */
function readState(){
  return new Promise(resolve => {
    try{
      const open = indexedDB.open("bluesroad", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("kv");
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        try{
          const tx = open.result.transaction("kv", "readonly"), g = tx.objectStore("kv").get("state");
          g.onsuccess = () => resolve(g.result || null); g.onerror = () => resolve(null);
        }catch(err){ resolve(null); }
      };
    }catch(err){ resolve(null); }
  });
}
const pad = n => String(n).padStart(2, "0");
function amsDate(d){
  const p = new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit"}).format(d);
  return p; // JJJJ-MM-DD
}
const XPW = {day: 10, ear: 20, iv: 50, step: 100};
function xpByDay(state){
  const m = {}; const add = (d, n) => { m[d] = (m[d] || 0) + n; };
  const done = (state && state.done) || {};
  for(const k in done){ const r = done[k]; if(!r || !r.on) continue;
    if(k.startsWith("day:")) add(k.split(":")[1], XPW.day);
    else if(k.startsWith("xpx:")) add(k.slice(4), r.v || 0);
    else if(k.startsWith("tr:")) add(amsDate(new Date(r.t)), 30);
    else if(k.startsWith("trp:")) add(k.split(":")[2], 10);
    else if(/^o[bs]\d+$/.test(k)) add(amsDate(new Date(r.t)), XPW.ear);
    else if(/^lv\d$/.test(k)) add(amsDate(new Date(r.t)), XPW.iv);
    else if(/^([a-f]\d|[jkx]\d+)$/.test(k)) add(amsDate(new Date(r.t)), XPW.step);
  }
  return m;
}
function streak(m){
  let d = new Date(), n = 0; if(!m[amsDate(d)]) d = new Date(d.getTime() - 86400000);
  while(m[amsDate(d)] && n < 2000){ n++; d = new Date(d.getTime() - 86400000); }
  return n;
}
const pick = a => a[Math.floor(Math.random() * a.length)];

function composeJ(slot, state){
  const m = xpByDay(state), now = new Date(), td = m[amsDate(now)] || 0;
  const wd = (now.getDay()+6)%7, mon = new Date(now.getTime() - wd*86400000);
  let dw = 0; for(let i=0;i<=wd;i++){ if(m[amsDate(new Date(mon.getTime()+i*86400000))]) dw++; }
  let need = 5; try{ const st = new Date(state.start+"T12:00:00"); const sw = (st.getDay()+6)%7, smon = new Date(st.getTime() - sw*86400000); if(amsDate(smon)===amsDate(mon)) need = Math.min(5, 7-sw); }catch(e){}
  const left = Math.max(0, need-dw), daysLeft = 7-wd;
  if(td >= 30) return {title:"Bo: lekker gespeeld 🎸", body: dw>=need ? "Je weekdoel is binnen. Alles wat je nu nog speelt is bonus." : "Dag "+dw+" van de "+need+" deze week zit erin."};
  if(td > 0) return {title:"Bo: nog even doorspelen?", body:"Nog een minuutje akkoordwissels of je nummer één keer helemaal, dan zit je dag erop."};
  if(dw >= need) return {title:"Bo: weekdoel al binnen 🎉", body:"Je hebt deze week al "+dw+" dagen gespeeld. Vandaag is bonus, maar je vingers vinden het vast leuk."};
  if(left >= daysLeft) return {title:"Bo: vandaag telt, maat", body:"Je hebt nog "+left+" dag"+(left===1?"":"en")+" nodig voor je weekdoel en er zijn er nog "+daysLeft+". Tien minuten is genoeg."};
  if(slot === "middag") return {title:"Bo: 20 minuutjes gitaar? 🎸", body:"Begin met één minuut akkoordwissels. Daarna je nummer van de week."};
  if(slot === "laat") return {title:"Bo: nog 5 minuten?", body:"Twee minuten akkoordwissels tellen al mee voor je week. Deze week: "+dw+" van de "+need+"."};
  return {title:"Bo: tijd voor je nummer", body:"Deze week: "+dw+" van de "+need+" dagen. Pak je gitaar, 20 minuten is genoeg."};
}
function composeB(slot, state){
  const m = xpByDay(state), td = m[amsDate(new Date())] || 0, st = streak(m);
  if(td >= 30) return {title:"Bo: lekker gespeeld 🎸", body:"Je dag zit erop. Nog een filmpje opnemen? Dan hoor je later hoeveel je gegroeid bent."};
  if(td > 0) return {title:"Bo: nog even jammen?", body:"Zet de backing track aan en improviseer met wat je vandaag leerde."};
  if(st > 0) return {title:"Bo: "+st+(st===1?" dag":" dagen")+" op rij", body:"Backing track aan, gitaar erbij. Houd die reeks vast."};
  return {title:"Bo: tijd om te jammen 🎸", body:"Druk op start bij de backing track en speel. Daarna je les."};
}
function compose(slot, state){
  if(state && state.profile === "jozef") return composeJ(slot, state);
  if(state && state.profile === "bram") return composeB(slot, state);
  const m = xpByDay(state), td = m[amsDate(new Date())] || 0, st = streak(m);
  // Dagdoel groeit met de reeks tot gisteren: 50 + 2 per dag, max 100 (zelfde als in de app).
  let before = 0, d = new Date(Date.now() - 86400000); while(m[amsDate(d)] && before < 2000){ before++; d = new Date(d.getTime() - 86400000); }
  const GOAL = Math.min(100, 50 + 2 * before);
  const dagen = n => n + (n === 1 ? " dag" : " dagen");
  // Bo, je coach: een oude bluesman, warm en een tikje droog.
  const today = amsDate(new Date()), blocks = ["ear","iv","fret","tech"].filter(k => { const r = (state.done||{})["day:"+today+":"+k]; return r && r.on; }), guitar = blocks.some(k => k!=="iv");
  // Inhalen: blokken die je 2+ dagen oversloeg terwijl je wel oefende (zelfde regel als in de app)
  { const D = state.done||{}, has = (d,k) => { const r = D["day:"+d+":"+k]; return r && r.on; }, gap = k => { for(let n=1;n<=14;n++){ if(has(amsDate(new Date(Date.now()-n*86400000)), k)) return n-1; } return 14; };
    const K = ["ear","iv","fret","tech"], NM = {ear:"1 (Oor)", iv:"2 (Intervallen)", fret:"3 (Hals)", tech:"4 (Les)"}, g = {}; K.forEach(k => g[k] = gap(k));
    const need = Math.min(...K.map(k => g[k])) === 0 ? K.filter(k => g[k] >= 2 && !blocks.includes(k)) : [];
    if(need.length && slot !== "laat"){ const l = need.map(k => NM[k]); return {title: "Bo: eerst even inhalen", body: "Blok " + (l.length > 1 ? l.slice(0,-1).join(", ") + " en " + l.slice(-1) : l[0]) + " heb je " + Math.max(...need.map(k => g[k])) + " dagen laten liggen. Begin vandaag daarmee, daarna de rest."}; } }
  if(td >= GOAL && blocks.length < 3){
    return {title: "Bo: XP binnen, gitaar nog niet", body: guitar
      ? "Je XP-doel is binnen. Nog " + (3 - blocks.length) + " blok" + (3 - blocks.length > 1 ? "ken" : "") + " en je dag is echt compleet."
      : "Je XP-doel is binnen, maar je gitaar heeft vandaag nog niks gezegd. Pak hem even: blok 1 of blok 4."};
  }
  if(td >= GOAL){
    return {title: "Bo: dagdoel binnen 🎉", body: pick([
      "Zo ken ik je. Reeks: " + dagen(st) + ". Alles wat je nu speelt is bonus, maat.",
      "Dagdoel gehaald. Speel nog wat voor de lol, of laat die vingers rusten. Jij verdient het."])};
  }
  if(td > 0){
    const rest = GOAL - td;
    return {title: "Bo: bijna, maat", body: pick([
      "Nog " + rest + " XP. Eén melodie of een quizje en je dagdoel is binnen.",
      "Je hebt al " + td + " XP. Nog " + rest + ", dan kun je met een gerust hart naar bed."])};
  }
  if(slot === "laat" && st > 0){
    return {title: "Bo: je reeks, maat! 🔥", body: "Je reeks van " + dagen(st) + " eindigt vannacht. Vijf minuutjes, één rondje noten-speler, en hij leeft nog."};
  }
  if(slot === "middag"){
    return {title: "Bo: even gitaar? 🎸", body: pick([
      "Tien minuten is genoeg. Eén melodie zoeken en een rondje intervallen.",
      "De blues wacht niet tot je tijd hebt. Pak hem er even bij: blok 1 en 2.",
      "In de trein? Doe de intervalquiz met je oortjes in."])};
  }
  return {title: st > 0 ? "Bo: houd je reeks vast" : "Bo: tijd om te spelen", body: st > 0
    ? "Je staat op " + dagen(st) + ". Maak er " + (st + 1) + " van: blok 1 en 2 zijn genoeg."
    : pick(["Je gitaar staat al de hele dag in de hoek. Dat vindt hij niet leuk.", "Tien minuten oortraining vandaag? Daar word je het snelst beter van, geloof me."])};
}

self.addEventListener("push", e => {
  let slot = "avond", nudge = null; try{ const d = e.data ? e.data.json() : {}; if(d.slot) slot = d.slot; if(d.nudge) nudge = d.nudge; }catch(err){}
  if(nudge){
    const from = String(nudge.from || "Je maat"), msg = String(nudge.msg || "");
    e.waitUntil(self.registration.showNotification(from + " 👋", {
      body: msg, icon: "icons/icon-192.png", badge: "icons/badge-96.png", tag: "blues-road-nudge", renotify: true,
      data: {url: "./?nudge=" + encodeURIComponent((nudge.fromId || "") + "|" + from + "|" + msg), nudge}
    }));
    return;
  }
  e.waitUntil(readState().then(state => {
    const msg = compose(slot, state);
    return self.registration.showNotification(msg.title, {
      body: msg.body, icon: "icons/bo-192.png", badge: "icons/badge-96.png", tag: "blues-road", renotify: true, data: {url: "./?bo=" + encodeURIComponent(msg.body), bo: msg.body}
    });
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const dat = e.notification.data || {};
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    for(const c of list){ if("focus" in c){ if(dat.nudge) c.postMessage({nudge: dat.nudge}); else if(dat.bo) c.postMessage({bo: dat.bo}); return c.focus(); } }
    return self.clients.openWindow(dat.url || "./");
  }));
});
