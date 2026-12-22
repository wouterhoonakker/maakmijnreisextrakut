#!/usr/bin/env python3
"""Bouwt de homepage, alle routepagina's, de ranglijst, de 404 en de sitemap uit templates/pagina.html.

Gebruik:  python3 scripts/bouw.py            (gebruikt de cache voor voorbeeldreizen)
          python3 scripts/bouw.py --vers     (haalt alle voorbeeldreizen opnieuw op)

Per route doet het script twee /plan-calls bij Transitous (normaal + kut), soms een paar meer. De resultaten
komen in scripts/cache.json zodat een herbouw geen API-verkeer kost.
"""
import datetime as dt
import hashlib
import html
import json
import math
import random
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
TEMPLATE = ROOT / "templates" / "pagina.html"
CACHE = ROOT / "scripts" / "cache.json"
SITE = "https://maakmijnreisextrakut.nl"
API = "https://api.transitous.org"
UA = "maakmijnreisextrakut.nl-bouw/1.0 (+https://maakmijnreisextrakut.nl; hallo@maakmijnreisextrakut.nl)"
TZ = ZoneInfo("Europe/Amsterdam")

# slug, korte naam van, korte naam naar, stationsnaam van, stationsnaam naar
ROUTES = [
    ("utrecht-amsterdam", "Utrecht", "Amsterdam", "Utrecht Centraal", "Amsterdam Centraal"),
    ("amsterdam-rotterdam", "Amsterdam", "Rotterdam", "Amsterdam Centraal", "Rotterdam Centraal"),
    ("den-haag-amsterdam", "Den Haag", "Amsterdam", "Den Haag Centraal", "Amsterdam Centraal"),
    ("rotterdam-den-haag", "Rotterdam", "Den Haag", "Rotterdam Centraal", "Den Haag Centraal"),
    ("amsterdam-schiphol", "Amsterdam", "Schiphol", "Amsterdam Centraal", "Schiphol Airport"),
    ("utrecht-rotterdam", "Utrecht", "Rotterdam", "Utrecht Centraal", "Rotterdam Centraal"),
    ("utrecht-den-haag", "Utrecht", "Den Haag", "Utrecht Centraal", "Den Haag Centraal"),
    ("amsterdam-groningen", "Amsterdam", "Groningen", "Amsterdam Centraal", "Groningen"),
    ("utrecht-eindhoven", "Utrecht", "Eindhoven", "Utrecht Centraal", "Eindhoven Centraal"),
    ("amsterdam-eindhoven", "Amsterdam", "Eindhoven", "Amsterdam Centraal", "Eindhoven Centraal"),
    ("haarlem-amsterdam", "Haarlem", "Amsterdam", "Haarlem", "Amsterdam Centraal"),
    ("leiden-den-haag", "Leiden", "Den Haag", "Leiden Centraal", "Den Haag Centraal"),
    ("utrecht-nijmegen", "Utrecht", "Nijmegen", "Utrecht Centraal", "Nijmegen"),
    ("arnhem-utrecht", "Arnhem", "Utrecht", "Arnhem Centraal", "Utrecht Centraal"),
    ("amsterdam-zwolle", "Amsterdam", "Zwolle", "Amsterdam Centraal", "Zwolle"),
    ("den-haag-zwolle", "Den Haag", "Zwolle", "Den Haag Centraal", "Zwolle"),
    ("groningen-maastricht", "Groningen", "Maastricht", "Groningen", "Maastricht"),
    ("amsterdam-almere", "Amsterdam", "Almere", "Amsterdam Centraal", "Almere Centrum"),
    ("rotterdam-breda", "Rotterdam", "Breda", "Rotterdam Centraal", "Breda"),
    ("amersfoort-amsterdam", "Amersfoort", "Amsterdam", "Amersfoort Centraal", "Amsterdam Centraal"),
    ("tilburg-breda", "Tilburg", "Breda", "Tilburg", "Breda"),
    ("tilburg-utrecht", "Tilburg", "Utrecht", "Tilburg", "Utrecht Centraal"),
    ("delft-rotterdam", "Delft", "Rotterdam", "Delft", "Rotterdam Centraal"),
    ("leeuwarden-zwolle", "Leeuwarden", "Zwolle", "Leeuwarden", "Zwolle"),
    ("enschede-amsterdam", "Enschede", "Amsterdam", "Enschede", "Amsterdam Centraal"),
    ("maastricht-eindhoven", "Maastricht", "Eindhoven", "Maastricht", "Eindhoven Centraal"),
    ("hilversum-utrecht", "Hilversum", "Utrecht", "Hilversum", "Utrecht Centraal"),
    ("dordrecht-rotterdam", "Dordrecht", "Rotterdam", "Dordrecht", "Rotterdam Centraal"),
    ("alkmaar-amsterdam", "Alkmaar", "Amsterdam", "Alkmaar", "Amsterdam Centraal"),
    ("apeldoorn-utrecht", "Apeldoorn", "Utrecht", "Apeldoorn", "Utrecht Centraal"),
]

