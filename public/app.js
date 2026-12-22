import { NIVEAUS, planUrl, normaalUrl, pogingen, geocode, rangschik, snelste, schatNormaal, kutLabel, duurTekst, naamVan, km, euro, frikandellen } from "./kut.js";
import { maakKaartje } from "./kaartje.js";
import { haalWeer, weerTekst } from "./weer.js";
import { briefTekst, maakBriefPlaatje } from "./brief.js";
import { tekenKaart, tekenSchets, kaartBeeld } from "./kaart.js";

const $ = (id) => document.getElementById(id);
const TZ = "Europe/Amsterdam";
const tijdFmt = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const hhmm = (s) => tijdFmt.format(new Date(s));
const datum = (s) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
const icoon = (naam) => `<svg class="i" aria-hidden="true"><use href="#i-${naam}"/></svg>`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const staat = { van: null, naar: null, seed: nieuweSeed(), dag: "nu", reizen: [], resultaat: null, zoekCtrl: null, weer: null, briefSeed: 1 };
function nieuweSeed() { return Math.floor(Math.random() * 1e9); }

// ---------- opslag (mag stuk zijn) ----------
const opslag = {
  lees(k, standaard) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : standaard; } catch { return standaard; } },
  schrijf(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
function bewaarRecent(p) {
  const lijst = opslag.lees("recent", []).filter((x) => x.place !== p.place);
  lijst.unshift({ naam: p.naam, sub: p.sub, type: p.type, place: p.place, lat: p.lat, lon: p.lon });
  opslag.schrijf("recent", lijst.slice(0, 5));
}

// ---------- toast ----------
let toastTimer;
function toast(tekst) {
  const t = $("toast");
  t.textContent = tekst;
  t.classList.add("zichtbaar");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("zichtbaar"), 2400);
}

// ---------- kut-slider ----------
function zetNiveau(n, { tril = true } = {}) {
  n = Math.min(5, Math.max(1, Number(n) || 3));
  const cfg = NIVEAUS[n];
  const slider = $("niveau");
  slider.value = n;
  slider.style.setProperty("--pct", ((n - 1) / 4) * 100 + "%");
  slider.setAttribute("aria-valuetext", cfg.naam);
  $("niveau-naam").textContent = cfg.naam;
  $("niveau-tekst").textContent = cfg.uitleg;
  document.querySelectorAll(".ticks button").forEach((b) => b.classList.toggle("aan", Number(b.dataset.niveau) === n));
  if (tril) navigator.userActivation?.hasBeenActive && navigator.vibrate?.(8);
  opslag.schrijf("niveau", n);
}
$("niveau").addEventListener("input", (e) => zetNiveau(e.target.value));
document.querySelectorAll(".ticks button").forEach((b) => b.addEventListener("click", () => zetNiveau(b.dataset.niveau)));

// ---------- wanneer ----------
function rondAf(d) { return new Date(Math.ceil(d.getTime() / 300000) * 300000); }
function zetTijdVeld(d) {
  const p = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  $("tijd").value = `${p.find((x) => x.type === "hour").value}:${p.find((x) => x.type === "minute").value}`;
}
function zetDag(dag) {
  staat.dag = dag;
  document.querySelectorAll(".chip[data-dag]").forEach((c) => c.setAttribute("aria-checked", String(c.dataset.dag === String(dag))));
  if (dag === "nu") zetTijdVeld(rondAf(new Date()));
}
document.querySelectorAll(".chip[data-dag]").forEach((c) => c.addEventListener("click", () => zetDag(c.dataset.dag === "nu" ? "nu" : Number(c.dataset.dag))));
$("tijd").addEventListener("input", () => { if (staat.dag === "nu") zetDag(0); });

function gekozenTijd() {
  if (staat.dag === "nu" || !$("tijd").value) return rondAf(new Date());
  const [u, m] = $("tijd").value.split(":").map(Number);
  const d = new Date();
  d.setDate(d.getDate() + Number(staat.dag));
  d.setHours(u, m, 0, 0);
  if (d < new Date(Date.now() - 5 * 60000)) { toast("Die tijd is al geweest. We nemen nu."); zetDag("nu"); return rondAf(new Date()); }
  return d;
}

