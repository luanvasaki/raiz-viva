/* Raiz Viva — análise da foto por IA (SIMULADA no protótipo).

   Na versão real: a foto vai para o Cloud Storage, uma Cloud Function chama o Gemini (visão) com
   saída em JSON pelo schema abaixo, e a espécie é conferida em paralelo pelo Pl@ntNet.
   Aqui o resultado é gerado de forma determinística a partir do registro real da planilha + ruído,
   para a demo ser reproduzível.

   Regra de honestidade: a foto só vê o lado de fora. Oco e deterioração interna NÃO são avaliáveis
   por foto, e "nenhum sinal visível" nunca reduz o risco do cadastro. */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F;

  /* anos por cm de DAP (ordem de grandeza para arborização urbana; faixa ±30%) */
  const GROWTH = {
    "sibipiruna": 1.0, "eucalipto": 0.45, "Mangueira": 1.1, "tipuana": 0.8, "jacarandá-mimoso": 1.0,
    "pinheiro": 0.9, "ipê": 1.3, "ipê-amarelo": 1.3, "leucena": 0.6, "palmeira-real": 1.2, "aroeira-mansa": 0.9,
    "arariba-rosa": 1.0, "abacateiro": 0.9, "pitangueira": 1.4, "quaresmeira": 1.1, "goiabeira": 1.2, "pau-brasil": 1.5
  };

  /* catálogo de espécies a partir da própria base */
  const SPECIES = (() => {
    const m = new Map();
    RV.trees.forEach((t) => { if (t.pop && t.pop !== "Não identificada" && t.sp && !m.has(t.pop)) m.set(t.pop, t.sp); });
    return Array.from(m, ([pop, sci]) => ({ pop, sci }));
  })();
  const COMMON = ["sibipiruna", "tipuana", "jacarandá-mimoso", "ipê-amarelo", "aroeira-mansa", "Mangueira", "quaresmeira", "arariba-rosa"]
    .map((p) => SPECIES.find((s) => s.pop === p)).filter(Boolean);

  const pct = (p) => Math.round(p * 100) / 100;

  /* idade estimada pelo DAP × fator de crescimento da espécie (faixa larga, confiança baixa) */
  RV.estimateAge = (t) => {
    const dap = RV.parseDap(t.dap);
    if (!dap) return null;
    const g = GROWTH[t.pop] || 1.0;
    return { min: Math.round(dap * g * 0.7), max: Math.round(dap * g * 1.3) };
  };

  /* Ilustração técnica da árvore (substitui a foto enquanto não houver foto real).
     Forma da copa pelo tipo da espécie, altura em escala com régua. */
  const FORM = (pop) => {
    const p = String(pop || "").toLowerCase();
    if (p.includes("palmeira") || p.includes("jeriv") || p.includes("coqueiro")) return "palm";
    if (p.includes("pinheiro") || p.includes("araucária") || p.includes("cipreste") || p.includes("casuarina")) return "conifer";
    if (p.includes("eucalipto")) return "tall";
    return "broad";
  };
  RV.treeIllustration = (t, w = 300, h = 160) => {
    const form = FORM(t.pop);
    const hm = Math.min(t.h || 10, 50);
    const top_m = hm <= 8 ? 10 : hm <= 16 ? 20 : hm <= 26 ? 30 : hm <= 36 ? 40 : 50; // régua acompanha o porte
    const step_m = top_m <= 20 ? 5 : 10;
    const scale = (h - 40) / top_m;
    const H = Math.max(26, hm * scale);   // altura desenhada
    const ground = h - 18, cx = w * 0.42;
    const dead = t.st === "Morta";
    const leaf = dead ? "#B8AE98" : t.st === "Em declínio" ? "#8FA47A" : "#4E7A5C";
    const leaf2 = dead ? "#A39883" : t.st === "Em declínio" ? "#7C9468" : "#3E6A4D";
    const trunkW = Math.max(3, Math.min(10, (RV.parseDap(t.dap) || 25) / 8));
    let crown = "";
    const top = ground - H;
    if (form === "palm") {
      crown = `<line x1="${cx}" y1="${ground}" x2="${cx}" y2="${top + 8}" stroke="#7A6A55" stroke-width="${trunkW * 0.8}"/>` +
        [-60, -30, 0, 30, 60, 160, 200].map((a) => { const r = (a * Math.PI) / 180, L = 16 + H * 0.12; return `<path d="M${cx} ${top + 8} q ${Math.sin(r) * L * 0.6} ${-L * 0.5} ${Math.sin(r) * L} ${Math.abs(Math.cos(r)) * 4 + 6}" stroke="${leaf}" stroke-width="3" fill="none" stroke-linecap="round"/>`; }).join("");
    } else {
      const trunkTop = form === "conifer" ? top + H * 0.15 : form === "tall" ? top + H * 0.35 : top + H * 0.45;
      crown = `<path d="M${cx - trunkW / 2} ${ground} L${cx - trunkW / 3} ${trunkTop} L${cx + trunkW / 3} ${trunkTop} L${cx + trunkW / 2} ${ground} Z" fill="#7A6A55"/>`;
      if (form === "conifer") {
        crown += `<path d="M${cx} ${top} L${cx + H * 0.22} ${ground - H * 0.18} L${cx - H * 0.22} ${ground - H * 0.18} Z" fill="${leaf2}"/><path d="M${cx} ${top + H * 0.12} L${cx + H * 0.16} ${top + H * 0.55} L${cx - H * 0.16} ${top + H * 0.55} Z" fill="${leaf}"/>`;
      } else if (form === "tall") {
        const rw = H * 0.17;
        crown += `<ellipse cx="${cx}" cy="${top + H * 0.22}" rx="${rw}" ry="${H * 0.24}" fill="${leaf2}"/><ellipse cx="${cx - rw * 0.4}" cy="${top + H * 0.3}" rx="${rw * 0.7}" ry="${H * 0.16}" fill="${leaf}"/>`;
      } else {
        const rw = Math.min(70, H * 0.42 + 10);
        crown += `<ellipse cx="${cx}" cy="${top + H * 0.3}" rx="${rw}" ry="${H * 0.3}" fill="${leaf2}"/><ellipse cx="${cx - rw * 0.35}" cy="${top + H * 0.36}" rx="${rw * 0.6}" ry="${H * 0.22}" fill="${leaf}"/><ellipse cx="${cx + rw * 0.4}" cy="${top + H * 0.26}" rx="${rw * 0.5}" ry="${H * 0.2}" fill="${leaf}" opacity=".85"/>`;
      }
    }
    const wire = t.fl && (t.fl[7] || t.fl[8]) ? `<path d="M0 ${ground - 78} Q ${w / 2} ${ground - 70} ${w} ${ground - 80}" stroke="#10231B" stroke-width="1.2" fill="none"/><text x="${w - 6}" y="${ground - 84}" text-anchor="end" font-family="Archivo, Arial, sans-serif" font-size="9" fill="#10231B">rede</text>` : "";
    const rx = w - 34;
    const ticks = Array.from({ length: top_m / step_m + 1 }, (_, i) => i * step_m).map((m) => `<line x1="${rx}" y1="${ground - m * scale}" x2="${rx + 5}" y2="${ground - m * scale}" stroke="#5A665F"/><text x="${rx + 8}" y="${ground - m * scale + 3}" font-family="Archivo, Arial, sans-serif" font-size="8.5" fill="#5A665F">${m}</text>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#EFEBE1"/>` +
      `<g stroke="#E2DDD0" stroke-width="1">${Array.from({ length: Math.ceil(w / 20) }, (_, i) => `<line x1="${i * 20}" y1="0" x2="${i * 20}" y2="${h}"/>`).join("")}${Array.from({ length: Math.ceil(h / 20) }, (_, i) => `<line x1="0" y1="${i * 20}" x2="${w}" y2="${i * 20}"/>`).join("")}</g>` +
      wire + crown +
      `<line x1="0" y1="${ground}" x2="${w}" y2="${ground}" stroke="#10231B" stroke-width="1.2"/>` +
      `<line x1="${rx}" y1="${ground}" x2="${rx}" y2="${ground - top_m * scale}" stroke="#5A665F"/>${ticks}` +
      `<text x="8" y="${h - 5}" font-family="Archivo, Arial, sans-serif" font-size="9" fill="#5A665F">ilustração · ${t.h ? String(t.h).replace(".", ",") + " m" : "altura n/d"}</text></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  };

  RV.analyzePhoto = (trueTree, seed, opts = {}) => {
    const rnd = RV.rng(seed);
    const t = trueTree;
    const blur = opts.gallery ? 0.1 : rnd() * 0.25;

    /* espécie */
    let species;
    if (t && t.pop !== "Não identificada") {
      const conf = pct(0.78 + rnd() * 0.17);
      const alt = COMMON[Math.floor(rnd() * COMMON.length)];
      species = { pop: t.pop, sci: t.sp, conf, alts: alt && alt.pop !== t.pop ? [{ pop: alt.pop, sci: alt.sci, conf: pct((1 - conf) * 0.7) }] : [] };
    } else {
      const guess = COMMON[Math.floor(rnd() * COMMON.length)] || { pop: "sibipiruna", sci: "Caesalpinia pluviosa" };
      const alt = COMMON[(COMMON.indexOf(guess) + 1) % COMMON.length];
      species = { pop: guess.pop, sci: guess.sci, conf: pct(0.62 + rnd() * 0.2), alts: [{ pop: alt.pop, sci: alt.sci, conf: pct(0.1 + rnd() * 0.1) }], fillsGap: !!t };
    }

    /* porte */
    const trueH = t && t.h ? t.h : 8 + Math.round(rnd() * 8);
    const height = { v: Math.round(trueH * (0.85 + rnd() * 0.3)), conf: 0.55, method: "estimativa visual (± 20%)" };
    const dapTrue = t ? RV.parseDap(t.dap) : null;
    const dapV = dapTrue ? Math.round(dapTrue * (0.88 + rnd() * 0.24)) : 18 + Math.round(rnd() * 25);
    const dap = { v: dapV, conf: 0.45, method: "cartão de referência na foto" };
    const g = GROWTH[species.pop] || 1.0;
    const age = { min: Math.round(dapV * g * 0.7), max: Math.round(dapV * g * 1.3), conf: 0.35 };

    /* sinais visíveis: probabilidade alta quando o cadastro já tem o defeito, baixa quando não tem */
    const p = (has, hi = 0.78, lo = 0.06) => pct(has ? hi + rnd() * (0.97 - hi) : rnd() * lo);
    const fl = (i) => !!(t && t.fl && t.fl[i]);
    const det = t ? t.det || 0 : 0;
    const signals = {
      fungo:      { p: p(fl(F.FUNGO)) },
      cupim:      { p: p(fl(F.CUPIM), 0.6) },
      rachadura:  { p: p(fl(F.RACHADURA), 0.7) },
      cavidade:   { p: p(t && (t.concl || "").includes("abertura"), 0.7) },
      inclinacao: { p: p(fl(F.COPA_DESEQ), 0.45, 0.08), deg: fl(F.COPA_DESEQ) ? 12 + Math.round(rnd() * 10) : Math.round(rnd() * 6) },
      galhoSeco:  { p: p(fl(F.GALHO_SECO) || fl(F.GALHO_DETER), 0.75) },
      copaRala:   { p: p(t && (t.st === "Em declínio" || t.st === "Morta"), 0.8) },
      fios:       { p: p(fl(F.REDE) || fl(F.TRAFO) || fl(F.POSTE), 0.8) },
      raiz:       { p: p(t && String(t.dap || "").includes("bifurca"), 0.3, 0.07) },
      colo:       { p: p(t && (t.h || 0) >= 10 && RV.hasFlag(t, F.ALVO_BENS) && rnd() < 0.35, 0.6, 0.1) },
      podaDrastica:{ p: p(fl(F.COPA_DESEQ) && (fl(F.REDE) || fl(F.POSTE)), 0.65, 0.05) },
      parasita:   { p: p(t && t.st === "Em declínio" && rnd() < 0.5, 0.6, 0.04) }
    };
    const detected = Object.keys(signals).filter((k) => signals[k].p >= 0.5);

    /* saúde visível (0–100): só o que a foto enxerga */
    let health = 100;
    detected.forEach((k) => { health -= (RV.SIGNALS[k] ? RV.SIGNALS[k].pen : 8) * 1.2; });
    if (t && t.st === "Morta") health = Math.min(health, 12);
    health = RV.clamp(Math.round(health - rnd() * 6), 5, 100);

    const level = (bad, warn) => (bad ? "ruim" : warn ? "regular" : "bom");
    return {
      species, height, dap, age,
      health: { value: health, conf: pct(0.6 + rnd() * 0.15) },
      trunk: level(detected.includes("rachadura") || detected.includes("cavidade"), detected.includes("fungo") || detected.includes("cupim")),
      crown: level(t && t.st === "Morta", detected.includes("galhoSeco") || detected.includes("copaRala")),
      leaves: t && t.st === "Morta" ? "sem folhas" : detected.includes("copaRala") ? "amareladas / ralas" : "verdes, densidade normal",
      signals, detected,
      notAssessable: ["Oco e deterioração interna", "Estado das raízes abaixo do solo"],
      hiddenRiskHint: det >= 20 ? `O cadastro registra ${String(det).replace(".", ",")}% de deterioração interna, invisível na foto.` : null,
      image: { blur: pct(blur), framingOk: blur < 0.2 },
      model: "gemini (simulado) · prompt v3"
    };
  };
})();
