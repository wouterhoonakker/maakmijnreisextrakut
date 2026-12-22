// Echte kaart van je kutreis. MapLibre + OpenFreeMap (gratis, geen sleutel). Wordt pas geladen als er een reis is.
const ML = "https://unpkg.com/maplibre-gl@4.7.1/dist";
const STIJL = "https://tiles.openfreemap.org/styles/positron";
const KLEUR = { trein: "#07226b", bus: "#e6007e", tram: "#0878b0", lopen: "#8a90a6" };

let laden, kaart, klaar, grenzen, houderEl;
// Opzij meer ruimte dan boven en onder: daar staan de namen van je stations.
const RUIMTE = { top: 44, bottom: 48, left: 60, right: 60 };
const pasIn = (padding = RUIMTE) => kaart.fitBounds([[grenzen[0], grenzen[1]], [grenzen[2], grenzen[3]]], { padding, duration: 0, maxZoom: 13 });

function laadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (laden) return laden;
  laden = new Promise((ok, mis) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = `${ML}/maplibre-gl.css`; css.crossOrigin = "anonymous";
    css.integrity = "sha384-MinO0mNliZ3vwppuPOUnGa+iq619pfMhLVUXfC4LHwSCvF9H+6P/KO4Q7qBOYV5V";
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = `${ML}/maplibre-gl.js`; js.async = true; js.crossOrigin = "anonymous";
    js.integrity = "sha384-SYKAG6cglRMN0RVvhNeBY0r3FYKNOJtznwA0v7B5Vp9tr31xAHsZC0DqkQ/pZDmj";
    js.onload = () => ok(window.maplibregl);
    js.onerror = () => { laden = null; mis(new Error("maplibre")); };
    document.head.appendChild(js);
  });
  return laden;
}

// Google-polyline decoderen (MOTIS gebruikt precisie 6).
export function decodeer(str, precisie = 6) {
  const f = 10 ** precisie, pts = [];
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const as of [0, 1]) {
      let res = 0, shift = 0, b;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (as === 0) lat += d; else lon += d;
    }
    pts.push([lon / f, lat / f]);
  }
  return pts;
}

const soort = (mode) => (mode === "WALK" ? "lopen" : mode === "BUS" ? "bus" : /TRAM|SUBWAY|FERRY/.test(mode) ? "tram" : "trein");

function geojson(it, van, naar, vias) {
  const lijnen = it.legs.map((l) => {
    let co = l.legGeometry?.points ? decodeer(l.legGeometry.points, l.legGeometry.precision || 6) : [];
    if (co.length < 2) co = [[l.from.lon, l.from.lat], [l.to.lon, l.to.lat]];
    return { type: "Feature", properties: { soort: soort(l.mode) }, geometry: { type: "LineString", coordinates: co } };
  });
  const ov = it.legs.filter((l) => l.mode !== "WALK");
  const overstap = ov.slice(0, -1).map((l) => ({ type: "Feature", properties: { naam: l.to.name }, geometry: { type: "Point", coordinates: [l.to.lon, l.to.lat] } }));
  const omweg = vias.map((v) => ({ type: "Feature", properties: { naam: v.n }, geometry: { type: "Point", coordinates: [v.lon, v.lat] } }));
  const eind = [
    { type: "Feature", properties: { rol: "van", naam: van.naam }, geometry: { type: "Point", coordinates: [van.lon, van.lat] } },
    { type: "Feature", properties: { rol: "naar", naam: naar.naam }, geometry: { type: "Point", coordinates: [naar.lon, naar.lat] } },
  ];
  const recht = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[van.lon, van.lat], [naar.lon, naar.lat]] } };
  const alle = lijnen.flatMap((f) => f.geometry.coordinates).concat([[van.lon, van.lat], [naar.lon, naar.lat]]);
  return {
    lijnen: { type: "FeatureCollection", features: lijnen },
    overstap: { type: "FeatureCollection", features: overstap },
    omweg: { type: "FeatureCollection", features: omweg },
    eind: { type: "FeatureCollection", features: eind },
    recht: { type: "FeatureCollection", features: [recht] },
    grenzen: alle.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]),
  };
}

