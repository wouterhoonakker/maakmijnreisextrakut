// De verkut-motor. Pure functies, geen DOM.
import { OMWEG_STATIONS } from "./stations.js";

export const API = "https://api.transitous.org";

// Treinen/bussen die gewoon met een OV-chipkaart/OVpay te doen zijn. Geen FlixBus, geen ICE.
export const OV_MODES = ["REGIONAL_RAIL", "SUBURBAN", "LONG_DISTANCE", "BUS", "TRAM", "SUBWAY", "FERRY"];
const TRAAG_MODES = ["REGIONAL_RAIL", "SUBURBAN", "BUS", "TRAM", "SUBWAY", "FERRY"];
const BUS_MODES = ["BUS", "TRAM", "SUBWAY", "FERRY"];

export const NIVEAUS = [
  null,
  {
    naam: "Licht irritant",
    emoji: "😒",
    uitleg: "Een klein ommetje. Passief-agressief.",
    vias: 1, extra: (d) => [Math.max(3, 0.15 * d), Math.max(10, 0.4 * d)], stay: 5, extraOverstap: 5, factor: 1, modes: OV_MODES,
  },
  {
    naam: "Vervelend",
    emoji: "😤",
    uitleg: "Je merkt het pas als het te laat is.",
    vias: 1, extra: (d) => [Math.max(6, 0.25 * d), Math.max(20, 0.7 * d)], stay: 8, extraOverstap: 5, factor: 1, modes: OV_MODES,
  },
  {
    naam: "Echt kut",
    emoji: "🤬",
    uitleg: "Ergens heen waar je nooit heen wilde.",
    vias: 1, extra: (d) => [Math.max(15, 0.6 * d), Math.max(60, 1.5 * d)], stay: 18, extraOverstap: 8, factor: 1.5, modes: TRAAG_MODES,
  },
  {
    naam: "Treinvervangend busvervoer",
    emoji: "🚌",
    uitleg: "Geen treinen. Alleen bus, tram en metro.",
    vias: 1, extra: (d) => [Math.max(10, 0.3 * d), Math.max(40, 0.8 * d)], stay: 10, extraOverstap: 8, factor: 1.5, modes: BUS_MODES, noodModes: TRAAG_MODES,
  },
  {
    naam: "Ik haat mezelf",
    emoji: "💀",
    uitleg: "Neem een boek mee. Neem er drie mee.",
    vias: 2, extra: (d) => [Math.max(90, 1.8 * d), Math.max(240, 3.5 * d)], stay: 25, extraOverstap: 12, factor: 2.5, modes: TRAAG_MODES,
  },
];

