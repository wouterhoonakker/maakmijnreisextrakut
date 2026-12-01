// Deelkaartje (1080×1350 PNG) voor WhatsApp, Instagram en de familie-app.
import { duurTekst, kutLabel, euro } from "./kut.js";

const GEEL = "#ffcc22", BLAUW = "#142b6f", ROOD = "#d7263d", GRIJS = "#6b7290", LICHT = "#f3f4f8";
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function afgerond(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

function tekstPassend(ctx, tekst, maxBreedte, grootte, gewicht = 800) {
  let g = grootte;
  do { ctx.font = `${gewicht} ${g}px ${FONT}`; g -= 2; } while (ctx.measureText(tekst).width > maxBreedte && g > 18);
}

function regels(ctx, tekst, maxBreedte) {
  const woorden = tekst.split(" ");
  const out = [];
  let r = "";
  for (const w of woorden) {
    const test = r ? r + " " + w : w;
    if (ctx.measureText(test).width > maxBreedte && r) { out.push(r); r = w; } else r = test;
  }
  if (r) out.push(r);
  return out;
}

export async function maakKaartje({ it, info, score, badges, vias, van, naar, niveauInfo, vormPunten }) {
  const W = 1080, H = 1350, P = 64;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");

  // achtergrond
  ctx.fillStyle = LICHT; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = GEEL; ctx.fillRect(0, 0, W, 150);

  // logo
  ctx.strokeStyle = BLAUW; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.save(); ctx.translate(P, 45); ctx.scale(1.4, 1.4);
  ctx.beginPath(); ctx.moveTo(4, 30); ctx.bezierCurveTo(14, 30, 12, 8, 24, 8); ctx.bezierCurveTo(36, 8, 30, 34, 40, 32); ctx.bezierCurveTo(50, 30, 46, 6, 60, 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(52, 4); ctx.lineTo(61, 10); ctx.lineTo(53, 17); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = BLAUW; ctx.font = `700 40px ${FONT}`; ctx.textBaseline = "middle";
  ctx.fillText("maakmijnreisextrakut.nl", P + 110, 75);

  // van → naar
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = GRIJS; ctx.font = `600 34px ${FONT}`;
  ctx.fillText("Mijn reis van", P, 230);
  tekstPassend(ctx, van.naam, 580, 60);
  ctx.fillStyle = BLAUW; ctx.fillText(van.naam, P, 295);
  ctx.fillStyle = GRIJS; ctx.font = `600 34px ${FONT}`; ctx.fillText("naar", P, 345);
  tekstPassend(ctx, naar.naam, 580, 60);
  ctx.fillStyle = BLAUW; ctx.fillText(naar.naam, P, 410);

  // grote reistijd
  ctx.fillStyle = ROOD; ctx.font = `900 150px ${FONT}`;
  ctx.fillText(duurTekst(info.duur), P, 570);
  ctx.fillStyle = GRIJS; ctx.font = `600 36px ${FONT}`;
  ctx.fillText(`in plaats van ±${duurTekst(info.normaal)} · ${info.overstappen} overstappen`, P, 625);
  if (info.kosten) { ctx.fillStyle = ROOD; ctx.font = `700 34px ${FONT}`; ctx.fillText(`± ${euro(info.kosten.totaal)} (${euro(info.kosten.extra)} extra)`, P, 672); }

  // vorm rechts
  const vx = 680, vy = 186, vw = 336, vh = 250;
  ctx.fillStyle = "#fff"; afgerond(ctx, vx, vy, vw, vh, 24); ctx.fill();
  const pts = vormPunten(it, van, naar, vw, vh, 26).map(([x, y]) => [x + vx, y + vy]);
  ctx.setLineDash([10, 10]); ctx.strokeStyle = GRIJS; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(...pts[0]); ctx.lineTo(...pts[pts.length - 1]); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = BLAUW; ctx.lineWidth = 9; ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.stroke();
  ctx.strokeStyle = GEEL; ctx.lineWidth = 5; ctx.stroke();
  [[pts[0], "#1f9d55"], [pts[pts.length - 1], ROOD]].forEach(([p, kleur]) => {
    ctx.beginPath(); ctx.arc(p[0], p[1], 11, 0, Math.PI * 2); ctx.fillStyle = kleur; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = "#fff"; ctx.stroke();
  });

  // meter
  const my = 690;
  ctx.fillStyle = BLAUW; ctx.font = `800 40px ${FONT}`;
  ctx.fillText("Kutheid", P, my + 40);
  ctx.textAlign = "right"; ctx.fillText(`${score}/100`, W - P, my + 40); ctx.textAlign = "left";
  ctx.fillStyle = "#fff"; afgerond(ctx, P, my + 62, W - 2 * P, 40, 20); ctx.fill();
  const grad = ctx.createLinearGradient(P, 0, W - P, 0);
  grad.addColorStop(0, "#1f9d55"); grad.addColorStop(0.45, GEEL); grad.addColorStop(1, ROOD);
  ctx.fillStyle = grad; afgerond(ctx, P, my + 62, Math.max(40, (W - 2 * P) * score / 100), 40, 20); ctx.fill();
  ctx.fillStyle = ROOD; ctx.font = `800 38px ${FONT}`;
  ctx.fillText(`${kutLabel(score)} ${niveauInfo.emoji}`, P, my + 160);

  // route
  ctx.fillStyle = GRIJS; ctx.font = `600 32px ${FONT}`;
  const route = [];
  it.legs.forEach((l) => { if (l.mode !== "WALK") { if (route[route.length - 1] !== l.from.name) route.push(l.from.name); route.push(l.to.name); } });
  let routeRegels = regels(ctx, "Via " + route.slice(1, -1).join(" → "), W - 2 * P);
  if (route.length <= 2) routeRegels = [vias.length ? "Via " + vias.map((v) => v.n).join(" en ") : "Rechtstreeks, maar dan trager"];
  routeRegels.slice(0, 3).forEach((r, i) => ctx.fillText(i === 2 && routeRegels.length > 3 ? r + " …" : r, P, my + 225 + i * 44));

  // badges
  const by = 1050;
  badges.slice(0, 4).forEach((b, i) => {
    const kol = i % 2, rij = Math.floor(i / 2);
    const x = P + kol * ((W - 2 * P) / 2 + 8), y = by + rij * 110, bw = (W - 2 * P) / 2 - 8;
    ctx.fillStyle = "#fff"; afgerond(ctx, x, y, bw, 94, 20); ctx.fill();
    ctx.font = `56px ${FONT}`; ctx.fillText(b.e, x + 18, y + 67);
    ctx.fillStyle = BLAUW; tekstPassend(ctx, b.t, bw - 110, 34, 800); ctx.fillText(b.t, x + 96, y + 60);
  });

  // voet
  ctx.fillStyle = BLAUW; ctx.fillRect(0, H - 70, W, 70);
  ctx.fillStyle = "#fff"; ctx.font = `700 30px ${FONT}`; ctx.textAlign = "center";
  ctx.fillText("Ook zin in ellende? maakmijnreisextrakut.nl", W / 2, H - 25);

  return new Promise((res) => c.toBlob(res, "image/png"));
}