function lagen(m) {
  m.addLayer({ id: "recht", type: "line", source: "recht", paint: { "line-color": "#565c72", "line-width": 2, "line-dasharray": [2, 2], "line-opacity": 0.7 } });
  m.addLayer({ id: "lijn-rand", type: "line", source: "lijnen", filter: ["!=", ["get", "soort"], "lopen"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 8 } });
  m.addLayer({ id: "lopen", type: "line", source: "lijnen", filter: ["==", ["get", "soort"], "lopen"], layout: { "line-cap": "round" }, paint: { "line-color": KLEUR.lopen, "line-width": 3, "line-dasharray": [0.5, 1.5] } });
  m.addLayer({
    id: "lijn", type: "line", source: "lijnen", filter: ["!=", ["get", "soort"], "lopen"], layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": ["match", ["get", "soort"], "bus", KLEUR.bus, "tram", KLEUR.tram, KLEUR.trein], "line-width": 5 },
  });
  m.addLayer({ id: "overstap", type: "circle", source: "overstap", paint: { "circle-radius": 4.5, "circle-color": "#ffffff", "circle-stroke-color": "#07226b", "circle-stroke-width": 2.5 } });
  m.addLayer({ id: "omweg", type: "circle", source: "omweg", paint: { "circle-radius": 7, "circle-color": "#ffc917", "circle-stroke-color": "#07226b", "circle-stroke-width": 2.5 } });
  m.addLayer({
    id: "omweg-label", type: "symbol", source: "omweg",
    layout: { "text-field": ["concat", "Omweg: ", ["get", "naam"]], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-variable-anchor": ["top", "bottom", "right", "left"], "text-radial-offset": 1.6, "text-justify": "auto", "text-max-width": 9, "text-allow-overlap": false },
    paint: { "text-color": "#07226b", "text-halo-color": "#ffffff", "text-halo-width": 2 },
  });
  m.addLayer({ id: "eind", type: "circle", source: "eind", paint: { "circle-radius": 8, "circle-color": ["match", ["get", "rol"], "van", "#0f9c4a", "#d6002a"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
  m.addLayer({
    id: "eind-label", type: "symbol", source: "eind",
    layout: { "text-field": ["get", "naam"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 1.6, "text-justify": "auto", "text-max-width": 9 },
    paint: { "text-color": "#0b0d26", "text-halo-color": "#ffffff", "text-halo-width": 2 },
  });
  // Onzichtbare tekens op de stippen: zo zet de kaart er geen plaatsnaam onder.
  for (const bron of ["omweg", "eind"]) m.addLayer({
    id: `${bron}-vrij`, type: "symbol", source: bron,
    layout: { "text-field": "O", "text-font": ["Noto Sans Bold"], "text-size": 20, "text-allow-overlap": true }, paint: { "text-opacity": 0 },
  });
}

export async function tekenKaart(houder, it, van, naar, vias) {
  const maplibregl = await laadMapLibre();
  const g = geojson(it, van, naar, vias);
  grenzen = g.grenzen; houderEl = houder;

  if (!kaart) {
    kaart = new maplibregl.Map({
      container: houder, style: STIJL, attributionControl: { compact: true },
      bounds: [[g.grenzen[0], g.grenzen[1]], [g.grenzen[2], g.grenzen[3]]], fitBoundsOptions: { padding: RUIMTE, maxZoom: 13 },
      cooperativeGestures: true, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      preserveDrawingBuffer: true, // nodig om de kaart op het deelkaartje te zetten
      locale: { "CooperativeGesturesHandler.WindowsHelpText": "Gebruik Ctrl + scroll om te zoomen", "CooperativeGesturesHandler.MacHelpText": "Gebruik ⌘ + scroll om te zoomen", "CooperativeGesturesHandler.MobileHelpText": "Gebruik twee vingers om de kaart te bewegen" },
    });
    kaart.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    klaar = new Promise((ok) => kaart.on("load", ok));
    await klaar;
    houder.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
    for (const [id, data] of Object.entries(g)) if (id !== "grenzen") kaart.addSource(id, { type: "geojson", data });
    lagen(kaart);
    kaart.on("resize", () => pasIn()); // telefoon gedraaid of venster versleept: route weer in beeld
  } else {
    await klaar;
    for (const [id, data] of Object.entries(g)) if (id !== "grenzen") kaart.getSource(id).setData(data);
    kaart.resize();
    pasIn();
  }
}

// Kaartbeeld voor het deelkaartje. Geeft null als er (nog) geen bruikbare kaart is.
const wachtOpRust = () => new Promise((ok) => { if (kaart.loaded() && !kaart.isMoving() && kaart.areTilesLoaded()) ok(); else { kaart.once("idle", ok); setTimeout(ok, 3000); } });

// verhouding = hoogte / breedte van het vak op het deelkaartje.
export async function kaartBeeld(verhouding = 0.5, doelBreedte = 952) {
  if (!kaart || !houderEl || !houderEl.offsetWidth) return null;
  const oudeHoogte = houderEl.style.height;
  try {
    await klaar;
    // Even dezelfde verhouding als het kaartje, zodat begin en eind er allebei op staan.
    houderEl.style.height = Math.round(houderEl.offsetWidth * verhouding) + "px";
    // Scherp renderen op de breedte van het kaartje (niet op schermresolutie).
    kaart.setPixelRatio?.(Math.max(window.devicePixelRatio || 1, doelBreedte / houderEl.offsetWidth));
    for (const id of ["omweg-label", "eind-label"]) kaart.setLayoutProperty(id, "visibility", "none"); // die namen staan al op het deelkaartje
    kaart.resize();
    pasIn({ top: 28, bottom: 26, left: 40, right: 40 });
    await wachtOpRust();
    const bron = kaart.getCanvas();
    if (!bron.width || !bron.height) return null;
    // Kopie maken; dit gooit een fout als het canvas "tainted" is.
    const kopie = document.createElement("canvas");
    kopie.width = bron.width; kopie.height = bron.height;
    const ctx = kopie.getContext("2d");
    ctx.drawImage(bron, 0, 0);
    ctx.getImageData(0, 0, 1, 1);
    return kopie;
  } catch (e) {
    console.warn("kaartbeeld", e);
    return null;
  } finally {
    houderEl.style.height = oudeHoogte;
    kaart.setPixelRatio?.(window.devicePixelRatio || 1);
    for (const id of ["omweg-label", "eind-label"]) kaart.setLayoutProperty(id, "visibility", "visible");
    kaart.resize();
    pasIn();
  }
}

// Schets van de route, voor als de echte kaart niet laadt.
export function vormPunten(it, van, naar, w, h, pad) {
  const pts = [van];
  it.legs.forEach((l) => { if (l.mode !== "WALK") pts.push(l.from, ...(l.intermediateStops || []), l.to); });
  pts.push(naar);
  const kx = Math.cos((52 * Math.PI) / 180);
  const xs = pts.map((p) => p.lon * kx), ys = pts.map((p) => -p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const schaal = Math.min((w - 2 * pad) / (maxX - minX || 1), (h - 2 * pad) / (maxY - minY || 1));
  const ox = (w - (maxX - minX) * schaal) / 2, oy = (h - (maxY - minY) * schaal) / 2;
  return pts.map((p, i) => [ox + (xs[i] - minX) * schaal, oy + (ys[i] - minY) * schaal]);
}

export function tekenSchets(svg, it, van, naar) {
  const p = vormPunten(it, van, naar, 400, 260, 28), a = p[0], b = p.at(-1);
  svg.innerHTML = `
    <line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#565c72" stroke-width="2" stroke-dasharray="6 6"/>
    <polyline points="${p.map((q) => q.join(",")).join(" ")}" fill="none" stroke="${KLEUR.trein}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${a[0]}" cy="${a[1]}" r="8" fill="#0f9c4a" stroke="#fff" stroke-width="3"/>
    <circle cx="${b[0]}" cy="${b[1]}" r="8" fill="#d6002a" stroke="#fff" stroke-width="3"/>`;
}