// ---------- kleine helpers ----------
export function km(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Deterministische random zodat een gedeelde link dezelfde omweg oplevert.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const kies = (arr, r) => arr[Math.floor(r() * arr.length)];

// ---------- omwegen kiezen ----------
export function kiesOmwegen(van, naar, niveau, seed) {
  const cfg = NIVEAUS[niveau];
  if (!cfg.vias) return [];
  const r = rng(seed);
  const d = km(van, naar);
  const [min, max] = cfg.extra(d);
  // Niet te dicht bij begin of eind, anders merk je er niks van.
  const kandidaten = OMWEG_STATIONS.filter((s) => km(s, van) > 6 && km(s, naar) > 6);

  if (cfg.vias === 1) {
    const goed = kandidaten.filter((s) => {
      const extra = km(van, s) + km(s, naar) - d;
      return extra >= min && extra <= max;
    });
    const pool = goed.length ? goed : [...kandidaten].sort((a, b) =>
      Math.abs(km(van, a) + km(a, naar) - d - min) - Math.abs(km(van, b) + km(b, naar) - d - min)).slice(0, 5);
    return [kies(pool, r)];
  }

  // Twee omwegen: probeer een paar willekeurige combinaties en neem de eerste die in het venster valt.
  let beste = null, besteAfstand = Infinity;
  for (let i = 0; i < 400; i++) {
    const a = kies(kandidaten, r), b = kies(kandidaten, r);
    if (a === b || km(a, b) < 15) continue;
    // Zet ze in een "logische" volgorde: eerst de dichtstbijzijnde bij vertrek.
    const [v1, v2] = km(van, a) <= km(van, b) ? [a, b] : [b, a];
    const extra = km(van, v1) + km(v1, v2) + km(v2, naar) - d;
    if (extra >= min && extra <= max) return [v1, v2];
    const afstand = extra < min ? min - extra : extra - max;
    if (afstand < besteAfstand) { besteAfstand = afstand; beste = [v1, v2]; }
  }
  return beste;
}

// ---------- pogingen ----------
// Lukt de eerste omweg niet, dan een andere omweg, dan minder ambitieus. Nooit meer dan drie.
export function pogingen(van, naar, niveau, seed) {
  const cfg = NIVEAUS[niveau];
  const vias = kiesOmwegen(van, naar, niveau, seed);
  const eerste = { vias, modes: cfg.modes };
  if (cfg.noodModes) return [eerste, { vias: [], modes: cfg.modes }, { vias: [], modes: cfg.noodModes, nood: true }];
  const tweede = cfg.vias === 2 ? vias.slice(0, 1) : kiesOmwegen(van, naar, niveau, seed + 1);
  return [eerste, { vias: tweede, modes: cfg.modes }, { vias: [], modes: cfg.modes }];
}

// ---------- API ----------
// De gewone, snelste reis: de meetlat waar we onze ellende tegen afzetten.
export function normaalUrl({ van, naar, tijd }) {
  const p = new URLSearchParams({
    fromPlace: van.place, toPlace: naar.place, time: tijd.toISOString(),
    numItineraries: "3", transitModes: OV_MODES.join(","), language: "nl",
  });
  return `${API}/api/v5/plan?${p}`;
}

export function planUrl({ van, naar, tijd, niveau, vias, aantal = 5, modes }) {
  const cfg = NIVEAUS[niveau];
  const p = new URLSearchParams({
    fromPlace: van.place,
    toPlace: naar.place,
    time: tijd.toISOString(),
    numItineraries: String(aantal),
    transitModes: (modes || cfg.modes).join(","),
    additionalTransferTime: String(cfg.extraOverstap),
    transferTimeFactor: String(cfg.factor),
    language: "nl",
  });
  if (vias.length) {
    p.set("via", vias.map((v) => v.id).join(","));
    p.set("viaMinimumStay", vias.map(() => cfg.stay).join(","));
  }
  return `${API}/api/v5/plan?${p}`;
}

export async function geocode(tekst, signal) {
  const p = new URLSearchParams({ text: tekst, language: "nl" });
  const res = await fetch(`${API}/api/v1/geocode?${p}`, { signal });
  if (!res.ok) throw new Error("geocode " + res.status);
  const data = await res.json();
  const begin = kaal(tekst);
  const station = (g) => (g.type === "STOP" && (g.modes || []).includes("REGIONAL_RAIL") && kaal(g.name).startsWith(begin) ? 0 : 1);
  return data
    .filter((g) => g.country === "NL" || !g.country)
    .filter((g) => !/^(eu-flixbus|eu-blablacar|fr-eurostar)/.test(g.id || "") || g.type !== "STOP" || (g.modes || []).includes("REGIONAL_RAIL"))
    .filter((g, i, arr) => arr.findIndex((x) => sleutel(x) === sleutel(g)) === i)
    .sort((a, b) => station(a) - station(b)) // treinstations bovenaan
    .slice(0, 7)
    .map((g) => ({
      naam: netteNaam(g.name),
      sub: [g.type === "STOP" ? "Halte/station" : g.type === "ADDRESS" ? "Adres" : "Plek", plaatsNaam(g)].filter(Boolean).join(" · "),
      type: g.type,
      place: g.type === "STOP" ? g.id : `${g.lat},${g.lon}`,
      lat: g.lat,
      lon: g.lon,
    }));
}

const kaal = (tekst) => (tekst || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sleutel = (g) => kaal(g.name) + "|" + g.type;

function plaatsNaam(g) {
  const a = (g.areas || []).find((x) => x.default) || (g.areas || []).find((x) => x.adminLevel === 8);
  return a && !g.name.includes(a.name) ? a.name : "";
}

// ---------- reis analyseren ----------
const isOV = (l) => l.mode !== "WALK" && l.mode !== "BIKE" && l.mode !== "CAR";
const min = (ms) => Math.round(ms / 60000);
const t = (s) => new Date(s).getTime();

// Alleen als de echte snelste reis niet op te halen is.
export function schatNormaal(van, naar) {
  const d = km(van, naar);
  return { duur: Math.round(8 + d * 0.85), prijs: d > 12 ? treinPrijs(d * 1.2) : busPrijs(d * 1.3), schatting: true };
}

export function snelste(itineraries, van, naar) {
  const it = [...itineraries].sort((a, b) => a.duration - b.duration)[0];
  return it ? { duur: Math.round(it.duration / 60), prijs: kosten(it) } : schatNormaal(van, naar);
}

export function analyseer(it, van, naar, vertrek, meetlat = schatNormaal(van, naar)) {
  const legs = it.legs;
  const ov = legs.filter(isOV);
  const stappen = [];
  let langsteWacht = { min: 0, waar: "" };
  let loopMin = 0;

  legs.forEach((l, i) => {
    if (isOV(l)) {
      stappen.push({ soort: "rit", leg: l });
      const volgende = legs.slice(i + 1).find(isOV);
      if (volgende) {
        const wacht = min(t(volgende.startTime) - t(l.endTime));
        stappen.push({ soort: "overstap", waar: l.to.name, naar: volgende.from.name, min: wacht, lat: l.to.lat, lon: l.to.lon, tijd: l.endTime });
        if (wacht > langsteWacht.min) langsteWacht = { min: wacht, waar: l.to.name, lat: l.to.lat, lon: l.to.lon, tijd: l.endTime };
      }
    } else {
      const m = min(t(l.endTime) - t(l.startTime));
      // Alleen echt lopen telt (naar een andere halte), op basis van afstand (~80 m/min).
      if (l.from.name !== l.to.name) loopMin += Math.round((l.distance || 0) / 80);
      const isBegin = i === 0, isEind = i === legs.length - 1;
      if ((isBegin || isEind) && m > 0 && l.from.name !== l.to.name)
        stappen.push({ soort: "lopen", van: isBegin ? van.naam : l.from.name, naar: isEind ? naar.naam : l.to.name, min: m });
    }
  });

  const normaal = Math.max(1, meetlat.duur);
  const duur = Math.round(it.duration / 60);
  const bussen = ov.filter((l) => l.mode === "BUS").length;
  const sprinters = ov.filter((l) => /^(Sprinter|Stoptrein)$/.test(naamVan(l))).length;
  const intercitys = ov.filter((l) => /^(Intercity|Sneltrein)$/.test(naamVan(l))).length;
  const aankomst = new Date(it.endTime);
  const uurAankomst = Number(new Intl.DateTimeFormat("nl-NL", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Amsterdam" }).format(aankomst));
  const stations = ov.flatMap((l) => [l.from.name, l.to.name]);
  const dejaVu = [...new Set(stations)].find((s) => stations.filter((x) => x === s).length > 2);
  const vervanger = ov.find((l) => /ipv trein|i\.p\.v\. trein|treinvervang/i.test([naamVan(l), l.routeShortName, l.headsign, l.routeLongName].join(" ")));
  const treinen = ov.filter((l) => /RAIL|SUBURBAN/.test(l.mode)).length;
  // Hoe lang je al op het station staat voordat de reis begint.
  const voorWacht = vertrek ? Math.max(0, min(t(it.startTime) - vertrek.getTime())) : 0;

  let score =
    Math.min(40, Math.max(0, (duur / normaal - 1) * 18)) +
    Math.min(25, it.transfers * 5) +
    Math.min(15, langsteWacht.min / 2) +
    Math.min(12, bussen * 4) +
    Math.min(6, sprinters * 2) +
    (uurAankomst >= 23 || uurAankomst < 5 ? 8 : 0) +
    (loopMin > 12 ? 4 : 0) +
    // Alleen als er echt niks eerder ging; we kiezen niet expres een latere trein.
    Math.min(10, Math.max(0, voorWacht - 75) / 12);
  score = Math.max(3, Math.min(100, Math.round(score)));

  const totaal = kosten(it);
  const geld = { totaal, normaal: rond(meetlat.prijs), extra: rond(Math.max(0, totaal - meetlat.prijs)), ritten: opgeknipt(it).length };
  const info = { duur, normaal, overstappen: it.transfers, langsteWacht, bussen, sprinters, intercitys, loopMin, uurAankomst, stations, dejaVu, vervanger: !!vervanger, treinen, voorWacht, kosten: geld };
  return { it, stappen, score, info, badges: badges(info, ov) };
}

// Transitous geeft lijncodes (S45, IC23, RS1). Reizigers zeggen Sprinter, Intercity en stoptrein.
export function naamVan(l) {
  const naam = l.displayName || l.routeShortName || l.tripShortName || "";
  if (!isTrein(l)) return naam;
  if (/^(sprinter|spr\b|s\s?\d)/i.test(naam)) return "Sprinter";
  if (/^(intercity|icd?\b|icd?\s?\d|ecc?\b|eurocity)/i.test(naam)) return "Intercity";
  if (/^(rs|rb|stoptrein)\s?\d*/i.test(naam)) return "Stoptrein";
  if (/^(re|sneltrein)\s?\d*/i.test(naam)) return "Sneltrein";
  return naam || "Trein";
}

function heeft(stations, re) {
  return stations.find((s) => re.test(s));
}

function badges(i, ov) {
  const b = [];
  const s = i.stations;
  if (i.langsteWacht.min >= 15) b.push({ e: "🧊", t: "Perronpoëet", u: `${i.langsteWacht.min} minuten genieten van ${i.langsteWacht.waar}.` });
  if (i.overstappen >= 4) b.push({ e: "🔁", t: "Overstapkampioen", u: `${i.overstappen} keer overstappen. Je kent de stationsjingle nu uit je hoofd.` });
  else if (i.overstappen >= 2) b.push({ e: "🏃", t: "Overstapper", u: `${i.overstappen} overstappen. Rennen is optioneel, wachten niet.` });
  if (i.vervanger) b.push({ e: "🚧", t: "Echte treinvervanger", u: "Er zit een échte treinvervangende bus in je reis. Dit hebben wij niet eens verzonnen." });
  if (i.bussen >= 2 && !i.treinen) b.push({ e: "🚌", t: "Trein? Nooit van gehoord", u: `${i.bussen} bussen en geen enkele trein. Zoals bedoeld.` });
  else if (i.bussen >= 2) b.push({ e: "🚌", t: "Busbaron", u: `${i.bussen} bussen. Altijd een plekje achterin.` });
  if (i.voorWacht >= 60) b.push({ e: "🪑", t: "Wachtkamerkampioen", u: `Je staat ${Math.floor(i.voorWacht / 60)} uur en ${i.voorWacht % 60} minuten op het station voordat je reis überhaupt begint.` });
  if (i.sprinters >= 2 && !i.intercitys) b.push({ e: "🐌", t: "Sprinterspecialist", u: "Geen intercity te bekennen. Je stopt overal. Echt overal." });
  if (i.dejaVu) b.push({ e: "🔮", t: "Déjà vu", u: `Je komt meerdere keren langs ${i.dejaVu}. Zwaai even.` });
  if (heeft(s, /lelystad|almere|dronten/i)) b.push({ e: "🌾", t: "Polderpionier", u: `Dwars door de Flevopolder, via ${heeft(s, /lelystad|almere|dronten/i)}.` });
  if (heeft(s, /den helder/i)) b.push({ e: "⚓", t: "Kop van Noord-Holland", u: "Helemaal naar Den Helder. Zonder reden." });
  if (heeft(s, /roodeschool|delfzijl|nieuweschans|eemshaven|stavoren|harlingen|hindeloopen/i)) b.push({ e: "🐄", t: "Einde van de lijn", u: `Je ziet ${heeft(s, /roodeschool|delfzijl|nieuweschans|eemshaven|stavoren|harlingen|hindeloopen/i)}. Weinigen gingen je voor.` });
  if (heeft(s, /valkenburg|kerkrade|heerlen|maastricht/i)) b.push({ e: "⛰️", t: "Bergetappe", u: "Helemaal naar Zuid-Limburg. Eigenlijk heel gezellig." });
  if (heeft(s, /roosendaal|venlo|oldenzaal|nieuweschans|kerkrade/i)) b.push({ e: "🛂", t: "Grensganger", u: `Bijna in het buitenland bij ${heeft(s, /roosendaal|venlo|oldenzaal|nieuweschans|kerkrade/i)}.` });
  if (heeft(s, /gouda|alkmaar|\bedam\b/i)) b.push({ e: "🧀", t: "Kaasroute", u: `Langs ${heeft(s, /gouda|alkmaar|\bedam\b/i)}. Neem iets mee.` });
  if (i.kosten.extra >= 10) b.push({ e: "💸", t: "Geldverspiller", u: `Ongeveer ${euro(i.kosten.extra)} extra. Dat zijn ${frikandellen(i.kosten.extra)} frikandellen.` });
  if (i.kosten.ritten >= 4) b.push({ e: "💳", t: "Incheckkoning", u: `${i.kosten.ritten} keer inchecken. Je pasje is er moe van.` });
  if (i.duur >= i.normaal * 3) b.push({ e: "🗺️", t: "Toerist in eigen land", u: `Ruim ${Math.floor(i.duur / i.normaal)}× zo lang als normaal.` });
  if (i.uurAankomst >= 23 || i.uurAankomst < 5) b.push({ e: "🌙", t: "Nachtuil", u: "Je komt aan als iedereen al slaapt." });
  if (i.loopMin >= 15) b.push({ e: "🚶", t: "Wandelwagen", u: `${i.loopMin} minuten lopen. Goed voor je stappendoel.` });
  if (ov.some((l) => l.mode === "SUBWAY")) b.push({ e: "🚇", t: "Mol", u: "Er zit ook een stukje metro in. Ondergronds wachten." });
  if (ov.some((l) => l.mode === "FERRY")) b.push({ e: "⛴️", t: "Kapitein", u: "Er zit een pontje in. Hoe dan." });
  if (!b.length) b.push({ e: "🥉", t: "Beginnende kutreiziger", u: "Valt nog mee. Zet de slider eens hoger." });
  return b;
}

// "Schiedam, Schiedam Centrum" → "Schiedam Centrum"; "Utrecht, CS Jaarbeurszijde" blijft.
export function netteNaam(naam = "") {
  const m = naam.match(/^([^,]+),\s*(.+)$/);
  const kort = m && m[2].toLowerCase().startsWith(m[1].toLowerCase()) ? m[2] : naam;
  return kort.replace(/-Centraal$/, " Centraal");
}

// Alle bruikbare reizen, van slecht naar minder slecht. Hoe hoger de score, hoe beter (dus slechter).
export function rangschik(itineraries, van, naar, vertrek, meetlat) {
  let kandidaten = itineraries.filter((it) => !it.legs.some((l) => l.mode === "COACH"));
  kandidaten.forEach((it) => it.legs.forEach((l) => { l.from.name = netteNaam(l.from.name); l.to.name = netteNaam(l.to.name); }));
  // We maken je reis kut, maar je vertrekt wel ongeveer wanneer je wilde.
  if (vertrek) {
    const opTijd = kandidaten.filter((it) => t(it.startTime) - vertrek.getTime() <= 75 * 60000);
    if (opTijd.length) kandidaten = opTijd;
  }
  const gezien = new Set();
  return kandidaten
    .filter((it) => { const k = it.startTime + it.endTime; return !gezien.has(k) && gezien.add(k); })
    .map((it) => analyseer(it, van, naar, vertrek, meetlat))
    .sort((a, b) => b.score - a.score || b.info.duur - a.info.duur);
}

// ---------- kosten (schatting) ----------
// Geen officiële tarieven: een benadering van de Nederlandse tariefopbouw, vol tarief 2e klas.
const OPSTAP_TREIN = 2.6, OPSTAP_BUS = 1.15, KM_BUS = 0.2;
const TREIN_SCHIJVEN = [[40, 0.183], [40, 0.165], [20, 0.14], [100, 0.1], [50, 0.05]];
export function treinPrijs(afstand) {
  let prijs = OPSTAP_TREIN, rest = Math.min(afstand, 250);
  for (const [stuk, perKm] of TREIN_SCHIJVEN) { const x = Math.min(rest, stuk); prijs += x * perKm; rest -= x; if (rest <= 0) break; }
  return prijs;
}
const rond = (x) => Math.round(x * 10) / 10;
const busPrijs = (afstand) => OPSTAP_BUS + afstand * KM_BUS;
const isTrein = (l) => /RAIL|SUBURBAN/.test(l.mode);

function legAfstand(l) {
  const pts = [l.from, ...(l.intermediateStops || []), l.to].filter((p) => Number.isFinite(p.lat));
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += km(pts[i - 1], pts[i]);
  return s * 1.1; // sporen en wegen zijn niet kaarsrecht
}

// Stukken reis waarvoor je apart incheckt.
function opgeknipt(it) {
  const ov = it.legs.filter(isOV);
  const ritten = [];
  ov.forEach((l, i) => {
    const vorige = ov[i - 1];
    const wacht = vorige ? min(t(l.startTime) - t(vorige.endTime)) : 0;
    const zelfde = vorige && isTrein(l) === isTrein(vorige) && (l.agencyName || "") === (vorige.agencyName || "") && (isTrein(l) || wacht <= 35);
    if (zelfde) ritten[ritten.length - 1].km += legAfstand(l);
    else ritten.push({ trein: isTrein(l), km: legAfstand(l) });
  });
  return ritten;
}

export function kosten(it) {
  return rond(opgeknipt(it).reduce((s, r) => s + (r.trein ? treinPrijs(r.km) : busPrijs(r.km)), 0));
}

export const euro = (x) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: x >= 100 ? 0 : 2, minimumFractionDigits: x >= 100 ? 0 : 2 }).format(x).replace(/\s/g, "\u00a0");
export const frikandellen = (x) => Math.floor(x / 1.8);

export function kutLabel(score) {
  if (score < 20) return "Teleurstellend normaal";
  if (score < 40) return "Lichtelijk irritant";
  if (score < 60) return "Behoorlijk kut";
  if (score < 80) return "Ernstig kut";
  return "Legendarisch kut";
}

export function duurTekst(m) {
  const u = Math.floor(m / 60), r = m % 60;
  return u ? `${u}u${String(r).padStart(2, "0")}` : `${r} min`;
}