TRAAG = ["REGIONAL_RAIL", "SUBURBAN", "BUS", "TRAM", "SUBWAY", "FERRY"]
GEWOON = ["LONG_DISTANCE", *TRAAG]  # zelfde als OV_MODES in public/kut.js: geen ICE, geen FlixBus
# Alle voorbeelden op niveau "Echt kut" (3), gelijk aan NIVEAUS[3] in public/kut.js.
NIVEAU = 3
STAY, PLUS, FACTOR = 18, 8, 1.5


def omweg_venster(d):
    return max(15, 0.6 * d), max(60, 1.5 * d)


# ---------------------------------------------------------------- helpers
def get(path, **params):
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


def km(a, b):
    rad = math.pi / 180
    dlat, dlon = (b["lat"] - a["lat"]) * rad, (b["lon"] - a["lon"]) * rad
    h = math.sin(dlat / 2) ** 2 + math.cos(a["lat"] * rad) * math.cos(b["lat"] * rad) * math.sin(dlon / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def nette_naam(naam):
    m = re.match(r"^([^,]+),\s*(.+)$", naam or "")
    return m.group(2) if m and m.group(2).lower().startswith(m.group(1).lower()) else naam


def duur(m):
    u, r = divmod(int(m), 60)
    return f"{u}u{r:02d}" if u else f"{r} min"


def omweg_stations():
    tekst = (PUBLIC / "stations.js").read_text()
    return [json.loads(regel.strip().rstrip(",")) for regel in tekst.splitlines() if regel.strip().startswith("{")]


def kale_naam(naam):
    return re.sub(r"[^a-z0-9]+", " ", naam.lower()).strip()


def treinstations(term):
    return [g for g in get("/api/v1/geocode", text=term, type="STOP")
            if g.get("type") == "STOP" and g.get("country") == "NL" and "REGIONAL_RAIL" in (g.get("modes") or [])]


def zoek_station(term):
    for g in treinstations(term):
        if kale_naam(g["name"]) == kale_naam(term):
            return {"naam": term, "place": g["id"], "lat": round(g["lat"], 5), "lon": round(g["lon"], 5), "type": "STOP"}
    raise SystemExit(f"Geen station gevonden voor {term!r}")


def ververs_stations():
    """Halte-ID's bij Transitous veranderen soms. Zoek ze opnieuw op en schrijf stations.js."""
    def nieuw(s):
        dichtbij = [g for g in treinstations(s["n"]) if km(g, s) < 1.5]
        if any(g["id"] == s["id"] for g in dichtbij):
            return s
        if not dichtbij:
            print(f"  ! {s['n']} niet teruggevonden, vervalt als omweg")
            return None
        g = min(dichtbij, key=lambda g: km(g, s))
        print(f"  ~ {s['n']}: {s['id']} → {g['id']}")
        return {**s, "id": g["id"]}

    with ThreadPoolExecutor(4) as pool:
        stations = [s for s in pool.map(nieuw, omweg_stations()) if s]
    (PUBLIC / "stations.js").write_text(
        "// Omwegstations: naam, Transitous stop-id, coördinaten. Bijgewerkt door scripts/bouw.py --vers\n"
        "export const OMWEG_STATIONS = [\n"
        + ",\n".join("  " + json.dumps(s, ensure_ascii=False) for s in stations) + "\n];\n")


def kies_omweg(van, naar, seed):
    r = random.Random(seed)
    d = km(van, naar)
    lo, hi = omweg_venster(d)
    kandidaten = [s for s in omweg_stations() if km(s, van) > 6 and km(s, naar) > 6]
    omrijden = lambda s: km(van, s) + km(s, naar) - d
    goed = [s for s in kandidaten if lo <= omrijden(s) <= hi]
    return r.choice(goed or sorted(kandidaten, key=lambda s: abs(omrijden(s) - lo))[:5])


def reisdag():
    """Een gewone dinsdag, minstens twee weken vooruit (dus niet in de kerstdagen)."""
    d = dt.datetime.now(TZ) + dt.timedelta(days=14)
    d += dt.timedelta(days=(1 - d.weekday()) % 7)
    return d.replace(hour=8, minute=0, second=0, microsecond=0)


def plan(van, naar, tijd, modes, vias=(), stay=0, plus=0, factor=1.0, aantal=5):
    p = dict(fromPlace=van["place"], toPlace=naar["place"], time=tijd, numItineraries=aantal,
             transitModes=",".join(modes), additionalTransferTime=plus, transferTimeFactor=factor)
    if vias:
        p["via"] = ",".join(v["id"] for v in vias)
        p["viaMinimumStay"] = ",".join(str(stay) for _ in vias)
    time.sleep(0.5)  # rustig aan voor de vrijwilligers van Transitous
    return get("/api/v5/plan", **p).get("itineraries", [])


# ---- kosten: zelfde schatting als kosten() in public/kut.js ----
def trein_prijs(afstand):
    prijs, rest = 2.6, min(afstand, 250)
    for stuk, per_km in [(40, 0.183), (40, 0.165), (20, 0.14), (100, 0.1), (50, 0.05)]:
        x = min(rest, stuk)
        prijs += x * per_km
        rest -= x
        if rest <= 0:
            break
    return prijs


def bus_prijs(afstand):
    return 1.15 + afstand * 0.2


def leg_afstand(l):
    pts = [p for p in [l["from"], *(l.get("intermediateStops") or []), l["to"]] if "lat" in p]
    return sum(km(pts[i - 1], pts[i]) for i in range(1, len(pts))) * 1.1


def kosten(it):
    ov = [l for l in it["legs"] if l["mode"] not in ("WALK", "BIKE", "CAR")]
    trein = lambda l: "RAIL" in l["mode"] or l["mode"] == "SUBURBAN"
    tijd = lambda s: dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    ritten = []
    for i, l in enumerate(ov):
        v = ov[i - 1] if i else None
        wacht = (tijd(l["startTime"]) - tijd(v["endTime"])).total_seconds() / 60 if v else 0
        zelfde = v and trein(l) == trein(v) and l.get("agencyName", "") == v.get("agencyName", "") and (trein(l) or wacht <= 35)
        if zelfde:
            ritten[-1]["km"] += leg_afstand(l)
        else:
            ritten.append({"trein": trein(l), "km": leg_afstand(l)})
    totaal = sum(trein_prijs(r["km"]) if r["trein"] else bus_prijs(r["km"]) for r in ritten)
    return round(totaal, 1)


def euro(x):
    return f"€ {x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


TREINSOORT = [(r"sprinter|spr\b|s\s?\d", "Sprinter"), (r"intercity|icd?\b|icd?\s?\d|ecc?\b|eurocity", "Intercity"),
              (r"(rs|rb|stoptrein)\s?\d*", "Stoptrein"), (r"(re|sneltrein)\s?\d*", "Sneltrein")]


def trein_naam(naam):
    """Zelfde vertaling als naamVan() in public/kut.js: S45 wordt Sprinter."""
    return next((soort for patroon, soort in TREINSOORT if re.match(patroon, naam, re.I)), naam or "Trein")


def samenvatting(it):
    legs = [l for l in it["legs"] if l["mode"] not in ("WALK", "BIKE", "CAR")]
    stappen, langste = [], (0, "")
    for i, l in enumerate(legs):
        naam = l.get("displayName") or l.get("routeShortName") or ""
        soort = {"BUS": "bus", "TRAM": "tram", "SUBWAY": "metro", "FERRY": "veer"}.get(l["mode"], "trein")
        wat = trein_naam(naam) if soort == "trein" else f"{soort.capitalize()} {naam}".strip()
        start = dt.datetime.fromisoformat(l["startTime"].replace("Z", "+00:00")).astimezone(TZ)
        stappen.append({"tijd": start.strftime("%H:%M"), "soort": soort, "wat": wat, "van": nette_naam(l["from"]["name"]), "naar": nette_naam(l["to"]["name"])})
        if i + 1 < len(legs):
            wacht = (dt.datetime.fromisoformat(legs[i + 1]["startTime"].replace("Z", "+00:00")) - dt.datetime.fromisoformat(l["endTime"].replace("Z", "+00:00"))).total_seconds() / 60
            wacht = round(wacht)
            if wacht > langste[0]:
                langste = (wacht, nette_naam(l["to"]["name"]))
    return {
        "duur": round(it["duration"] / 60),
        "overstappen": it["transfers"],
        "wacht": langste[0],
        "wachtWaar": langste[1],
        "stappen": stappen,
        "bussen": sum(1 for l in legs if l["mode"] == "BUS"),
    }


def bereken(route, cache, vers):
    slug, _, _, tvan, tnaar = route
    if not vers and slug in cache:
        return cache[slug]
    van, naar = zoek_station(tvan), zoek_station(tnaar)
    vertrek = reisdag()
    tijd = vertrek.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    snelste = min(plan(van, naar, tijd, GEWOON, aantal=3), key=lambda i: i["duration"])

    kut = via = None
    for poging in range(3):  # soms is een omwegstation die dag niet bereikbaar
        via = kies_omweg(van, naar, f"{slug}-{poging}")
        its = [i for i in plan(van, naar, tijd, TRAAG, [via], STAY, PLUS, FACTOR) if not any(l["mode"] == "COACH" for l in i["legs"])]
        op_tijd = [i for i in its if dt.datetime.fromisoformat(i["startTime"].replace("Z", "+00:00")) <= vertrek + dt.timedelta(minutes=75)]
        if its:
            kut = max(op_tijd or its, key=lambda i: i["duration"] / 60 + 10 * i["transfers"])
            break
    if not kut:
        raise SystemExit(f"Geen kutreis gevonden voor {slug}")
    k, n = kosten(kut), kosten(snelste)
    data = {"van": van, "naar": naar, "normaal": round(snelste["duration"] / 60), "normaalOverstappen": snelste["transfers"],
            "datum": vertrek.date().isoformat(), "gemaakt": dt.date.today().isoformat(),
            "kosten": {"totaal": k, "normaal": n, "extra": round(max(0, k - n), 1)},
            "via": {"naam": via["n"], "lat": via["lat"], "lon": via["lon"]}, **samenvatting(kut)}
    cache[slug] = data
    return data


# ---------------------------------------------------------------- HTML
H1 = "<h1>Plan je reis.<br><span>Maar dan extra kut.</span></h1>"
DAGEN = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"]
MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"]


def datum_nl(iso):
    d = dt.date.fromisoformat(iso)
    return f"{DAGEN[d.weekday()]} {d.day} {MAANDEN[d.month - 1]} {d.year}"


def e(s):
    return html.escape(str(s), quote=True)


def zet_head(pagina, titel, beschrijving, url, ld, robots="index, follow, max-image-preview:large"):
    pagina = re.sub(r"<title>.*?</title>", f"<title>{e(titel)}</title>", pagina, count=1, flags=re.S)
    pagina = re.sub(r'(<meta name="description" content=")[^"]*', lambda m: m.group(1) + e(beschrijving), pagina, count=1)
    pagina = re.sub(r'(<meta property="og:title" content=")[^"]*', lambda m: m.group(1) + e(titel), pagina, count=1)
    pagina = re.sub(r'(<meta property="og:description" content=")[^"]*', lambda m: m.group(1) + e(beschrijving), pagina, count=1)
    pagina = re.sub(r'(<meta name="robots" content=")[^"]*', lambda m: m.group(1) + robots, pagina, count=1)
    if url:
        pagina = re.sub(r'(<link rel="canonical" href=")[^"]*', lambda m: m.group(1) + url, pagina, count=1)
        pagina = re.sub(r'(<meta property="og:url" content=")[^"]*', lambda m: m.group(1) + url, pagina, count=1)
    else:
        pagina = re.sub(r'\s*<link rel="canonical"[^>]*>', "", pagina, count=1)
    if ld is not None:
        pagina = re.sub(r'(<script type="application/ld\+json">).*?(</script>)',
                        lambda m: m.group(1) + "\n" + json.dumps(ld, ensure_ascii=False, indent=2) + "\n  " + m.group(2),
                        pagina, count=1, flags=re.S)
    return pagina


def icoon(naam):
    return f'<svg class="i" aria-hidden="true"><use href="#i-{naam}"/></svg>'


def versioneer(template):
    """Zet een vingerafdruk van de inhoud achter elke css/js-URL. Cloudflare laat browsers die bestanden
    uren bewaren; zonder dit krijgt een terugkerende bezoeker nieuwe HTML met oude opmaak."""
    def v(naam):
        return f"/{naam}?v={hashlib.sha256((PUBLIC / naam).read_bytes()).hexdigest()[:10]}"
    modules = sorted(f.name for f in PUBLIC.glob("*.js") if f.name != "app.js")
    # De import map stuurt "./kut.js" in de modules naar de versie-URL.
    kaart = json.dumps({"imports": {f"/{m}": v(m) for m in modules}})
    scripts = "\n  ".join([f'<script type="importmap">{kaart}</script>', *(f'<link rel="modulepreload" href="{v(m)}">' for m in modules),
                           f'<script type="module" src="{v("app.js")}"></script>'])
    assert 'href="/style.css"' in template and "<!--SCRIPTS-->" in template
    return template.replace('href="/style.css"', f'href="{v("style.css")}"', 1).replace("<!--SCRIPTS-->", scripts, 1)


def zonder_app(pagina):
    """Pagina's zonder planner: alles tussen <!--APP--> en <!--/APP--> eruit."""
    return re.sub(r"[ \t]*<!--APP-->.*?<!--/APP-->\n?", "", pagina, flags=re.S)


def opruimen(pagina):
    return re.sub(r"[ \t]*<!--/?(APP|FAQ|KRUIMEL|ONDERKOP|INHOUD)-->\n?", "", pagina)


def zet_h1(pagina, regel1, regel2):
    assert H1 in pagina, "h1 in templates/pagina.html is veranderd, pas H1 in bouw.py aan"
    return pagina.replace(H1, f"<h1>{regel1}<br><span>{regel2}</span></h1>", 1)


def kruimel(naam):
    return f'<nav class="kruimel" aria-label="Kruimelpad"><a href="/">Planner</a> › <a href="/ranglijst/">Ranglijst</a> › {e(naam)}</nav>'


def faq_ld(pagina):
    """FAQ-data voor zoekmachines, rechtstreeks uit de zichtbare vragen. Kan dus nooit uit de pas lopen."""
    vragen = re.findall(r"<summary>(.*?)</summary><p>(.*?)</p>", pagina, re.S)
    assert vragen, "geen FAQ gevonden in het sjabloon"
    return {"@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": html.unescape(v), "acceptedAnswer": {"@type": "Answer", "text": html.unescape(a)}} for v, a in vragen]}