// ---------- autocomplete ----------
const ICOON = { STOP: "trein", ADDRESS: "huis", PLACE: "plek" };
function autocomplete(veld, volgende) {
  const input = $(veld), lijst = $(veld + "-sug"), wis = document.querySelector(`[data-wis="${veld}"]`);
  let timer, ctrl, items = [], actief = -1, kopje = "";

  const open = (aan) => input.setAttribute("aria-expanded", String(aan));
  const sluit = () => { lijst.innerHTML = ""; items = []; actief = -1; open(false); };
  const toonWis = () => { wis.hidden = !input.value; };
  const kies = (g) => {
    staat[veld] = g;
    input.value = g.naam;
    input.classList.add("gekozen");
    toonWis();
    sluit();
    bewaarRecent(g);
    if (volgende && !staat[volgende]) $(volgende).focus();
    else input.blur();
  };
  const teken = () => {
    lijst.innerHTML = "";
    if (kopje && items.length) {
      const k = document.createElement("li");
      k.className = "kopje"; k.textContent = kopje; k.setAttribute("aria-hidden", "true");
      lijst.appendChild(k);
    }
    items.forEach((g, i) => {
      const li = document.createElement("li");
      li.id = `${veld}-opt-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === actief));
      li.innerHTML = `<span class="ico"></span><span><span class="n"></span><small></small></span>`;
      li.querySelector(".ico").innerHTML = icoon(ICOON[g.type] || "plek");
      li.querySelector(".n").textContent = g.naam;
      li.querySelector("small").textContent = g.sub || "";
      li.addEventListener("pointerdown", (e) => { e.preventDefault(); kies(g); });
      lijst.appendChild(li);
    });
    open(items.length > 0);
    if (actief >= 0) { input.setAttribute("aria-activedescendant", `${veld}-opt-${actief}`); lijst.children[actief + (kopje ? 1 : 0)]?.scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  };
  const toonRecent = () => {
    const ander = staat[veld === "van" ? "naar" : "van"];
    const recent = opslag.lees("recent", []).filter((r) => r.place !== ander?.place);
    items = recent; kopje = recent.length ? "Recent" : ""; actief = -1; teken();
  };

  input.addEventListener("focus", () => { if (!input.value) toonRecent(); else input.select(); });
  input.addEventListener("input", () => {
    staat[veld] = null;
    input.classList.remove("gekozen");
    toonWis();
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return q ? sluit() : toonRecent();
    ctrl?.abort();
    timer = setTimeout(async () => {
      ctrl = new AbortController();
      try { items = await geocode(q, ctrl.signal); if (document.activeElement !== input) return; kopje = ""; actief = items.length ? 0 : -1; teken(); }
      catch (e) { if (e.name !== "AbortError") console.warn(e); }
    }, 180);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !items.length) {
      if (staat.van && staat.naar) { e.preventDefault(); $("form").requestSubmit(); }
      return;
    }
    if (!items.length) return;
    if (e.key === "ArrowDown") { actief = (actief + 1) % items.length; teken(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { actief = (actief - 1 + items.length) % items.length; teken(); e.preventDefault(); }
    else if (e.key === "Enter" || e.key === "Tab") { if (input.value || actief >= 0) { kies(items[Math.max(0, actief)]); if (e.key === "Enter") e.preventDefault(); } }
    else if (e.key === "Escape") sluit();
  });
  input.addEventListener("blur", () => {
    if (!staat[veld] && items.length && input.value.trim().length >= 2) kies(items[Math.max(0, actief)]);
    setTimeout(sluit, 120);
  });
  wis.addEventListener("click", () => { staat[veld] = null; input.value = ""; input.classList.remove("gekozen"); toonWis(); input.focus(); });

  return {
    // Getypt maar niets gekozen (snelle Enter): neem de beste treffer.
    async losOp() {
      const q = input.value.trim();
      if (staat[veld] || q.length < 2) return;
      clearTimeout(timer); ctrl?.abort();
      const [beste] = await geocode(q).catch(() => []);
      if (beste) { this.zet(beste); bewaarRecent(beste); }
    },
    zet(p) { staat[veld] = p; input.value = p ? p.naam : ""; input.classList.toggle("gekozen", !!p); toonWis(); },
  };
}
const velden = { van: autocomplete("van", "naar"), naar: autocomplete("naar", null) };

$("wissel").addEventListener("click", () => {
  const [a, b] = [staat.van, staat.naar];
  velden.van.zet(b); velden.naar.zet(a);
  $("wissel").classList.toggle("draai");
});

// ---------- laden ----------
const LAADTEKSTEN = [
  "Koudste perron zoeken…", "Intercity's afraden…", "Omweg via Lelystad overwegen…",
  "Buschauffeur in Drenthe bellen…", "Overstaptijd oprekken…", "Tochtigste wachthokje reserveren…",
  "Sprinter met de meeste tussenstops zoeken…", "Koffieautomaat op het perron laten storen…",
  "Even kijken of het via Zwolle kan…", "Seinstoring regelen…", "Wissels laten bevriezen…",
];
let laadTimer;
function laden(aan) {
  $("laden").hidden = !aan;
  $("plan").disabled = aan;
  $("plan").querySelector("span").textContent = aan ? "Bezig met verkutten…" : "Plan mijn kutreis";
  clearInterval(laadTimer);
  if (aan) {
    let i = Math.floor(Math.random() * LAADTEKSTEN.length);
    $("laadtekst").textContent = LAADTEKSTEN[i];
    laadTimer = setInterval(() => { i = (i + 1) % LAADTEKSTEN.length; $("laadtekst").textContent = LAADTEKSTEN[i]; }, 1500);
  }
}
function fout(tekst) {
  if (tekst && $("form").hidden) klapUit();
  $("fout").hidden = !tekst;
  $("fout").textContent = tekst || "";
  if (tekst) $("fout").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("annuleer").addEventListener("click", () => staat.zoekCtrl?.abort("gebruiker"));

// ---------- zoeken ----------
class ApiFout extends Error { constructor(status) { super("api " + status); this.status = status; } }

async function haalPlan(url, signal) {
  const cacheKey = "plan:" + url;
  try { const c = sessionStorage.getItem(cacheKey); if (c) return JSON.parse(c); } catch {}
  const res = await fetch(url, { signal });
  if (!res.ok) throw new ApiFout(res.status);
  const data = await res.json();
  try { sessionStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
  return data;
}

// De echte snelste reis, als meetlat. Eén keer per traject ophalen; mislukt het, dan schatten we.
const normalen = new Map();
function haalNormaal(van, naar, tijd) {
  const sleutel = van.place + "|" + naar.place;
  if (!normalen.has(sleutel)) {
    normalen.set(sleutel, haalPlan(normaalUrl({ van, naar, tijd }), AbortSignal.timeout?.(12000))
      .then((d) => snelste(d.itineraries || [], van, naar))
      .catch(() => { normalen.delete(sleutel); return schatNormaal(van, naar); }));
  }
  return normalen.get(sleutel);
}

async function zoek({ scroll = true } = {}) {
  fout("");
  document.activeElement?.blur?.();
  await Promise.all([velden.van.losOp(), velden.naar.losOp()]);
  if (!staat.van || !staat.naar) {
    const leeg = !staat.van ? "van" : "naar";
    $(leeg).focus();
    return toast("Kies eerst waar je " + (leeg === "van" ? "vandaan komt" : "heen wilt") + ".");
  }
  if (km(staat.van, staat.naar) < 1) return fout("Dat is minder dan een kilometer. Ga lopen. Of kies iets verder weg, dan kunnen wij er iets moois van maken.");

  const niveau = Number($("niveau").value);
  const tijd = gekozenTijd();

  staat.zoekCtrl?.abort("nieuw");
  const ctrl = new AbortController();
  staat.zoekCtrl = ctrl;
  const timeout = setTimeout(() => ctrl.abort("timeout"), 25000);

  laden(true);
  $("resultaat").hidden = true;
  $("actiebalk").hidden = true;
  document.body.classList.remove("heeft-balk");
  if (scroll) requestAnimationFrame(() => $("laden").scrollIntoView({ behavior: "smooth", block: "center" }));
  updateUrl(niveau, tijd);

  try {
    const { van, naar } = staat;
    const normaal = haalNormaal(van, naar, tijd);
    let reizen = [], gebruikt = null, laatsteFout = null;
    for (const p of pogingen(van, naar, niveau, staat.seed)) {
      try {
        const data = await haalPlan(planUrl({ van, naar, tijd, niveau, vias: p.vias, modes: p.modes }), ctrl.signal);
        reizen = rangschik(data.itineraries || [], van, naar, tijd, await normaal);
        if (reizen.length) { gebruikt = p; break; }
      } catch (e) {
        if (ctrl.signal.aborted) throw e;
        laatsteFout = e;
        if (e.status === 429) throw e;
      }
    }
    if (ctrl.signal.aborted) return;
    if (!reizen.length) throw laatsteFout || new Error("geen reis");
    staat.reizen = reizen.slice(0, 4).map((r, i) => ({ ...r, kutst: i === 0, vias: gebruikt.vias, nood: !!gebruikt.nood, niveau, tijd, van, naar }));
    staat.briefSeed = staat.seed;
    klapIn(niveau);
    tekenOpties();
    toon(staat.reizen[0]);
    kiesTab("reis");
    if (scroll) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  } catch (e) {
    const reden = ctrl.signal.reason;
    if (reden === "nieuw") return;
    if (reden === "gebruiker") { klapUit(); toast("Geannuleerd. Fietsen is ook kut, hoor."); return; }
    console.error(e);
    if (reden === "timeout") fout("De reisplanner doet er langer over dan een Sprinter naar Roodeschool. Probeer het zo nog eens, of kies een lager niveau.");
    else if (e.status === 429) fout("Te veel mensen willen tegelijk een kutreis. Wacht een minuutje en probeer het opnieuw. Goede oefening voor je overstap.");
    else fout("Zelfs wij konden hier geen reis van maken. Probeer een andere tijd, een ander niveau of een plek met iets meer OV.");
  } finally {
    clearTimeout(timeout);
    if (staat.zoekCtrl === ctrl) { laden(false); staat.zoekCtrl = null; }
  }
}

$("form").addEventListener("submit", (e) => { e.preventDefault(); zoek(); });
$("opnieuw").addEventListener("click", () => { staat.seed = nieuweSeed(); zoek(); });
$("kutter").addEventListener("click", () => {
  const n = Number($("niveau").value);
  if (n < 5) zetNiveau(n + 1); else toast("Kutter dan dit wordt het niet. Andere omweg dan maar.");
  staat.seed = nieuweSeed();
  zoek();
});

// Snelkeuzes
const UTRECHT = { naam: "Utrecht Centraal", place: "de-DELFI_000008400621", lat: 52.0894, lon: 5.10986, type: "STOP" };
const AMSTERDAM = { naam: "Amsterdam Centraal", place: "de-DELFI_000008400058", lat: 52.37919, lon: 4.89943, type: "STOP" };
const DENHAAG = { naam: "Den Haag Centraal", place: "nl-OpenOV_stoparea:18217", lat: 52.0809, lon: 4.3249, type: "STOP" };
const LEIDEN = { naam: "Leiden Centraal", place: "nl-OpenOV_stoparea:18039", lat: 52.1661, lon: 4.4819, type: "STOP" };
const ZWOLLE = { naam: "Zwolle", place: "nl-OpenOV_stoparea:18000", lat: 52.5048, lon: 6.0916, type: "STOP" };
const SNEL = [[UTRECHT, AMSTERDAM, 3], [LEIDEN, DENHAAG, 4], [DENHAAG, ZWOLLE, 5]];
document.querySelectorAll("[data-snel]").forEach((b) => b.addEventListener("click", () => {
  const [van, naar, niveau] = SNEL[Number(b.dataset.snel)];
  velden.van.zet(van); velden.naar.zet(naar);
  zetNiveau(niveau);
  zetDag("nu");
  staat.seed = nieuweSeed();
  zoek();
}));

// ---------- tonen ----------
function modeInfo(l) {
  const naam = naamVan(l);
  switch (l.mode) {
    case "BUS": return { cls: "bus", kort: naam, txt: `Bus ${naam}` };
    case "TRAM": return { cls: "tram", kort: naam, txt: `Tram ${naam}` };
    case "SUBWAY": return { cls: "metro", kort: naam, txt: `Metro ${naam}` };
    case "FERRY": return { cls: "veer", kort: "Veer", txt: "Veerpont" };
    default: return { cls: "trein", kort: naam, txt: naam };
  }
}
const chip = (m, tekst) => `<span class="m ${m.cls}">${icoon(m.cls)}${esc(tekst)}</span>`;
const overstapTekst = (n) => (n === 0 ? "geen overstap" : n === 1 ? "1 overstap" : `${n} overstappen`);

// Reismogelijkheden op vertrektijd, zoals je gewend bent. De slechtste staat al voor je klaar.
function tekenOpties() {
  const houder = $("r-opties");
  houder.innerHTML = "";
  houder.hidden = staat.reizen.length < 2;
  [...staat.reizen].sort((a, b) => new Date(a.it.startTime) - new Date(b.it.startTime)).forEach((r) => {
    const knop = document.createElement("button");
    knop.type = "button";
    knop.className = "reisoptie";
    knop.innerHTML = `<b>${hhmm(r.it.startTime)} → ${hhmm(r.it.endTime)}</b><span class="duur">${duurTekst(r.info.duur)}</span>
      <small>${overstapTekst(r.info.overstappen)}</small>${r.kutst ? `<span class="kutst">Kutst</span>` : ""}`;
    knop.addEventListener("click", () => toon(r));
    houder.appendChild(knop);
    r.knop = knop;
  });
}

function toon(r) {
  const { it, info, score, badges, stappen, vias, niveau, tijd, nood, van, naar } = r;
  staat.resultaat = r;
  staat.reizen.forEach((x) => x.knop.setAttribute("aria-pressed", String(x === r)));
  $("resultaat").hidden = false;
  $("r-opties").scrollLeft = r.knop.offsetLeft - 16; // mobiel: gekozen reis in beeld
  $("actiebalk").hidden = false;
  document.body.classList.add("heeft-balk");

  const dagen = Math.round((new Date(datum(it.endTime)) - new Date(datum(it.startTime))) / 864e5);
  $("r-vertrek").textContent = hhmm(it.startTime);
  $("r-aankomst").innerHTML = hhmm(it.endTime) + (dagen > 0 ? `<sup class="plusdag" title="${dagen === 1 ? "De volgende dag" : dagen + " dagen later"}">+${dagen}</sup>` : "");
  $("r-duur").textContent = duurTekst(info.duur);
  $("r-overstappen").textContent = overstapTekst(info.overstappen);

  const ritten = it.legs.filter((l) => l.mode !== "WALK");
  const sep = `<span class="sep" aria-hidden="true">›</span>`;
  $("r-modi").innerHTML = ritten.slice(0, 7).map((l) => { const m = modeInfo(l); return chip(m, m.kort); }).join(sep)
    + (ritten.length > 7 ? `${sep}<span class="m meer">+${ritten.length - 7}</span>` : "");
  $("r-omweg").textContent = vias.length ? `Via ${vias.map((v) => v.n).join(" en ")}. Waarom? Daarom.`
    : nood ? "Alleen met de bus lukte niet. Je krijgt een stoptrein als troostprijs." : "";

  const morgen = datum(it.startTime) !== datum(tijd);
  $("r-laat").hidden = info.voorWacht < 30;
  $("r-laat").textContent = `Je wilde om ${hhmm(tijd)} weg. Dat wordt ${morgen ? "de volgende dag " : ""}${hhmm(it.startTime)}.`;

  const extra = info.duur - info.normaal, k = info.kosten, n = frikandellen(k.extra);
  $("r-extra").innerHTML = extra > 0 ? `+${duurTekst(extra)}<small>normaal ${duurTekst(info.normaal)}</small>` : `Geen<small>kutter ging echt niet</small>`;
  $("r-kosten").innerHTML = `${euro(k.totaal)}<small>${k.extra < 0.5 ? "bijna gratis omrijden" : `${euro(k.extra)} extra${n ? `, ${n} ${n === 1 ? "frikandel" : "frikandellen"}` : ""}`}</small>`;
  $("r-label").textContent = `${kutLabel(score)} ${NIVEAUS[niveau].emoji}`;
  $("r-score").textContent = `${score}/100`;
  $("r-meter").style.setProperty("--score", "0%");
  requestAnimationFrame(() => requestAnimationFrame(() => { $("r-meter").style.setProperty("--score", score + "%"); }));

  tekenBadges(badges);
  tekenStappen(stappen);
  staat.weer = null;
  tekenBrief();
  laadWeer(r);

  // Legenda: alleen wat je op deze kaart ziet.
  const klassen = new Set(ritten.map((l) => modeInfo(l).cls));
  document.querySelector(".l-trein").hidden = !klassen.has("trein");
  document.querySelector(".l-bus").hidden = !klassen.has("bus");
  document.querySelector(".l-tram").hidden = !["tram", "metro", "veer"].some((k) => klassen.has(k));

  // Echte kaart; lukt dat niet (offline, CDN plat), dan een schets.
  const metKaart = (aan) => { $("r-kaart").hidden = !aan; $("r-vorm").toggleAttribute("hidden", aan); };
  metKaart(true);
  tekenKaart($("r-kaart"), it, van, naar, vias).catch((e) => { console.warn("kaart", e); tekenSchets($("r-vorm"), it, van, naar); metKaart(false); });
}

// ---------- planner in- en uitklappen ----------
function klapIn(niveau) {
  $("mini-route").textContent = `${staat.van.naam} → ${staat.naar.naam}`;
  $("mini-meta").textContent = `${NIVEAUS[niveau].naam}, ${staat.dag === "nu" ? "nu" : `${staat.dag === 1 ? "morgen " : ""}${$("tijd").value}`}`;
  $("planner-mini").hidden = false;
  $("form").hidden = true;
  $("snelkeuze").hidden = true;
  $("hero").classList.add("ingeklapt");
}
function klapUit() {
  $("planner-mini").hidden = true;
  $("form").hidden = false;
  $("snelkeuze").hidden = false;
  $("hero").classList.remove("ingeklapt");
  window.scrollTo({ top: 0, behavior: "smooth" });
}
$("planner-mini").addEventListener("click", klapUit);

// ---------- tabs ----------
const TABS = ["reis", "badges", "brief"];
function kiesTab(naam, focus = false) {
  TABS.forEach((t) => {
    const knop = $("tab-" + t), aan = t === naam;
    knop.setAttribute("aria-selected", String(aan));
    knop.tabIndex = aan ? 0 : -1;
    $("paneel-" + t).hidden = !aan;
    if (aan && focus) knop.focus();
  });
}
TABS.forEach((t, i) => {
  const knop = $("tab-" + t);
  knop.addEventListener("click", () => kiesTab(t));
  knop.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") kiesTab(TABS[(i + 1) % TABS.length], true);
    if (e.key === "ArrowLeft") kiesTab(TABS[(i + TABS.length - 1) % TABS.length], true);
  });
});

function tekenBadges(badges) {
  $("r-badges").innerHTML = "";
  $("badge-teller").textContent = "";
  badges.forEach((b, i) => voegBadgeToe(b, i));
}
function voegBadgeToe(b, i = $("r-badges").children.length) {
  const li = document.createElement("li");
  li.style.animationDelay = Math.min(i, 8) * 0.07 + "s";
  li.innerHTML = `<div class="e"></div><div><b></b><span></span></div>`;
  li.querySelector(".e").textContent = b.e;
  li.querySelector("b").textContent = b.t;
  li.querySelector("span").textContent = b.u;
  $("r-badges").appendChild(li);
  $("badge-teller").textContent = $("r-badges").children.length;
}

const KOFFIE = ["Haal koffie.", "Haal nog een koffie.", "Je kent de kiosk nu bij naam.", "Overweeg een hobby.", "Nog even volhouden."];
function tekenStappen(stappen) {
  const ol = $("r-stappen");
  ol.innerHTML = "";
  const voeg = (cls, html) => { const li = document.createElement("li"); li.className = cls; li.innerHTML = html; ol.appendChild(li); return li; };
  let overstapNr = 0, koffie = 0;
  for (const s of stappen) {
    if (s.soort === "lopen") {
      voeg("lopen", `<div class="sub">${s.min} min lopen naar ${esc(s.naar)}</div>`);
    } else if (s.soort === "overstap") {
      const grap = s.min >= 25 ? ". " + KOFFIE[Math.min(koffie++, KOFFIE.length - 1)] : s.min <= 3 ? ". Rennen!" : "";
      const anders = s.naar !== s.waar ? ` naar ${esc(s.naar)}` : "";
      voeg("overstap", `<div class="sub">Overstap${anders}: <span class="wacht">${s.min} min</span>${grap}</div><span class="weer" data-weer="${overstapNr++}"></span>`);
    } else {
      const l = s.leg, m = modeInfo(l);
      const perron = /RAIL|SUBURBAN/.test(l.mode) ? "spoor" : "perron";
      const spoor = (x) => (x.track ? `${perron} ${esc(x.track)}` : "");
      const tussen = (l.intermediateStops || []).length;
      voeg(`rit ${m.cls}`, `
        <div class="stap-regel"><time>${hhmm(l.startTime)}</time><b>${esc(l.from.name)}</b><span class="spoor-nr">${spoor(l.from)}</span></div>
        <div class="rit-info">${chip(m, m.txt)}
          <div class="sub">richting ${esc(l.headsign || l.to.name)}${l.agencyName ? " · " + esc(l.agencyName) : ""}${tussen ? ` · ${tussen} ${tussen === 1 ? "tussenstop" : "tussenstops"}` : ""}</div></div>
        <div class="stap-regel"><time>${hhmm(l.endTime)}</time><b>${esc(l.to.name)}</b><span class="spoor-nr">${spoor(l.to)}</span></div>`);
    }
  }
}

async function laadWeer(r) {
  const overstappen = r.stappen.filter((s) => s.soort === "overstap");
  if (!overstappen.length) return;
  try {
    const weer = await haalWeer(overstappen.map((s) => ({ lat: s.lat, lon: s.lon, tijd: s.tijd })));
    if (staat.resultaat !== r) return; // intussen nieuwe zoekopdracht
    const verteld = new Set(); // elk grapje hoogstens één keer
    weer.forEach((w, i) => {
      const el = document.querySelector(`.weer[data-weer="${i}"]`);
      if (el && w) el.textContent = `${weerTekst(w)}.${verteld.has(w.grap) ? "" : " " + w.grap}`;
      if (w) verteld.add(w.grap);
    });
    // Weer bij de langste overstap: voor de brief en een badge.
    const lw = r.info.langsteWacht;
    const idx = overstappen.findIndex((s) => s.waar === lw.waar && s.min === lw.min);
    const w = weer[idx];
    if (w) {
      staat.weer = { ...w, waar: lw.waar, min: lw.min };
      tekenBrief();
      if (lw.min >= 10 && (w.temp <= 5 || w.regen >= 0.5 || w.wind >= 35 || [71, 73, 75, 77, 85, 86, 95, 96, 99].includes(w.code)))
        voegBadgeToe({ e: w.emoji, t: "Weerbarstig", u: `${lw.min} minuten in ${lw.waar} bij ${w.temp}°C (${w.tekst}).` });
    }
  } catch (e) { console.warn("weer", e); }
}

// ---------- excuusbrief ----------
function tekenBrief() {
  const r = staat.resultaat;
  if (!r) return;
  $("r-brief").textContent = briefTekst({ ...r, weer: staat.weer, seed: staat.briefSeed });
}
$("brief-nieuw").addEventListener("click", () => { staat.briefSeed = nieuweSeed(); tekenBrief(); });
$("brief-kopieer").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("r-brief").textContent); toast("Brief gekopieerd. Succes met je baas."); }
  catch { toast("Kopiëren lukte niet. Selecteer de tekst even zelf."); }
});
$("brief-plaatje").addEventListener("click", async () => {
  const blob = await maakBriefPlaatje($("r-brief").textContent);
  await deelOfDownload(blob, "excuusbrief.png", "Mijn excuusbrief, met dank aan maakmijnreisextrakut.nl");
});

// ---------- URL-staat ----------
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
  // Routepagina's (/utrecht-amsterdam/) hebben een vooraf ingevuld traject, maar zoeken pas na een klik.
  const vooraf = $("form").dataset.prefill;
  if (vooraf && !p.get("van")) {
    try {
      const v = JSON.parse(vooraf);
      velden.van.zet(v.van); velden.naar.zet(v.naar);
      zetNiveau(v.k || 3, { tril: false });
    } catch {}
    zetDag("nu");
    return false;
  }
  const punt = (place, naam, ll) => {
    if (!place || !naam || !ll) return null;
    const [lat, lon] = ll.split(",").map(Number);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { place, naam, lat, lon, type: "STOP" } : null;
  };
  velden.van.zet(punt(p.get("van"), p.get("vn"), p.get("va")));
  velden.naar.zet(punt(p.get("naar"), p.get("nn"), p.get("na")));
  zetNiveau(Number(p.get("k")) || opslag.lees("niveau", 3), { tril: false });
  if (p.get("s")) staat.seed = Number(p.get("s")) || staat.seed;
  const t = p.get("t") ? new Date(p.get("t") + "Z") : null;
  if (t && t > new Date()) {
    const dagen = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
    if (dagen <= 1) { zetDag(dagen); zetTijdVeld(t); } else zetDag("nu");
  } else zetDag("nu");
  return !!(staat.van && staat.naar);
}

// ---------- delen ----------
function deelTekst() {
  const r = staat.resultaat;
  return `Ik ga van ${r.van.naam} naar ${r.naar.naam} in ${duurTekst(r.info.duur)} (normaal ${duurTekst(r.info.normaal)}) voor ± ${euro(r.info.kosten.totaal)}. Kutheid: ${r.score}/100 ${NIVEAUS[r.niveau].emoji}`;
}

async function deelOfDownload(blob, naam, tekst) {
  const file = new File([blob], naam, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: tekst + "\n" + location.href }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = naam;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast("Plaatje gedownload.");
}

const paneel = $("deelpaneel");
$("deel").addEventListener("click", () => paneel.showModal());
$("deel-sluit").addEventListener("click", () => paneel.close());
paneel.addEventListener("click", (e) => { if (e.target === paneel) paneel.close(); });
["deel-wa", "deel-kaart", "kopieer"].forEach((id) => $(id).addEventListener("click", () => setTimeout(() => paneel.close(), 150)));

$("deel-wa").addEventListener("click", () => {
  window.open("https://wa.me/?text=" + encodeURIComponent(deelTekst() + "\n" + location.href), "_blank", "noopener");
});
$("kopieer").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(location.href); toast("Link gekopieerd. Verspreid de ellende."); }
  catch { prompt("Kopieer deze link:", location.href); }
});
$("deel-kaart").addEventListener("click", async () => {
  const r = staat.resultaat;
  const beeld = await kaartBeeld(470 / 952); // zelfde verhouding als het kaartvak op het deelkaartje
  const blob = await maakKaartje({ ...r, niveauInfo: NIVEAUS[r.niveau], kaartBeeld: beeld });
  await deelOfDownload(blob, "mijn-kutreis.png", deelTekst());
});

// ---------- start ----------
if (leesUrl()) zoek({ scroll: false });
