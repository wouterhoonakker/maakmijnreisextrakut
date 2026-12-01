import { NIVEAUS, kiesOmwegen, planUrl, pogingen, geocode, slechtste, kutLabel, duurTekst, naamVan, km, euro, frikandellen } from "./kut.js";
import { maakKaartje } from "./kaartje.js";
import { haalWeer, weerTekst } from "./weer.js";
import { briefTekst, maakBriefPlaatje } from "./brief.js";
import { tekenKaart, kaartResize, kaartBeeld } from "./kaart.js";

const $ = (id) => document.getElementById(id);
const TZ = "Europe/Amsterdam";
const tijdFmt = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const datumFmt = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
const hhmm = (s) => tijdFmt.format(new Date(s));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const staat = { van: null, naar: null, seed: nieuweSeed(), dag: "nu", resultaat: null, zoekCtrl: null, weer: null, briefSeed: 1 };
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
function zetNiveau(n, { pop = true } = {}) {
  n = Math.min(5, Math.max(1, Number(n) || 3));
  const cfg = NIVEAUS[n];
  const slider = $("niveau");
  slider.value = n;
  slider.style.setProperty("--pct", ((n - 1) / 4) * 100 + "%");
  slider.setAttribute("aria-valuetext", cfg.naam);
  $("niveau-emoji").textContent = cfg.emoji;
  $("niveau-naam").textContent = cfg.naam;
  $("niveau-tekst").textContent = cfg.uitleg;
  document.querySelectorAll(".ticks button").forEach((b) => b.classList.toggle("aan", Number(b.dataset.niveau) === n));
  if (pop) {
    const pil = $("niveau-pil");
    pil.classList.remove("pop"); void pil.offsetWidth; pil.classList.add("pop");
    navigator.vibrate?.(8);
  }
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
const ICOON = { STOP: "🚉", ADDRESS: "🏠", PLACE: "📍" };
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
      li.querySelector(".ico").textContent = ICOON[g.type] || "📍";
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
    timer = setTimeout(async () => {
      ctrl?.abort(); ctrl = new AbortController();
      try { items = await geocode(q, ctrl.signal); kopje = ""; actief = items.length ? 0 : -1; teken(); }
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

  return { zet(p) { staat[veld] = p; input.value = p ? p.naam : ""; input.classList.toggle("gekozen", !!p); toonWis(); } };
}
const velden = { van: autocomplete("van", "naar"), naar: autocomplete("naar", null) };

$("wissel").addEventListener("click", () => {
  const [a, b] = [staat.van, staat.naar];
  velden.van.zet(b); velden.naar.zet(a);
  $("wissel").classList.toggle("draai");
});

// ---------- laden ----------
const LAADTEKSTEN = [
  "Koudste perron zoeken…", "Intercity's wegfilteren…", "Omweg via Lelystad overwegen…",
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

async function zoek({ scroll = true } = {}) {
  fout("");
  document.activeElement?.blur?.();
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
    const vias = kiesOmwegen(staat.van, staat.naar, niveau, staat.seed) || [];
    let beste = null, gebruikt = null, laatsteFout = null;
    for (const p of pogingen(niveau, vias)) {
      try {
        const data = await haalPlan(planUrl({ van: staat.van, naar: staat.naar, tijd, niveau, vias: p.vias, modes: p.modes }), ctrl.signal);
        beste = slechtste(data.itineraries || [], staat.van, staat.naar, tijd);
        if (beste) { gebruikt = p; break; }
      } catch (e) {
        if (ctrl.signal.aborted) throw e;
        laatsteFout = e;
        if (e.status === 429) throw e;
      }
    }
    if (!beste) throw laatsteFout || new Error("geen reis");
    staat.resultaat = { ...beste, vias: gebruikt.vias, nood: !!gebruikt.nood, niveau, tijd };
    staat.briefSeed = staat.seed;
    toon(staat.resultaat, { scroll });
  } catch (e) {
    const reden = ctrl.signal.reason;
    if (reden === "nieuw") return;
    if (reden === "gebruiker") { toast("Geannuleerd. Fietsen is ook kut, hoor."); return; }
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
const SNEL = [
  [{ naam: "Utrecht Centraal", place: "de-DELFI_000008400621", lat: 52.0894, lon: 5.10986, type: "STOP" }, { naam: "Amsterdam Centraal", place: "de-DELFI_000008400058", lat: 52.37919, lon: 4.89943, type: "STOP" }, 3],
  [{ naam: "Den Haag Centraal", place: "nl-OpenOV_stoparea:18217", lat: 52.0809, lon: 4.3249, type: "STOP" }, { naam: "Zwolle", place: "nl-OpenOV_stoparea:18000", lat: 52.5048, lon: 6.0916, type: "STOP" }, 5],
  [{ naam: "Leiden Centraal", place: "nl-OpenOV_stoparea:18039", lat: 52.1661, lon: 4.4819, type: "STOP" }, { naam: "Den Haag Centraal", place: "nl-OpenOV_stoparea:18217", lat: 52.0809, lon: 4.3249, type: "STOP" }, 4],
];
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
    case "BUS": return { cls: "bus", kort: `🚌 ${naam}`, txt: `🚌 Bus ${naam}` };
    case "TRAM": return { cls: "tram", kort: `🚊 ${naam}`, txt: `🚊 Tram ${naam}` };
    case "SUBWAY": return { cls: "metro", kort: `🚇 ${naam}`, txt: `🚇 Metro ${naam}` };
    case "FERRY": return { cls: "veer", kort: "⛴️", txt: `⛴️ Veer ${naam}` };
    default: return { cls: "trein", kort: `🚆 ${/sprinter/i.test(naam) ? "SPR" : /intercity/i.test(naam) ? "IC" : naam}`, txt: `🚆 ${naam || "Trein"}` };
  }
}

function toon(r, { scroll = true } = {}) {
  const { it, info, score, badges, stappen, vias, niveau, tijd, nood } = r;
  $("resultaat").hidden = false;
  $("actiebalk").hidden = false;
  document.body.classList.add("heeft-balk");

  $("r-vertrek").textContent = hhmm(it.startTime);
  $("r-aankomst").textContent = hhmm(it.endTime);
  const dagen = Math.round((new Date(new Date(it.endTime).toLocaleDateString("en-CA", { timeZone: TZ })) - new Date(new Date(it.startTime).toLocaleDateString("en-CA", { timeZone: TZ }))) / 864e5);
  if (dagen > 0) $("r-aankomst").insertAdjacentHTML("beforeend", `<sup class="plusdag" title="Je komt ${dagen === 1 ? "de volgende dag" : dagen + " dagen later"} aan">+${dagen}</sup>`);
  $("r-duur").textContent = duurTekst(info.duur);
  $("r-overstappen").textContent = info.overstappen === 1 ? "1 overstap" : `${info.overstappen} overstappen`;

  const modi = $("r-modi");
  modi.innerHTML = "";
  const ritten = it.legs.filter((l) => l.mode !== "WALK");
  ritten.slice(0, 7).forEach((l, i) => {
    if (i) modi.insertAdjacentHTML("beforeend", `<span class="sep" aria-hidden="true">›</span>`);
    const m = modeInfo(l);
    const el = document.createElement("span");
    el.className = "m " + m.cls; el.textContent = m.kort;
    modi.appendChild(el);
  });
  if (ritten.length > 7) modi.insertAdjacentHTML("beforeend", `<span class="sep" aria-hidden="true">›</span><span class="m meer">+${ritten.length - 7}</span>`);

  const laat = $("r-laat");
  laat.hidden = info.voorWacht < 30;
  if (info.voorWacht >= 30) laat.textContent = `⏰ Je wilde om ${hhmm(tijd)} weg. De eerste kutreis gaat pas om ${hhmm(it.startTime)}.`;

  const extra = info.duur - info.normaal;
  $("r-extra").innerHTML = extra > 5
    ? `+${duurTekst(extra)}<small>normaal ±${duurTekst(info.normaal)}</small>`
    : `±0<small>harder kon niet</small>`;
  const k = info.kosten, n = frikandellen(k.extra);
  $("r-kosten").innerHTML = k.extra >= 0.5
    ? `${euro(k.totaal)}<small>+${euro(k.extra)}${k.totaal > 60 ? " · 🎫 dagkaart!" : n ? ` · 🌭×${n}` : ""}</small>`
    : `${euro(k.totaal)}<small>bijna gratis</small>`;
  $("r-score").innerHTML = `${score}<small>van de 100</small>`;
  $("r-meter").style.width = "0";
  requestAnimationFrame(() => requestAnimationFrame(() => { $("r-meter").style.width = score + "%"; }));
  $("r-label").textContent = kutLabel(score) + " " + NIVEAUS[niveau].emoji;
  $("r-omweg").textContent = vias.length
    ? `· via ${vias.map((v) => v.n).join(" en ")}. Waarom? Daarom.`
    : nood ? "· alleen bus lukte niet, dus een stoptrein als troostprijs." : "";

  tekenBadges(badges);
  tekenVorm($("r-vorm"), it, staat.van, staat.naar);
  tekenStappen(stappen);
  staat.weer = null;
  tekenBrief();
  laadWeer(r);
  kiesTab("reis");
  klapIn(niveau);
  // Echte kaart; lukt dat niet (offline, CDN plat), dan de schets.
  $("r-kaart").hidden = false; $("r-vorm").hidden = true;
  tekenKaart($("r-kaart"), it, staat.van, staat.naar, vias).catch((e) => {
    console.warn("kaart", e);
    $("r-kaart").hidden = true; $("r-vorm").hidden = false;
  });

  if (scroll) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
}

// ---------- planner in- en uitklappen ----------
function klapIn(niveau) {
  $("mini-route").textContent = `${staat.van.naam} → ${staat.naar.naam}`;
  $("mini-meta").textContent = `${NIVEAUS[niveau].emoji} ${NIVEAUS[niveau].naam} · ${staat.dag === "nu" ? "nu" : $("tijd").value}`;
  $("planner-mini").hidden = false;
  $("planner-mini").setAttribute("aria-expanded", "false");
  $("form").hidden = true;
  $("snelkeuze").hidden = true;
  document.querySelector(".hero").classList.add("ingeklapt");
}
function klapUit() {
  $("planner-mini").hidden = true;
  $("form").hidden = false;
  $("snelkeuze").hidden = false;
  document.querySelector(".hero").classList.remove("ingeklapt");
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
    if (aan && t === "reis") requestAnimationFrame(kaartResize);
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

function tekenStappen(stappen) {
  const ol = $("r-stappen");
  ol.innerHTML = "";
  const voeg = (cls, html) => { const li = document.createElement("li"); li.className = cls; li.innerHTML = html; ol.appendChild(li); return li; };
  let overstapNr = 0;
  for (const s of stappen) {
    if (s.soort === "lopen") {
      voeg("lopen", `<div class="sub">🚶 ${s.min} min lopen · ${esc(s.naar)}</div>`);
    } else if (s.soort === "overstap") {
      const grap = s.min >= 25 ? " ☕" : s.min <= 3 ? " 🏃 rennen!" : "";
      const anders = s.naar !== s.waar ? ` → ${esc(s.naar)}` : "";
      voeg("overstap", `<div class="sub">Overstap${anders} · <span class="wacht">${s.min} min</span>${grap}</div><span class="weer" data-weer="${overstapNr++}"></span>`);
    } else {
      const l = s.leg, m = modeInfo(l);
      const perron = /RAIL|SUBURBAN/.test(l.mode) ? "spoor" : "perron";
      const spoor = (x) => (x.track ? `${perron} ${esc(x.track)}` : "");
      const tussen = (l.intermediateStops || []).length;
      voeg(`rit ${m.cls}`, `
        <div class="stap-regel"><time>${hhmm(l.startTime)}</time><b>${esc(l.from.name)}</b><span class="spoor-nr">${spoor(l.from)}</span></div>
        <div class="rit-info"><span class="chip-modus ${m.cls}">${esc(m.txt)}</span>
          <div class="sub">richting ${esc(l.headsign || l.to.name)}${l.agencyName ? " · " + esc(l.agencyName) : ""}${tussen ? ` · ${tussen} ${tussen === 1 ? "tussenstop" : "tussenstops"}` : ""}${l.from.track ? `<span class="spoor-mob"> · ${spoor(l.from)}</span>` : ""}</div></div>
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
    weer.forEach((w, i) => {
      const el = document.querySelector(`.weer[data-weer="${i}"]`);
      if (el && w) el.textContent = `${weerTekst(w)} · ${w.grap}`;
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
  $("r-brief").textContent = briefTekst({ ...r, van: staat.van, naar: staat.naar, weer: staat.weer, seed: staat.briefSeed });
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

// ---------- vorm ----------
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
  const p = vormPunten(it, van, naar, 400, 260, 24);
  const a = p[0], b = p[p.length - 1];
  const pad = p.map((q) => q.join(",")).join(" ");
  const lengte = Math.ceil(p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0));
  svg.innerHTML = `
    <line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#5c6276" stroke-width="2" stroke-dasharray="6 6"/>
    <polyline points="${pad}" fill="none" stroke="#07226b" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" opacity=".2"/>
    <polyline points="${pad}" fill="none" stroke="#ffc917" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"
      stroke-dasharray="${lengte}" stroke-dashoffset="0">
      <animate attributeName="stroke-dashoffset" from="${lengte}" to="0" dur="1.6s" fill="freeze"/>
    </polyline>
    <circle cx="${a[0]}" cy="${a[1]}" r="8" fill="#0f9c4a" stroke="#fff" stroke-width="2"/>
    <circle cx="${b[0]}" cy="${b[1]}" r="8" fill="#db0029" stroke="#fff" stroke-width="2"/>`;
}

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
      zetNiveau(v.k || 3, { pop: false });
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
  zetNiveau(Number(p.get("k")) || opslag.lees("niveau", 3), { pop: false });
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
  return `Ik ga van ${staat.van.naam} naar ${staat.naar.naam} in ${duurTekst(r.info.duur)} (normaal ±${duurTekst(r.info.normaal)}) voor ± ${euro(r.info.kosten.totaal)}. Kutheid: ${r.score}/100 ${NIVEAUS[r.niveau].emoji}`;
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
  const blob = await maakKaartje({ ...r, van: staat.van, naar: staat.naar, niveauInfo: NIVEAUS[r.niveau], vormPunten, kaartBeeld: beeld });
  await deelOfDownload(blob, "mijn-kutreis.png", deelTekst());
});

// ---------- start ----------
if (leesUrl()) zoek({ scroll: false });
