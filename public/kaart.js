// Echte kaart van je kutreis. MapLibre + OpenFreeMap (gratis, geen sleutel). Wordt pas geladen als er een reis is.
const ML = "https://unpkg.com/maplibre-gl@4.7.1/dist";
const STIJL = "https://tiles.openfreemap.org/styles/positron";
const KLEUR = { trein: "#07226b", bus: "#e6007e", tram: "#0a8fd0", lopen: "#8a90a6" };

let laden, kaart, klaar, grenzen, houderEl;

function laadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (laden) return laden;
  laden = new Promise((ok, mis) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = `${ML}/maplibre-gl.css`;
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = `${ML}/maplibre-gl.js`; js.async = true;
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
    { type: "Feature", properties: { rol: "van" }, geometry: { type: "Point", coordinates: [van.lon, van.lat] } },
    { type: "Feature", properties: { rol: "naar" }, geometry: { type: "Point", coordinates: [naar.lon, naar.lat] } },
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
    layout: { "text-field": ["concat", "Omweg: ", ["get", "naam"]], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.3], "text-anchor": "top", "text-max-width": 9, "text-allow-overlap": false },
    paint: { "text-color": "#07226b", "text-halo-color": "#ffffff", "text-halo-width": 2 },
  });
  m.addLayer({ id: "eind", type: "circle", source: "eind", paint: { "circle-radius": 8, "circle-color": ["match", ["get", "rol"], "van", "#0f9c4a", "#d6002a"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
}

export async function tekenKaart(houder, it, van, naar, vias) {
  const maplibregl = await laadMapLibre();
  const g = geojson(it, van, naar, vias);
  grenzen = g.grenzen; houderEl = houder;
  const passend = () => kaart.fitBounds([[g.grenzen[0], g.grenzen[1]], [g.grenzen[2], g.grenzen[3]]], { padding: 48, duration: 0, maxZoom: 13 });

  if (!kaart) {
    kaart = new maplibregl.Map({
      container: houder, style: STIJL, attributionControl: { compact: true },
      bounds: [[g.grenzen[0], g.grenzen[1]], [g.grenzen[2], g.grenzen[3]]], fitBoundsOptions: { padding: 48, maxZoom: 13 },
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
  } else {
    await klaar;
    for (const [id, data] of Object.entries(g)) if (id !== "grenzen") kaart.getSource(id).setData(data);
    kaart.resize();
    passend();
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
    kaart.setLayoutProperty("omweg-label", "visibility", "none"); // het kaartje heeft al een "Via …"-label
    kaart.resize();
    kaart.fitBounds([[grenzen[0], grenzen[1]], [grenzen[2], grenzen[3]]], { padding: 40, duration: 0, maxZoom: 13 });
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
    kaart.setLayoutProperty("omweg-label", "visibility", "visible");
    kaart.resize();
    kaart.fitBounds([[grenzen[0], grenzen[1]], [grenzen[2], grenzen[3]]], { padding: 48, duration: 0, maxZoom: 13 });
  }
}

// Na tab-wissel opnieuw meten (een verborgen kaart heeft geen afmetingen).
export function kaartResize() { if (kaart) { kaart.resize(); } }