def keer(r):
    return f"{r['duur'] / r['normaal']:.1f}".replace(".", ",")


def gerangschikt(data):
    namen = {r[0]: (r[1], r[2]) for r in ROUTES}
    return sorted(((slug, *namen[slug], r) for slug, r in data.items() if slug in namen), key=lambda x: -x[3]["duur"] / x[3]["normaal"])


def routelijst(rijen, kop, kop_id):
    items = "\n".join(f'          <li><a href="/{slug}/">{e(van)} → {e(naar)}<span>{duur(r["duur"])}</span>{icoon("verder")}</a></li>' for slug, van, naar, r in rijen)
    return f"""<section class="blok" aria-labelledby="{kop_id}">
        <h2 id="{kop_id}">{kop}</h2>
        <ul class="routelijst">
{items}
        </ul>
        <p class="alle"><a href="/ranglijst/">Bekijk de hele ranglijst</a></p>
      </section>"""


def verwant(slug, van, naar, data):
    """Routes met dezelfde steden eerst, dan de kutste van het land."""
    rijen = [x for x in gerangschikt(data) if x[0] != slug]
    return sorted(rijen, key=lambda x: -len({van, naar} & {x[1], x[2]}))[:6]


def route_pagina(template, route, data):
    slug, kvan, knaar, *_ = route
    r = data[slug]
    url, via, k = f"{SITE}/{slug}/", r["via"]["naam"], r["kosten"]
    ov = "1 overstap" if r["overstappen"] == 1 else f"{r['overstappen']} overstappen"
    extra = r["duur"] - r["normaal"]

    stappen = "\n".join(
        f'            <li><time>{s["tijd"]}</time><span>{e(s["van"])} → {e(s["naar"])}</span><span class="m {s["soort"]}">{icoon(s["soort"])}{e(s["wat"])}</span></li>'
        for s in r["stappen"])
    wacht = f" Onderweg wacht je {r['wacht']} minuten in {e(r['wachtWaar'])}." if r["wacht"] >= 5 else ""
    sectie = f"""<section class="blok" aria-labelledby="route-kop">
        <h2 id="route-kop">Van {e(kvan)} naar {e(knaar)} via {e(via)}</h2>
        <p>De snelste reis van {e(kvan)} naar {e(knaar)} duurt {duur(r["normaal"])}. Wij doen er {duur(extra)} langer over.{wacht}</p>
        <div class="kaart">
          <table class="vergelijk">
            <thead><tr><td></td><th scope="col">Normaal</th><th scope="col">Extra kut</th></tr></thead>
            <tbody>
              <tr><th scope="row">Reistijd</th><td>{duur(r["normaal"])}</td><td>{duur(r["duur"])}</td></tr>
              <tr><th scope="row">Overstappen</th><td>{r["normaalOverstappen"]}</td><td>{r["overstappen"]}</td></tr>
              <tr><th scope="row">Kosten, ongeveer</th><td>{euro(k["normaal"])}</td><td>{euro(k["totaal"])}</td></tr>
            </tbody>
          </table>
          <ol class="voorbeeld">
{stappen}
          </ol>
          <p class="klein">Voorbeeld voor {datum_nl(r["datum"])}, vertrek vanaf 08:00. Kosten zijn een schatting: vol tarief, 2e klas.</p>
        </div>
      </section>"""

    titel = f"Van {kvan} naar {knaar} met het OV: {duur(r['duur'])} in plaats van {duur(r['normaal'])}"
    beschrijving = (f"Trein van {kvan} naar {knaar}? Dat kan in {duur(r['normaal'])}, maar ook in {duur(r['duur'])} via {via}, met {ov}. "
                    "Echt te reizen. Plan zelf een nog kuttere reis.")
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "WebPage", "@id": url, "url": url, "name": titel, "description": beschrijving, "inLanguage": "nl-NL",
         "dateModified": r["gemaakt"], "isPartOf": {"@id": f"{SITE}/#site"}},
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Planner", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "Ranglijst", "item": f"{SITE}/ranglijst/"},
            {"@type": "ListItem", "position": 3, "name": f"{kvan} – {knaar}", "item": url}]}]}
    p = zet_h1(zet_head(template, titel, beschrijving, url, ld), f"Van {e(kvan)} naar {e(knaar)}.", "Maar dan extra kut.")
    prefill = {"van": r["van"], "naar": r["naar"], "k": NIVEAU}
    p = p.replace('<form id="form" class="planner"', f'<form id="form" class="planner" data-prefill="{e(json.dumps(prefill, ensure_ascii=False))}"', 1)
    p = p.replace("<!--KRUIMEL-->", kruimel(f"{kvan} – {knaar}"), 1)
    p = p.replace("<!--INHOUD-->", sectie + "\n\n      " + routelijst(verwant(slug, kvan, knaar, data), "Ook kut", "ook-kop"), 1)
    # De algemene FAQ hoort bij de homepage, niet 30 keer dezelfde tekst.
    p = re.sub(r"<!--FAQ-->.*?<!--/FAQ-->", "", p, flags=re.S)
    return opruimen(p)


