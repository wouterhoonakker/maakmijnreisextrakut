// Deelkaartje (1080×1350 PNG) voor WhatsApp, Instagram en de familie-app — met de echte kaart.
import { duurTekst, kutLabel, euro } from "./kut.js";
import { vormPunten } from "./kaart.js";

const GEEL = "#ffc917", BLAUW = "#07226b", ROOD = "#d6002a", GRIJS = "#565c72", LICHT = "#f3f4f7", GROEN = "#0f9c4a";
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const tijdFmt = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
const datumFmt = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Amsterdam" });

function afgerond(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

function tekstPassend(ctx, tekst, maxBreedte, grootte, gewicht = 800, min = 24) {
  let g = grootte;
  do { ctx.font = `${gewicht} ${g}px ${FONT}`; g -= 2; } while (ctx.measureText(tekst).width > maxBreedte && g > min);
}

function logo(ctx, x, y, schaal) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(schaal, schaal);
  ctx.strokeStyle = BLAUW; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(4, 30); ctx.bezierCurveTo(14, 30, 12, 8, 24, 8); ctx.bezierCurveTo(36, 8, 30, 34, 40, 32); ctx.bezierCurveTo(50, 30, 46, 6, 60, 10); ctx.stroke();
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(52, 4); ctx.lineTo(61, 10); ctx.lineTo(53, 17); ctx.stroke();
  ctx.restore();
}

// Kaartbeeld "cover" in het vak tekenen (midden uitsnijden).
function tekenCover(ctx, beeld, x, y, w, h) {
  const sw = beeld.width, sh = beeld.height, doel = w / h, bron = sw / sh;
  let sx = 0, sy = 0, cw = sw, ch = sh;
  if (bron > doel) { cw = sh * doel; sx = (sw - cw) / 2; } else { ch = sw / doel; sy = (sh - ch) / 2; }
  ctx.drawImage(beeld, sx, sy, cw, ch, x, y, w, h);
}

// Terugval zonder kaart: route als lijn tekenen.
function tekenLijn(ctx, it, van, naar, x, y, w, h) {
  ctx.fillStyle = "#e9ecf3"; ctx.fillRect(x, y, w, h);
  const pts = vormPunten(it, van, naar, w, h, 60).map(([px, py]) => [px + x, py + y]);
  ctx.setLineDash([12, 12]); ctx.strokeStyle = GRIJS; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(...pts[0]); ctx.lineTo(...pts[pts.length - 1]); ctx.stroke(); ctx.setLineDash([]);
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 14; ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.stroke();
  ctx.strokeStyle = BLAUW; ctx.lineWidth = 8; ctx.stroke();
  [[pts[0], GROEN], [pts[pts.length - 1], ROOD]].forEach(([p, kleur]) => {
    ctx.beginPath(); ctx.arc(p[0], p[1], 14, 0, Math.PI * 2); ctx.fillStyle = kleur; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = "#fff"; ctx.stroke();
  });
}

