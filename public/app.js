import { NIVEAUS, kiesOmwegen, planUrl, geocode, slechtste, kutLabel, duurTekst, naamVan, km } from "./kut.js";
import { maakKaartje } from "./kaartje.js";

const $ = (id) => document.getElementById(id);
const tijdFmt = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
const datumFmt = new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
const hhmm = (s) => tijdFmt.format(new Date(s));

const staat = { van: null, naar: null, seed: nieuweSeed(), resultaat: null };

function nieuweSeed() { return Math.floor(Math.random() * 1e9); }

// ---------- niveau-slider ----------
function toonNiveau() {
  const n = NIVEAUS[$("niveau").value];
  $("niveau-emoji").textContent = n.emoji;
  $("niveau-naam").textContent = n.naam;
  $("niveau-tekst").textContent = n.uitleg;
}
$("niveau").addEventListener("input", toonNiveau);

// ---------- tijd ----------
function zetTijd(d) {
  const lokaal = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  $("tijd").value = lokaal.toISOString().slice(0, 16);
}

// ---------- autocomplete ----------
function autocomplete(veld) {
  const input = $(veld), lijst = $(veld + "-sug");
  let timer, ctrl, items = [], actief = -1;

  const sluit = () => { lijst.innerHTML = ""; items = []; actief = -1; };
  const kies = (g) => { staat[veld] = g; input.value = g.naam; sluit(); };
  const teken = () => {
    lijst.innerHTML = "";
    items.forEach((g, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", i === actief);
      li.innerHTML = `<span></span><small></small>`;
      li.firstChild.textContent = g.naam;
      li.lastChild.textContent = g.sub;
      li.addEventListener("mousedown", (e) => { e.preventDefault(); kies(g); });
      lijst.appendChild(li);
    });
  };

  input.addEventListener("input", () => {
    staat[veld] = null;
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return sluit();
    timer = setTimeout(async () => {
      ctrl?.abort(); ctrl = new AbortController();
      try { items = await geocode(q, ctrl.signal); actief = -1; teken(); } catch (e) { if (e.name !== "AbortError") console.warn(e); }
    }, 250);
  });
  input.addEventListener("keydown", (e) => {
    if (!items.length) return;
    if (e.key === "ArrowDown") { actief = (actief + 1) % items.length; teken(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { actief = (actief - 1 + items.length) % items.length; teken(); e.preventDefault(); }
    else if (e.key === "Enter") { kies(items[Math.max(0, actief)]); e.preventDefault(); }
    else if (e.key === "Escape") sluit();
  });
  input.addEventListener("blur", () => {
    // Niks gekozen maar wel suggesties? Pak de eerste, dat is wat mensen bedoelen.
    if (!staat[veld] && items.length) kies(items[0]);
    setTimeout(sluit, 100);
  });
}
autocomplete("van");
autocomplete("naar");

$("wissel").addEventListener("click", () => {
  [staat.van, staat.naar] = [staat.naar, staat.van];
  [$("van").value, $("naar").value] = [$("naar").value, $("van").value];
});

// ---------- laadteksten ----------
const LAADTEKSTEN = [
  "Koudste perron zoeken…", "Intercity's wegfilteren…", "Omweg via Lelystad overwegen…",
  "Buschauffeur in Drenthe bellen…", "Overstaptijd oprekken…", "Tochtigste wachthokje reserveren…",
  "Sprinter met de meeste tussenstops zoeken…", "Koffieautomaat op het perron laten storen…",
  "Even kijken of het via Zwolle kan…", "Seinstoring regelen…",
];
let laadTimer;
function laden(aan) {
  $("laden").hidden = !aan;
  $("plan").disabled = aan;
  clearInterval(laadTimer);
  if (aan) {
    let i = Math.floor(Math.random() * LAADTEKSTEN.length);
    $("laadtekst").textContent = LAADTEKSTEN[i];
    laadTimer = setInterval(() => { i = (i + 1) % LAADTEKSTEN.length; $("laadtekst").textContent = LAADTEKSTEN[i]; }, 1400);
  }
}

function fout(tekst) {
  $("fout").hidden = !tekst;
  $("fout").textContent = tekst || "";
}

// ---------- zoeken ----------
async function haalPlan(url) {
  const cacheKey = "plan:" + url;
  try { const c = sessionStorage.getItem(cacheKey); if (c) return JSON.parse(c); } catch {}
  const res = await fetch(url);
  if (!res.ok) throw new Error("plan " + res.status);
  const data = await res.json();
  try { sessionStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
  return data;
}

async function zoek() {
  fout("");
  if (!staat.van || !staat.naar) return fout("Kies eerst een vertrekpunt en bestemming uit de suggesties. Zelfs voor een kutreis moeten we weten waar je heen wilt.");
  if (km(staat.van, staat.naar) < 1) return fout("Dat is minder dan een kilometer. Ga lopen. Of beter: zet de slider hoger en kies iets verder weg.");

  const niveau = Number($("niveau").value);
  let tijd = $("tijd").value ? new Date($("tijd").value) : new Date();
  if (tijd < new Date(Date.now() - 5 * 60000)) tijd = new Date(Math.floor(Date.now() / 300000) * 300000);

  laden(true);
  $("resultaat").hidden = true;
  updateUrl(niveau, tijd);

  try {
    let vias = kiesOmwegen(staat.van, staat.naar, niveau, staat.seed) || [];
    let beste = null;
    // Maximaal twee pogingen, we willen Transitous niet overbelasten.
    for (let poging = 0; poging < 2 && !beste; poging++) {
      try {
        const data = await haalPlan(planUrl({ van: staat.van, naar: staat.naar, tijd, niveau, vias }));
        beste = slechtste(data.itineraries || [], staat.van, staat.naar, tijd);
      } catch (e) { console.warn(e); }
      if (!beste) vias = vias.slice(0, Math.max(0, vias.length - 1));
    }
    if (!beste) throw new Error("geen reis");
    staat.resultaat = { ...beste, vias, niveau };
    toon(staat.resultaat);
  } catch (e) {
    console.error(e);
    fout("Zelfs wij konden hier geen reis van maken. Probeer een andere tijd, een ander niveau of een plek met iets meer OV. (Of de server heeft even een pauze nodig. Snappen we.)");
  } finally {
    laden(false);
  }
}

$("form").addEventListener("submit", (e) => { e.preventDefault(); zoek(); });
$("opnieuw").addEventListener("click", () => { staat.seed = nieuweSeed(); zoek(); });
$("kutter").addEventListener("click", () => {
  const n = $("niveau");
  if (Number(n.value) < 5) { n.value = Number(n.value) + 1; toonNiveau(); }
  staat.seed = nieuweSeed();
  zoek();
});

// ---------- tonen ----------
function toon(r) {
  const { it, info, score, badges, stappen, vias, niveau } = r;
  $("resultaat").hidden = false;
  $("r-vertrek").textContent = hhmm(it.startTime);
  $("r-aankomst").textContent = hhmm(it.endTime);
  $("r-duur").textContent = duurTekst(info.duur);
  const extra = info.duur - info.normaal;
  $("r-vergelijk").innerHTML = extra > 5
    ? `Normaal ben je er in ongeveer ${duurTekst(info.normaal)}. Wij hebben er <b>${duurTekst(extra)} extra</b> van gemaakt. Graag gedaan. · ${datumFmt.format(new Date(it.startTime))}`
    : `Ongeveer net zo snel als normaal. Sorry, harder kon niet. Probeer "Nog kutter". · ${datumFmt.format(new Date(it.startTime))}`;
  $("r-score").textContent = score + "/100";
  $("r-meter").style.width = "0";
  requestAnimationFrame(() => requestAnimationFrame(() => { $("r-meter").style.width = score + "%"; }));
  $("r-label").textContent = kutLabel(score) + " " + NIVEAUS[niveau].emoji;
  $("r-omweg").textContent = vias.length
    ? `🗺️ Bewuste omweg via ${vias.map((v) => v.n).join(" en ")}. Waarom? Daarom.`
    : "🗺️ Geen extra omweg nodig, de dienstregeling deed het werk.";

  const ul = $("r-badges");
  ul.innerHTML = "";
  badges.forEach((b, i) => {
    const li = document.createElement("li");
    li.style.animationDelay = i * 0.08 + "s";
    li.innerHTML = `<div class="e"></div><div><b></b><span></span></div>`;
    li.querySelector(".e").textContent = b.e;
    li.querySelector("b").textContent = b.t;
    li.querySelector("span").textContent = b.u;
    ul.appendChild(li);
  });

  tekenVorm($("r-vorm"), it, staat.van, staat.naar);
  tekenStappen(stappen);
  $("resultaat").scrollIntoView({ behavior: "smooth", block: "start" });
}

function modeInfo(l) {
  const naam = naamVan(l);
  switch (l.mode) {
    case "BUS": return { cls: "bus", txt: `🚌 Bus ${naam}` };
    case "TRAM": return { cls: "tram", txt: `🚊 Tram ${naam}` };
    case "SUBWAY": return { cls: "metro", txt: `🚇 Metro ${naam}` };
    case "FERRY": return { cls: "tram", txt: `⛴️ Veer ${naam}` };
    default: return { cls: "", txt: `🚆 ${naam || "Trein"}` };
  }
}

function tekenStappen(stappen) {
  const ol = $("r-stappen");
  ol.innerHTML = "";
  const voeg = (cls, html) => { const li = document.createElement("li"); li.className = cls; li.innerHTML = html; ol.appendChild(li); };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  for (const s of stappen) {
    if (s.soort === "lopen") {
      voeg("lopen", `<div class="sub">🚶 ${s.min} min lopen naar ${esc(s.naar)}</div>`);
    } else if (s.soort === "overstap") {
      const grap = s.min >= 25 ? " Tijd voor een tweede koffie." : s.min >= 15 ? " Lekker frisjes daar." : s.min <= 3 ? " Rennen!" : "";
      const anders = s.naar !== s.waar ? ` · lopen naar ${esc(s.naar)}` : "";
      voeg("overstap", `<div class="sub">Overstappen in ${esc(s.waar)}${anders} · ${s.min} min${grap}</div>`);
    } else {
      const l = s.leg, m = modeInfo(l);
      const perron = /RAIL/.test(l.mode) ? "spoor" : "perron";
      const spoorVan = l.from.track ? ` · ${perron} ${esc(l.from.track)}` : "";
      const spoorNaar = l.to.track ? ` · ${perron} ${esc(l.to.track)}` : "";
      const tussen = (l.intermediateStops || []).length;
      voeg("rit", `
        <div class="stap-regel"><time>${hhmm(l.startTime)}</time><div><b>${esc(l.from.name)}</b><span class="sub">${spoorVan}</span></div></div>
        <div class="stap-regel"><time></time><div>
          <span class="chip ${m.cls}">${esc(m.txt)}</span>
          <div class="sub">richting ${esc(l.headsign || l.to.name)}${l.agencyName ? " · " + esc(l.agencyName) : ""}${tussen ? ` · ${tussen} ${tussen === 1 ? "tussenstop" : "tussenstops"}` : ""}</div>
        </div></div>
        <div class="stap-regel"><time>${hhmm(l.endTime)}</time><div><b>${esc(l.to.name)}</b><span class="sub">${spoorNaar}</span></div></div>`);
    }
  }
}

// Schets: geprojecteerde punten van de reis + rechte lijn tussen begin en eind.
export function vormPunten(it, van, naar, w, h, pad) {
  const pts = [{ lat: van.lat, lon: van.lon }];
  it.legs.forEach((l) => {
    if (l.mode === "WALK") return;
    pts.push({ lat: l.from.lat, lon: l.from.lon });
    (l.intermediateStops || []).forEach((s) => pts.push({ lat: s.lat, lon: s.lon }));
    pts.push({ lat: l.to.lat, lon: l.to.lon });
  });
  pts.push({ lat: naar.lat, lon: naar.lon });
  const kx = Math.cos((52 * Math.PI) / 180);
  const xs = pts.map((p) => p.lon * kx), ys = pts.map((p) => -p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const schaal = Math.min((w - 2 * pad) / (maxX - minX || 1), (h - 2 * pad) / (maxY - minY || 1));
  const ox = (w - (maxX - minX) * schaal) / 2, oy = (h - (maxY - minY) * schaal) / 2;
  return pts.map((p, i) => [ox + (xs[i] - minX) * schaal, oy + (ys[i] - minY) * schaal]);
}

function tekenVorm(svg, it, van, naar) {
  const p = vormPunten(it, van, naar, 400, 300, 24);
  const a = p[0], b = p[p.length - 1];
  svg.innerHTML = `
    <line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#6b7290" stroke-width="2" stroke-dasharray="6 6"/>
    <polyline points="${p.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#142b6f" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" opacity=".25"/>
    <polyline points="${p.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#ffcc22" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${a[0]}" cy="${a[1]}" r="8" fill="#1f9d55" stroke="#fff" stroke-width="2"/>
    <circle cx="${b[0]}" cy="${b[1]}" r="8" fill="#d7263d" stroke="#fff" stroke-width="2"/>`;
}

// ---------- URL-staat (zodat je een link kunt delen) ----------
function updateUrl(niveau, tijd) {
  const p = new URLSearchParams({
    van: staat.van.place, vn: staat.van.naam, va: `${staat.van.lat.toFixed(5)},${staat.van.lon.toFixed(5)}`,
    naar: staat.naar.place, nn: staat.naar.naam, na: `${staat.naar.lat.toFixed(5)},${staat.naar.lon.toFixed(5)}`,
    k: niveau, s: staat.seed, t: tijd.toISOString().slice(0, 16),
  });
  history.replaceState(null, "", "?" + p);
}

function leesUrl() {
  const p = new URLSearchParams(location.search);
  const punt = (place, naam, ll) => {
    if (!place || !naam || !ll) return null;
    const [lat, lon] = ll.split(",").map(Number);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { place, naam, lat, lon } : null;
  };
  staat.van = punt(p.get("van"), p.get("vn"), p.get("va"));
  staat.naar = punt(p.get("naar"), p.get("nn"), p.get("na"));
  if (staat.van) $("van").value = staat.van.naam;
  if (staat.naar) $("naar").value = staat.naar.naam;
  const k = Number(p.get("k"));
  if (k >= 1 && k <= 5) $("niveau").value = k;
  if (p.get("s")) staat.seed = Number(p.get("s")) || staat.seed;
  const t = p.get("t") ? new Date(p.get("t") + "Z") : null;
  zetTijd(t && t > new Date() ? t : new Date());
  return staat.van && staat.naar;
}

// ---------- delen ----------
function deelTekst() {
  const r = staat.resultaat;
  return `Ik ga van ${staat.van.naam} naar ${staat.naar.naam} in ${duurTekst(r.info.duur)} (normaal ±${duurTekst(r.info.normaal)}). Kutheid: ${r.score}/100 ${NIVEAUS[r.niveau].emoji}`;
}

$("deel-wa").addEventListener("click", () => {
  window.open("https://wa.me/?text=" + encodeURIComponent(deelTekst() + "\n" + location.href), "_blank", "noopener");
});

$("kopieer").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(location.href); $("kopieer").textContent = "✅ Gekopieerd"; }
  catch { prompt("Kopieer deze link:", location.href); }
  setTimeout(() => ($("kopieer").textContent = "🔗 Kopieer link"), 2000);
});

$("deel-kaart").addEventListener("click", async () => {
  const r = staat.resultaat;
  const blob = await maakKaartje({ ...r, van: staat.van, naar: staat.naar, niveauInfo: NIVEAUS[r.niveau], vormPunten });
  const file = new File([blob], "mijn-kutreis.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: deelTekst() + "\n" + location.href }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "mijn-kutreis.png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// ---------- start ----------
const startZoeken = leesUrl();
toonNiveau();
if (startZoeken) zoek();