def ranglijst_pagina(template, data):
    rijen = gerangschikt(data)
    slug, van, naar, r = rijen[0]
    url = f"{SITE}/ranglijst/"
    tabel = "\n".join(
        f'            <tr><td class="nr">{i}</td><th scope="row"><a href="/{s}/">{e(v)} → {e(n)}</a><small>via {e(x["via"]["naam"])}</small></th>'
        f'<td class="smal-weg">{duur(x["normaal"])}</td><td class="smal-weg">{duur(x["duur"])}</td><td>{keer(x)}×</td></tr>'
        for i, (s, v, n, x) in enumerate(rijen, 1))
    titel = "De kutste treinreizen van Nederland: de ranglijst"
    beschrijving = f"{len(rijen)} bekende OV-trajecten, expres verkeerd gereisd. Op 1: {van} naar {naar}, {duur(r['duur'])} in plaats van {duur(r['normaal'])}. Allemaal echt te reizen."
    inhoud = f"""<section class="blok" aria-label="Ranglijst">
        <div class="kaart">
          <table class="vergelijk">
            <thead><tr><td class="nr"></td><th scope="col">Traject</th><th scope="col" class="smal-weg">Normaal</th><th scope="col" class="smal-weg">Extra kut</th><th scope="col">Langer</th></tr></thead>
            <tbody>
{tabel}
            </tbody>
          </table>
        </div>
        <p class="klein">Zo is er gemeten: de snelste reis tegenover één omweg op niveau "Echt kut", met vertrek vanaf 08:00 op {datum_nl(r["datum"])}. Het omwegstation is geloot. Dienstregeling via Transitous. Neem de cijfers gerust over, met een link naar deze pagina.</p>
      </section>"""
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "WebPage", "@id": url, "url": url, "name": titel, "description": beschrijving, "inLanguage": "nl-NL",
         "dateModified": max(x[3]["gemaakt"] for x in rijen), "isPartOf": {"@id": f"{SITE}/#site"}},
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Planner", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "Ranglijst", "item": url}]},
        {"@type": "ItemList", "name": titel, "numberOfItems": len(rijen), "itemListElement": [
            {"@type": "ListItem", "position": i, "name": f"{v} naar {n}", "url": f"{SITE}/{s}/"} for i, (s, v, n, _) in enumerate(rijen, 1)]}]}
    p = zonder_app(zet_head(template, titel, beschrijving, url, ld))
    p = zet_h1(p, "De kutste treinreizen", "van Nederland.")
    p = p.replace("<!--ONDERKOP-->", f'<p class="onderkop">Van {e(van)} naar {e(naar)} kan in {duur(r["normaal"])}. Wij maakten er {duur(r["duur"])} van.</p>\n        <a class="knop" href="/">Plan je eigen kutreis{icoon("pijl")}</a>', 1)
    p = p.replace("<!--INHOUD-->", inhoud, 1)
    p = p.replace('<a class="navlink" href="/ranglijst/">Ranglijst</a>', '<a class="navlink" href="/">Planner</a>', 1)
    p = re.sub(r"<!--FAQ-->.*?<!--/FAQ-->", "", p, flags=re.S)
    return opruimen(p)