export async function maakKaartje({ it, info, score, badges, vias, van, naar, niveauInfo, kaartBeeld }) {
  const W = 1080, H = 1350, P = 64;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.textBaseline = "alphabetic";

  // achtergrond + gele kop
  ctx.fillStyle = LICHT; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = GEEL; ctx.fillRect(0, 0, W, 130);
  logo(ctx, P, 42, 1.45);
  ctx.fillStyle = BLAUW; ctx.font = `700 38px ${FONT}`; ctx.textBaseline = "middle";
  ctx.fillText("maakmijnreisextrakut.nl", P + 108, 68);
  ctx.textBaseline = "alphabetic";

  // traject
  const titel = `${van.naam} → ${naar.naam}`;
  tekstPassend(ctx, titel, W - 2 * P, 58, 800, 34);
  ctx.fillStyle = BLAUW; ctx.fillText(titel, P, 212);
  ctx.fillStyle = GRIJS; ctx.font = `600 30px ${FONT}`;
  ctx.fillText(`${datumFmt.format(new Date(it.startTime))} · ${tijdFmt.format(new Date(it.startTime))} → ${tijdFmt.format(new Date(it.endTime))}`, P, 260);

  // grote reistijd links, context rechts
  ctx.fillStyle = ROOD; ctx.font = `900 136px ${FONT}`;
  ctx.fillText(duurTekst(info.duur), P - 4, 405);
  ctx.textAlign = "right";
  ctx.fillStyle = GRIJS; ctx.font = `600 32px ${FONT}`;
  ctx.fillText(`in plaats van ${duurTekst(info.normaal)}`, W - P, 345);
  ctx.fillStyle = BLAUW; ctx.font = `800 34px ${FONT}`;
  const ov = info.overstappen === 1 ? "1 overstap" : `${info.overstappen} overstappen`;
  ctx.fillText(info.kosten ? `${euro(info.kosten.totaal)} · ${ov}` : ov, W - P, 395);
  ctx.textAlign = "left";

  // kaart
  const mx = P, my = 440, mw = W - 2 * P, mh = 470;
  ctx.save();
  afgerond(ctx, mx, my, mw, mh, 28); ctx.clip();
  let metKaart = false;
  if (kaartBeeld) {
    try { tekenCover(ctx, kaartBeeld, mx, my, mw, mh); metKaart = true; } catch { metKaart = false; }
  }
  if (!metKaart) tekenLijn(ctx, it, van, naar, mx, my, mw, mh);
  ctx.restore();
  ctx.strokeStyle = "rgba(7,34,107,.12)"; ctx.lineWidth = 2; afgerond(ctx, mx, my, mw, mh, 28); ctx.stroke();

  // omweg-label linksboven op de kaart
  if (vias.length) {
    const tekst = `🗺️ Via ${vias.map((v) => v.n).join(" en ")}`;
    ctx.font = `800 28px ${FONT}`;
    const tw = Math.min(ctx.measureText(tekst).width, mw - 60);
    ctx.fillStyle = "rgba(255,255,255,.94)"; afgerond(ctx, mx + 20, my + 20, tw + 36, 52, 26); ctx.fill();
    ctx.fillStyle = BLAUW; ctx.fillText(tekst, mx + 38, my + 56, mw - 60);
  }
  // bronvermelding (verplicht bij OSM-data)
  if (metKaart) {
    const bron = "© OpenFreeMap © OpenMapTiles © OpenStreetMap";
    ctx.font = `500 17px ${FONT}`;
    const bw = ctx.measureText(bron).width + 16;
    ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(mx + mw - bw - 12, my + mh - 34, bw, 24);
    ctx.fillStyle = GRIJS; ctx.fillText(bron, mx + mw - bw - 4, my + mh - 16);
  }

  // kutheid
  const ky = 965;
  ctx.fillStyle = BLAUW; ctx.font = `800 36px ${FONT}`;
  ctx.fillText("Kutheid", P, ky);
  ctx.textAlign = "right"; ctx.fillText(`${score}/100`, W - P, ky); ctx.textAlign = "left";
  ctx.fillStyle = "#e3e6ee"; afgerond(ctx, P, ky + 20, W - 2 * P, 26, 13); ctx.fill();
  const grad = ctx.createLinearGradient(P, 0, W - P, 0);
  grad.addColorStop(0, GROEN); grad.addColorStop(0.45, GEEL); grad.addColorStop(1, ROOD);
  ctx.fillStyle = grad; afgerond(ctx, P, ky + 20, Math.max(26, (W - 2 * P) * score / 100), 26, 13); ctx.fill();
  ctx.fillStyle = ROOD; ctx.font = `800 34px ${FONT}`;
  ctx.fillText(`${kutLabel(score)} ${niveauInfo.emoji}`, P, ky + 92);

  // badges
  const by = 1085, bh = 82, bw2 = (W - 2 * P - 16) / 2;
  badges.slice(0, 4).forEach((b, i) => {
    const x = P + (i % 2) * (bw2 + 16), y = by + Math.floor(i / 2) * (bh + 12);
    ctx.fillStyle = "#fff"; afgerond(ctx, x, y, bw2, bh, 20); ctx.fill();
    ctx.font = `46px ${FONT}`; ctx.fillStyle = BLAUW; ctx.fillText(b.e, x + 18, y + 58);
    tekstPassend(ctx, b.t, bw2 - 100, 30, 800, 20); ctx.fillText(b.t, x + 84, y + 52);
  });

  // voet
  ctx.fillStyle = BLAUW; ctx.fillRect(0, H - 66, W, 66);
  ctx.fillStyle = "#fff"; ctx.font = `700 30px ${FONT}`; ctx.textAlign = "center";
  ctx.fillText("Ook zin in ellende? maakmijnreisextrakut.nl", W / 2, H - 23);
  ctx.textAlign = "left";

  return new Promise((res) => c.toBlob(res, "image/png"));
}
