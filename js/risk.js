/* Raiz Viva — motor de saúde e risco climático.
   Os valores base (hl = saúde, rk = risco, wf = fator vela) vêm da higienização da planilha.
   As observações dos cidadãos entram como "camada" sobre o registro, sem alterar o dado oficial. */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F;

  /* Sinais que o cidadão/IA podem apontar e o peso de cada um no risco.
     Fontes do notebook do grupo: em 456 quedas no centro de SP (2016–2018), 46% foram de galhos,
     33% de raízes e 21% de troncos; os principais preditores foram colo da raiz asfixiado por
     concreto, estado da madeira e podas drásticas. Cupim subterrâneo (Coptotermes gestroi)
     deixa túneis de terra no tronco. */
  RV.SIGNALS = {
    fungo:      { label: "Fungos ou cogumelos no tronco ou na base", short: "Fungo", pen: 14, flag: F.FUNGO },
    cupim:      { label: "Túneis de terra de cupim no tronco", short: "Cupim", pen: 14, flag: F.CUPIM },
    rachadura:  { label: "Rachadura ou fenda no tronco", short: "Rachadura", pen: 18, flag: F.RACHADURA },
    inclinacao: { label: "Tronco inclinado (mais de 15°)", short: "Inclinação", pen: 16, flag: null },
    cavidade:   { label: "Cavidade aberta (oco visível)", short: "Cavidade", pen: 20, flag: null },
    colo:       { label: "Base cimentada ou asfaltada até o tronco", short: "Colo asfixiado", pen: 12, flag: null },
    raiz:       { label: "Raiz exposta ou calçada levantada", short: "Raiz exposta", pen: 15, flag: null },
    podaDrastica:{ label: "Poda drástica recente (copa cortada de um lado)", short: "Poda drástica", pen: 12, flag: F.COPA_DESEQ },
    galhoSeco:  { label: "Galhos secos sobre a via ou a calçada", short: "Galho seco", pen: 8, flag: F.GALHO_SECO },
    copaRala:   { label: "Copa rala, folhas amarelas ou secando", short: "Copa rala", pen: 9, flag: null },
    parasita:   { label: "Erva-de-passarinho ou outras parasitas", short: "Parasita", pen: 6, flag: null },
    fios:       { label: "Galhos encostando em fios", short: "Fios", pen: 16, flag: F.REDE }
  };
  /* Espécies mais suscetíveis a cupim subterrâneo (Instituto Biológico, 1.600 árvores em SP) */
  RV.TERMITE_PRONE = ["sibipiruna", "quaresmeira", "cambará", "jacarandá-mimoso", "flamboyant", "tipuana", "alfeneiro", "ligustro"];
  RV.termiteProne = (t) => !!t && RV.TERMITE_PRONE.includes(String(t.pop || "").toLowerCase());

  /* Camada de observações: id -> { penalty, health, signals:Set, count, lastAt, pending } */
  RV.overlay = new Map();
  RV.rebuildOverlay = () => {
    RV.overlay.clear();
    const obsSorted = RV.state.observations.slice().sort((a, b) => a.at - b.at);
    for (const o of obsSorted) {
      if (o.status === "rejeitada") continue;
      const cur = RV.overlay.get(o.treeId) || { penalty: 0, health: null, signals: new Set(), count: 0, lastAt: 0, pending: 0, ai: null };
      cur.count++;
      cur.lastAt = o.at;
      if (o.status === "pendente") cur.pending++;
      (o.signals || []).forEach((s) => cur.signals.add(s));
      cur.penalty = Math.min(35, (o.signals || []).reduce((acc, s) => acc + (RV.SIGNALS[s] ? RV.SIGNALS[s].pen : 0), 0));
      cur.health = o.ai ? o.ai.health.value : cur.health;
      cur.ai = o.ai || cur.ai;
      RV.overlay.set(o.treeId, cur);
    }
  };

  RV.isScheduled = (id) => RV.state.scheduledIds.includes(id);

  /* A foto só enxerga o lado de fora: ela pode PIORAR a saúde do cadastro, nunca melhorar.
     (89,5% das árvores ocas da base parecem vigorosas por fora.) */
  RV.health = (t) => {
    const ov = RV.overlay.get(t.id);
    if (!ov || ov.health == null) return t.hl;
    return t.hl == null ? ov.health : Math.min(t.hl, ov.health);
  };

  /* ---------- chuva e solo encharcado ----------
     Solo saturado segura menos a raiz: no centro de SP, 33% das quedas começaram pela raiz.
     soilMm = chuva acumulada na janela de 24 h (real, no modo "Agora" ou numa hora da previsão;
     nos cenários simulados, deriva da intensidade de chuva do cenário).
     Saturação: 0 até 10 mm, sobe em linha e chega a 1 com 60 mm. Hipótese do grupo, não validada. */
  RV.SOIL_MIN = 10; RV.SOIL_FULL = 60;
  RV.soilMm = () => (RV.state.soilMm != null ? RV.state.soilMm : RV.rainMm(RV.state.windKmh));
  RV.saturation = (mm = RV.soilMm()) => RV.clamp((mm - RV.SOIL_MIN) / (RV.SOIL_FULL - RV.SOIL_MIN), 0, 1);
  /* Vulnerabilidade da raiz e da base (0 a 1): combina os sinais como 1 − Π(1 − v).
     Toda árvore tem um mínimo (0,15): com o solo encharcado, a ancoragem de qualquer uma piora. */
  RV.ROOT_SIGNS = [
    { v: 0.15, why: "toda árvore perde ancoragem com solo encharcado", test: () => true },
    { v: 0.45, why: "raiz exposta ou calçada levantada", test: (t) => RV.hasSignal(t, "raiz") },
    { v: 0.40, why: "tronco inclinado", test: (t) => RV.hasSignal(t, "inclinacao") },
    { v: 0.35, why: "base cimentada (colo asfixiado)", test: (t) => RV.hasSignal(t, "colo") },
    { v: 0.40, why: "árvore morta", test: (t) => t.st === "Morta" },
    { v: 0.25, why: "copa desequilibrada", test: (t) => RV.hasFlag(t, F.COPA_DESEQ) || RV.hasSignal(t, "podaDrastica") },
    { v: 0.20, why: "bifurcada ou com vários troncos na base", test: (t) => /bifurca|múltiplo/i.test(String(t.dap || "")) },
    { v: 0.20, why: "cupim (ataca a base e as raízes)", test: (t) => RV.hasFlag(t, F.CUPIM) || RV.hasSignal(t, "cupim") }
  ];
  RV.rootVuln = (t) => 1 - RV.ROOT_SIGNS.reduce((a, s) => (s.test(t) ? a * (1 - s.v) : a), 1);
  RV.rootReasons = (t) => RV.ROOT_SIGNS.slice(1).filter((s) => s.test(t)).map((s) => s.why);
  /* pontos somados ao risco do mapa: 24 × saturação × vulnerabilidade (cerca de 4 para uma árvore sem sinais, até 16 para a raiz mais vulnerável) */
  RV.rainBoost = (t, mm = RV.soilMm()) => RV.saturation(mm) * 24 * RV.rootVuln(t);

  RV.risk = (t, wind = RV.state.windKmh, mm = RV.soilMm()) => {
    const stormDelta = (wind - 55) / 30;
    const windBoost = stormDelta * (16 + (t.wf || 0.4) * 26);
    const ov = RV.overlay.get(t.id);
    const citizen = ov ? ov.penalty : 0;
    const sched = RV.isScheduled(t.id) ? -28 : 0;
    return RV.clamp(Math.round((t.rk || 20) + windBoost + RV.rainBoost(t, mm) + citizen + sched), 5, 100);
  };

  RV.hasFlag = (t, idx) => !!(t.fl && t.fl[idx]);
  RV.hasSignal = (t, sig) => { const ov = RV.overlay.get(t.id); return !!(ov && ov.signals.has(sig)); };
  RV.power = (t) => RV.hasFlag(t, F.POSTE) || RV.hasFlag(t, F.REDE) || RV.hasFlag(t, F.TRAFO) || RV.hasSignal(t, "fios");
  RV.paradox = (t) => t.st === "Vigorosa" && ((t.concl || "").includes("Oco") || RV.hasFlag(t, F.REMOCAO) || RV.hasFlag(t, F.PODA_EMERG));
  RV.blind = (t) => RV.hasFlag(t, F.PONTO_CEGO) && !RV.overlay.has(t.id);
  RV.yearsSince = (t) => (t.yr ? 2026 - t.yr : null);

  RV.riskLevel = (r) => (r >= 75 ? "crit" : r >= 55 ? "high" : r >= 38 ? "mid" : "low");
  RV.RISK_LABEL = { crit: "Crítico", high: "Alto", mid: "Atenção", low: "Baixo" };
  RV.healthLevel = (h) => (h <= 35 ? "crit" : h <= 60 ? "high" : h <= 78 ? "mid" : "low");

  RV.weatherLabel = (w) => (w >= 65 ? "Temporal" : w >= 35 ? "Chuva forte" : "Tempo firme");
  RV.rainMm = (w) => Math.max(0, Math.round((w - 18) * 1.05));
  /* Regra de segurança: com vento >= 65 km/h o app pausa as missões de campo */
  RV.fieldworkPaused = () => RV.state.windKmh >= 65;

  RV.defects = (t) => {
    const out = [];
    const add = (cond, label, sev) => cond && out.push({ label, sev });
    add(RV.hasFlag(t, F.FUNGO), "Fungo", "warn");
    add(RV.hasFlag(t, F.CUPIM), "Cupim", "danger");
    add(RV.hasFlag(t, F.RACHADURA), "Rachadura no fuste", "danger");
    add(RV.hasFlag(t, F.COPA_DESEQ), "Copa desequilibrada", "warn");
    add(RV.hasFlag(t, F.GALHO_SECO), "Galhos secos", "warn");
    add(RV.hasFlag(t, F.GALHO_DETER), "Galhos deteriorados", "danger");
    const ov = RV.overlay.get(t.id);
    if (ov) ov.signals.forEach((s) => {
      const sg = RV.SIGNALS[s];
      if (sg && !out.some((d) => d.label.startsWith(sg.short))) out.push({ label: sg.short + " (cidadão)", sev: "citizen" });
    });
    return out;
  };

  RV.recs = (t) => {
    const out = [];
    const add = (cond, label, sev) => cond && out.push({ label, sev });
    add(RV.hasFlag(t, F.REMOCAO), "Remoção", "danger");
    add(RV.hasFlag(t, F.PODA_EMERG), "Poda emergencial", "danger");
    add(RV.hasFlag(t, F.MONITOR), "Monitoramento", "warn");
    add(RV.hasFlag(t, F.PODA_ADEQ), "Poda de adequação", "warn");
    add(RV.hasFlag(t, F.PODA_LIMPEZA), "Poda de limpeza", "");
    return out;
  };

  RV.rootText = (t) => {
    if (RV.hasSignal(t, "raiz")) return "Raiz exposta / calçada levantada (cidadão)";
    const dap = String(t.dap || "").toLowerCase();
    if (dap.includes("bifurca")) return "Bifurcada abaixo de 1,30 m";
    if (dap.includes("múltiplo")) return "Múltiplos troncos na base";
    if (RV.hasFlag(t, F.COPA_DESEQ) || t.st === "Morta") return "Estabilidade reduzida com solo encharcado";
    return t.dap ? `Estável, DAP ${t.dap} cm` : "Sem registro";
  };

  RV.rebuildOverlay();
})();