def main():
    vers = "--vers" in sys.argv
    template = TEMPLATE.read_text()
    for marker in ("<!--KRUIMEL-->", "<!--ONDERKOP-->", "<!--INHOUD-->", "<!--FAQ-->"):
        assert template.count(marker) == 1, f"{marker} hoort precies één keer in {TEMPLATE}"
    if vers:
        ververs_stations()
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    with ThreadPoolExecutor(3) as pool:
        resultaten = list(pool.map(lambda r: bereken(r, cache, vers), ROUTES))
    data = {r[0]: d for r, d in zip(ROUTES, resultaten)}
    CACHE.write_text(json.dumps(data, ensure_ascii=False, indent=1))

    template = versioneer(template)

    # homepage
    home = template.replace("<!--INHOUD-->", routelijst(gerangschikt(data)[:5], "De kutste routes van Nederland", "routes-kop"), 1)
    home = re.sub(r"\n    \]\n  \}\n  </script>", lambda m: ",\n      " + json.dumps(faq_ld(template), ensure_ascii=False) + m.group(0), home, count=1)
    (PUBLIC / "index.html").write_text(opruimen(home))

    # routepagina's en ranglijst
    paginas = {r[0]: route_pagina(template, r, data) for r in ROUTES}
    paginas["ranglijst"] = ranglijst_pagina(template, data)
    for slug, inhoud in paginas.items():
        (PUBLIC / slug).mkdir(exist_ok=True)
        (PUBLIC / slug / "index.html").write_text(inhoud)

    # 404
    p404 = zet_head(template, "Pagina niet gevonden · Maak mijn reis extra kut",
                    "Deze pagina nam een omweg via Roodeschool en is nooit aangekomen.", None, None, robots="noindex")
    p404 = re.sub(r'  <script type="application/ld\+json">.*?</script>\n', "", p404, flags=re.S)
    p404 = zet_h1(p404, "Deze pagina nam een omweg", "en kwam nooit aan.")
    (PUBLIC / "404.html").write_text(opruimen(re.sub(r"<!--FAQ-->.*?<!--/FAQ-->", "", p404, flags=re.S)))

    # gegenereerde mappen niet in git
    (PUBLIC / ".gitignore").write_text("# Gegenereerd door scripts/bouw.py\n" + "".join(f"/{slug}/\n" for slug in paginas))

    # sitemap
    nieuwste = max(d["gemaakt"] for d in data.values())
    urls = [(f"{SITE}/", dt.date.today().isoformat()), (f"{SITE}/ranglijst/", nieuwste)] + [(f"{SITE}/{slug}/", d["gemaakt"]) for slug, d in data.items()]
    (PUBLIC / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"  <url><loc>{u}</loc><lastmod>{d}</lastmod></url>\n" for u, d in urls) + "</urlset>\n")
    print(f"Klaar: homepage, {len(ROUTES)} routepagina's, ranglijst, 404 en sitemap.")


if __name__ == "__main__":
    main()
