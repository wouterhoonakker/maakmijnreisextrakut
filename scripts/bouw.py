#!/usr/bin/env python3
"""Bouwt de homepage, alle routepagina's, de 404 en de sitemap uit templates/pagina.html.

Gebruik:  python3 scripts/bouw.py            (gebruikt de cache voor voorbeeldreizen)
          python3 scripts/bouw.py --vers     (haalt alle voorbeeldreizen opnieuw op)

Per route doet het script twee /plan-calls bij Transitous (normaal + kut). De resultaten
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

# slug, korte naam van, korte naam naar, zoekterm van, zoekterm naar, niveau
ROUTES = [
    ("utrecht-amsterdam", "Utrecht", "Amsterdam", "Utrecht Centraal", "Amsterdam Centraal", 3),
    ("amsterdam-rotterdam", "Amsterdam", "Rotterdam", "Amsterdam Centraal", "Rotterdam Centraal", 3),
    ("den-haag-amsterdam", "Den Haag", "Amsterdam", "Den Haag Centraal", "Amsterdam Centraal", 3),
    ("rotterdam-den-haag", "Rotterdam", "Den Haag", "Rotterdam Centraal", "Den Haag Centraal", 3),
    ("amsterdam-schiphol", "Amsterdam", "Schiphol", "Amsterdam Centraal", "Schiphol Airport", 3),
    ("utrecht-rotterdam", "Utrecht", "Rotterdam", "Utrecht Centraal", "Rotterdam Centraal", 3),
    ("utrecht-den-haag", "Utrecht", "Den Haag", "Utrecht Centraal", "Den Haag Centraal", 3),
    ("amsterdam-groningen", "Amsterdam", "Groningen", "Amsterdam Centraal", "Groningen", 3),
    ("utrecht-eindhoven", "Utrecht", "Eindhoven", "Utrecht Centraal", "Eindhoven Centraal", 3),
    ("amsterdam-eindhoven", "Amsterdam", "Eindhoven", "Amsterdam Centraal", "Eindhoven Centraal", 3),
    ("haarlem-amsterdam", "Haarlem", "Amsterdam", "Haarlem", "Amsterdam Centraal", 3),
    ("leiden-den-haag", "Leiden", "Den Haag", "Leiden Centraal", "Den Haag Centraal", 4),
    ("utrecht-nijmegen", "Utrecht", "Nijmegen", "Utrecht Centraal", "Nijmegen", 3),
    ("arnhem-utrecht", "Arnhem", "Utrecht", "Arnhem Centraal", "Utrecht Centraal", 3),
    ("amsterdam-zwolle", "Amsterdam", "Zwolle", "Amsterdam Centraal", "Zwolle", 3),
    ("den-haag-zwolle", "Den Haag", "Zwolle", "Den Haag Centraal", "Zwolle", 5),
    ("groningen-maastricht", "Groningen", "Maastricht", "Groningen", "Maastricht", 5),
    ("amsterdam-almere", "Amsterdam", "Almere", "Amsterdam Centraal", "Almere Centrum", 3),
    ("rotterdam-breda", "Rotterdam", "Breda", "Rotterdam Centraal", "Breda", 3),
    ("amersfoort-amsterdam", "Amersfoort", "Amsterdam", "Amersfoort Centraal", "Amsterdam Centraal", 3),
]

TRAAG = ["REGIONAL_RAIL", "SUBURBAN", "BUS", "TRAM", "SUBWAY", "FERRY"]
SNEL = ["HIGHSPEED_RAIL", "LONG_DISTANCE", "REGIONAL_RAIL", "SUBURBAN", "BUS", "TRAM", "SUBWAY", "FERRY"]
BUS = ["BUS", "TRAM", "SUBWAY", "FERRY"]
# Gelijk aan NIVEAUS in public/kut.js
NIVEAU = {
    3: dict(vias=1, extra=lambda d: (max(15, 0.6 * d), max(60, 1.5 * d)), stay=18, plus=8, factor=1.5, modes=TRAAG),
    4: dict(vias=1, extra=lambda d: (max(10, 0.3 * d), max(40, 0.8 * d)), stay=10, plus=8, factor=1.5, modes=BUS, nood=TRAAG),
    5: dict(vias=2, extra=lambda d: (max(90, 1.8 * d), max(240, 3.5 * d)), stay=25, plus=12, factor=2.5, modes=TRAAG),
}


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


def zoek_station(term):
    for g in get("/api/v1/geocode", text=term, type="STOP"):
        if g.get("type") == "STOP" and g.get("country") == "NL" and "REGIONAL_RAIL" in (g.get("modes") or []) and g["name"].lower() == term.lower():
            return {"naam": g["name"], "place": g["id"], "lat": round(g["lat"], 5), "lon": round(g["lon"], 5), "type": "STOP"}
    raise SystemExit(f"Geen station gevonden voor {term!r}")


def kies_omwegen(van, naar, niveau, seed):
    cfg = NIVEAU[niveau]
    r = random.Random(seed)
    d = km(van, naar)
    lo, hi = cfg["extra"](d)
    kandidaten = [s for s in omweg_stations() if km(s, van) > 6 and km(s, naar) > 6]
    if cfg["vias"] == 1:
        goed = [s for s in kandidaten if lo <= km(van, s) + km(s, naar) - d <= hi]
        pool = goed or sorted(kandidaten, key=lambda s: abs(km(van, s) + km(s, naar) - d - lo))[:5]
        return [r.choice(pool)]
    beste, afstand = None, float("inf")
    for _ in range(400):
        a, b = r.choice(kandidaten), r.choice(kandidaten)
        if a is b or km(a, b) < 15:
            continue
        v1, v2 = (a, b) if km(van, a) <= km(van, b) else (b, a)
        extra = km(van, v1) + km(v1, v2) + km(v2, naar) - d
        if lo <= extra <= hi:
            return [v1, v2]
        x = lo - extra if extra < lo else extra - hi
        if x < afstand:
            beste, afstand = [v1, v2], x
    return beste


def plan(van, naar, tijd, modes, vias=(), stay=0, plus=0, factor=1.0, aantal=5):
    p = dict(fromPlace=van["place"], toPlace=naar["place"], time=tijd, numItineraries=aantal,
             transitModes=",".join(modes), additionalTransferTime=plus, transferTimeFactor=factor)
    if vias:
        p["via"] = ",".join(v["id"] for v in vias)
        p["viaMinimumStay"] = ",".join(str(stay) for _ in vias)
    time.sleep(1.5)  # rustig aan voor de vrijwilligers van Transitous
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


def kosten(it, van, naar):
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
    d = km(van, naar)
    normaal = trein_prijs(d * 1.2) if d > 12 else bus_prijs(d * 1.3)
    return {"totaal": round(totaal, 1), "normaal": round(normaal, 1), "extra": round(max(0, totaal - normaal), 1), "ritten": len(ritten)}


def euro(x):
    return f"€ {x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def samenvatting(it, vias):
    legs = [l for l in it["legs"] if l["mode"] not in ("WALK", "BIKE", "CAR")]
    stappen, langste = [], (0, "")
    for i, l in enumerate(legs):
        naam = l.get("displayName") or l.get("routeShortName") or ""
        icoon = {"BUS": f"🚌 Bus {naam}", "TRAM": f"🚊 Tram {naam}", "SUBWAY": f"🚇 Metro {naam}", "FERRY": "⛴️ Veer"}.get(l["mode"], f"🚆 {naam or 'Trein'}")
        start = dt.datetime.fromisoformat(l["startTime"].replace("Z", "+00:00")).astimezone(TZ)
        stappen.append({"tijd": start.strftime("%H:%M"), "wat": icoon.strip(), "van": nette_naam(l["from"]["name"]), "naar": nette_naam(l["to"]["name"])})
        if i + 1 < len(legs):
            wacht = (dt.datetime.fromisoformat(legs[i + 1]["startTime"].replace("Z", "+00:00")) - dt.datetime.fromisoformat(l["endTime"].replace("Z", "+00:00"))).seconds // 60
            if wacht > langste[0]:
                langste = (wacht, nette_naam(l["to"]["name"]))
    return {
        "duur": round(it["duration"] / 60),
        "overstappen": it["transfers"],
        "vias": [v["n"] for v in vias],
        "wacht": langste[0],
        "wachtWaar": langste[1],
        "stappen": stappen,
        "bussen": sum(1 for l in legs if l["mode"] == "BUS"),
    }


def bereken(route, cache, vers):
    slug, _, _, tvan, tnaar, niveau = route
    if not vers and slug in cache and "kosten" in cache[slug]:
        return cache[slug]
    print(f"  → {slug}: reizen ophalen…", flush=True)
    van, naar = zoek_station(tvan), zoek_station(tnaar)
    morgen = (dt.datetime.now(TZ) + dt.timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0)
    tijd = morgen.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    snel = plan(van, naar, tijd, SNEL, aantal=3)
    normaal = min(round(i["duration"] / 60) for i in snel)

    cfg = NIVEAU[niveau]
    vias = kies_omwegen(van, naar, niveau, int(hashlib.md5(slug.encode()).hexdigest(), 16) % 10**9)
    pogingen = [(vias, cfg["modes"])]
    if vias:
        pogingen.append((vias[:-1], cfg["modes"]))
    if cfg.get("nood"):
        pogingen.append(([], cfg["nood"]))
    kut, gebruikt = None, []
    for v, modes in pogingen:
        its = [i for i in plan(van, naar, tijd, modes, v, cfg["stay"], cfg["plus"], cfg["factor"]) if not any(l["mode"] == "COACH" for l in i["legs"])]
        vroeg = [i for i in its if dt.datetime.fromisoformat(i["startTime"].replace("Z", "+00:00")) <= morgen + dt.timedelta(minutes=75)]
        its = vroeg or its
        if its:
            kut = max(its, key=lambda i: i["duration"] / 60 + 10 * i["transfers"])
            gebruikt = v
            break
    if not kut:
        raise SystemExit(f"Geen kutreis gevonden voor {slug}")
    data = {"van": van, "naar": naar, "niveau": niveau, "normaal": normaal, "datum": morgen.date().isoformat(),
            "kosten": kosten(kut, van, naar), **samenvatting(kut, gebruikt)}
    cache[slug] = data
    return data


# ---------------------------------------------------------------- HTML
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


def routes_lijst(data, behalve=None):
    items = []
    for slug, kvan, knaar, *_ in ROUTES:
        if slug == behalve:
            continue
        r = data[slug]
        items.append(f'<li><a href="/{slug}/">{e(kvan)} → {e(knaar)}<small>{duur(r["duur"])} i.p.v. {duur(r["normaal"])}</small></a></li>')
    return ('<section class="routes" aria-labelledby="routes-kop">\n    <h2 id="routes-kop">Populaire kutroutes</h2>\n    <ul>\n      '
            + "\n      ".join(items) + "\n    </ul>\n  </section>")


INTRO = [
    "Normaal reis je van {van} naar {naar} in ongeveer {normaal}. Saai. Wij vonden een route van <b>{kut}</b>{via}, met {ov} en {wacht}.",
    "Met een gewone reisplanner ben je in {normaal} van {van} in {naar}. Waar is de lol? Onze kutreis duurt <b>{kut}</b>{via}, met {ov} en {wacht}.",
    "Van {van} naar {naar} kan in {normaal}. Kan. Moet niet. Wij maakten er <b>{kut}</b> van{via}, met {ov} en {wacht}.",
]


def route_pagina(template, route, data, alle):
    slug, kvan, knaar, *_ = route
    r = data[slug]
    url = f"{SITE}/{slug}/"
    via = f" via <b>{e(' en '.join(r['vias']))}</b>" if r["vias"] else ""
    ov = "1 overstap" if r["overstappen"] == 1 else f"{r['overstappen']} overstappen"
    wacht = f"{r['wacht']} minuten wachten in {e(r['wachtWaar'])}" if r["wacht"] >= 5 else "nauwelijks tijd om te plassen"
    intro = INTRO[int(hashlib.md5(slug.encode()).hexdigest(), 16) % len(INTRO)].format(
        van=e(r["van"]["naam"]), naar=e(r["naar"]["naam"]), normaal=duur(r["normaal"]), kut=duur(r["duur"]), via=via, ov=ov, wacht=wacht)
    bus = " Zonder één trein, uiteraard." if r["niveau"] == 4 else ""
    k = r["kosten"]
    geld = (f" Kosten: <b>± {euro(k['totaal'])}</b> in plaats van ± {euro(k['normaal'])}, dus {euro(k['extra'])} extra."
            if k["extra"] >= 0.5 else f" Kosten: ± {euro(k['totaal'])}. De omweg is bijna gratis. Ook kut.")
    stappen = "\n        ".join(f'<li><time>{s["tijd"]}</time><span>{e(s["wat"])} · {e(s["van"])} → {e(s["naar"])}</span></li>' for s in r["stappen"])
    sectie = f'''<section class="kaart route-intro" aria-labelledby="route-kop">
      <h2 id="route-kop">Van {e(kvan)} naar {e(knaar)}, de kutste manier</h2>
      <p>{intro}{bus}{geld}</p>
      <ol class="voorbeeld">
        {stappen}
      </ol>
      <p class="klein">Voorbeeld uit de dienstregeling van {datum_nl(r["datum"])}, vertrek rond 08:00. Kosten zijn een schatting (vol tarief, 2e klas). Druk op "Plan mijn kutreis" voor jouw eigen, actuele kutreis. Elke keer een andere omweg.</p>
    </section>'''

    titel = f"{kvan} naar {knaar} met omweg: {duur(r['duur'])} i.p.v. {duur(r['normaal'])} · Maak mijn reis extra kut"
    beschrijving = (f"Van {kvan} naar {knaar} met het OV in {duur(r['duur'])} in plaats van {duur(r['normaal'])}?"
                    f"{' Via ' + ' en '.join(r['vias']) + ',' if r['vias'] else ''} met {ov}. Plan de langste, kutste reis met omwegen en stoptreinen.")
    ld = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebPage", "@id": url, "url": url, "name": titel, "description": beschrijving, "inLanguage": "nl-NL",
             "isPartOf": {"@id": f"{SITE}/#site"}},
            {"@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Maak mijn reis extra kut", "item": f"{SITE}/"},
                {"@type": "ListItem", "position": 2, "name": f"{kvan} → {knaar}", "item": url}]},
        ],
    }
    p = zet_head(template, titel, beschrijving, url, ld)
    p = p.replace("<h1>Plan je reis.<br><span>Maar dan extra kut.</span></h1>",
                  f"<h1>{e(kvan)} → {e(knaar)}.<br><span>Maar dan extra kut.</span></h1>", 1)
    prefill = {"van": r["van"], "naar": r["naar"], "k": r["niveau"]}
    p = p.replace('<form id="form" class="planner"', f'<form id="form" class="planner" data-prefill="{e(json.dumps(prefill, ensure_ascii=False))}"', 1)
    p = p.replace("<!--ROUTE-INTRO-->", sectie, 1)
    p = p.replace("<!--ROUTES-->", routes_lijst(alle, behalve=slug), 1)
    return p


def main():
    vers = "--vers" in sys.argv
    template = TEMPLATE.read_text()
    for marker in ("<!--ROUTE-INTRO-->", "<!--ROUTES-->"):
        assert marker in template, f"{marker} ontbreekt in {TEMPLATE}"
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    data = {}
    for route in ROUTES:
        data[route[0]] = bereken(route, cache, vers)
        CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1))

    # homepage
    home = template.replace("<!--ROUTE-INTRO-->", "", 1).replace("<!--ROUTES-->", routes_lijst(data), 1)
    (PUBLIC / "index.html").write_text(home)

    # routepagina's
    for route in ROUTES:
        map_ = PUBLIC / route[0]
        map_.mkdir(exist_ok=True)
        (map_ / "index.html").write_text(route_pagina(template, route, data, data))

    # 404
    p404 = zet_head(template, "Pagina niet gevonden · Maak mijn reis extra kut",
                    "Deze pagina nam een omweg via Roodeschool en is nooit aangekomen.", None, None, robots="noindex")
    p404 = p404.replace("<h1>Plan je reis.<br><span>Maar dan extra kut.</span></h1>",
                        "<h1>404. Deze pagina nam een omweg<br><span>via Roodeschool en kwam nooit aan.</span></h1>", 1)
    p404 = p404.replace("<!--ROUTE-INTRO-->", "", 1).replace("<!--ROUTES-->", routes_lijst(data), 1)
    (PUBLIC / "404.html").write_text(p404)

    # gegenereerde routemappen niet in git
    (PUBLIC / ".gitignore").write_text("# Gegenereerd door scripts/bouw.py\n" + "".join(f"/{r[0]}/\n" for r in ROUTES))

    # sitemap
    vandaag = dt.date.today().isoformat()
    urls = [(f"{SITE}/", "1.0")] + [(f"{SITE}/{r[0]}/", "0.8") for r in ROUTES]
    (PUBLIC / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"  <url><loc>{u}</loc><lastmod>{vandaag}</lastmod><changefreq>weekly</changefreq><priority>{p}</priority></url>\n" for u, p in urls)
        + "</urlset>\n")
    print(f"Klaar: homepage, {len(ROUTES)} routepagina's, 404 en sitemap.")


if __name__ == "__main__":
    main()
