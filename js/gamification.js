/* Raiz Viva — pontos, consenso, antifraude, ranking e recompensas (IPTU e conta de luz).

   Princípios:
   - Pontos entram como PENDENTES e só são creditados depois de validados
     (consenso de outros cidadãos ou aprovação do gestor/técnico). Fraude gera estorno no extrato.
   - Extrato append-only: saldo = soma do extrato. Nada é "editado".
   - Segurança acima de pontos: com alerta de temporal, fotos são aceitas mas valem 0 pontos;
     árvores junto a fios só são fotografadas de longe; o app nunca pede para tocar, subir ou cavar.
   Os valores em R$ são ILUSTRATIVOS: dependem de lei municipal (IPTU) e de acordo com a distribuidora. */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F;

  RV.POINTS = {
    base: 50,          // foto válida de árvore já cadastrada
    pontoCego: 50,     // árvore sem análise / sem espécie (ponto cego da base)
    primeiraFoto: 40,  // árvore que ainda não tem nenhuma foto cidadã
    atualiza2a: 60,    // último registro (foto ou inspeção) há mais de 2 anos
    atualiza1a: 30,    // último registro há 1 a 2 anos
    atualiza6m: 10,    // último registro há 6 a 12 meses
    alerta: 30,        // alerta com foto no mapa, pago quando 2 vizinhos confirmam
    confirmarAlerta: 10, // confirmar ("ainda está lá") o alerta de outra pessoa
    nova: 80,          // árvore nova no cadastro (paga quando confirmada)
    especie: 40,       // IA + consenso identificaram espécie que estava "Não identificada"
    sinalCritico: 60,  // sinal crítico confirmado (rachadura, cavidade, fios, inclinação)
    validar: 10        // validar a foto de outra pessoa
  };
  RV.RULES = {
    cooldownDias: 30, maxFotosDia: 20,
    ptsPorReal: 100,   // 1.000 pts = R$ 10
    minResgate: 1000,
    tetoEnergiaMes: 20, tetoIptuAno: 150
  };
  const CRITICAL = ["rachadura", "cavidade", "fios", "inclinacao"];

  RV.LEVELS = [
    { min: 0, name: "Semente" }, { min: 500, name: "Muda" }, { min: 1500, name: "Arvoreta" },
    { min: 4000, name: "Copa" }, { min: 9000, name: "Raiz mestra" }
  ];

  /* ---------- histórico inicial do usuário da demo (para a carteira não começar vazia) ---------- */
  if (!RV.state.ledger.length) {
    const day = 86400000, now = Date.now();
    const hist = [
      [41, "Boas-vindas e cadastro Gov.br verificado", 100],
      [38, "8 fotos de árvores da Rua do Matão", 400],
      [30, "Espécie identificada: ingá (ponto cego)", 140],
      [26, "Árvore nova confirmada: Av. Prof. Mello Moraes", 210],
      [19, "Validou 14 fotos de vizinhos", 140],
      [12, "6 fotos de árvores sem vistoria desde 2018", 480],
      [6, "Sinal crítico confirmado: rachadura em tipuana", 170],
      [3, "Resgate: crédito na conta de luz", -1000],
      [2, "5 fotos de árvores sob rede elétrica (de longe)", 400]
    ];
    RV.state.ledger = hist.map(([d, label, pts], i) => ({
      id: "seed-" + i, obsId: null, pts: Math.abs(pts), label, at: now - d * day,
      status: pts < 0 ? "resgatado" : "creditado"
    }));
    RV.state.redemptions = [{ id: "r-seed", kind: "energia", pts: 1000, valor: 10, at: now - 3 * day, status: "aplicado na fatura" }];
    RV.state.user.acceptedObs = 31;
    RV.state.user.lifetime = 2040;
  }

  /* ---------- saldos ---------- */
  RV.wallet = () => {
    let credited = 0, pending = 0, redeemed = 0;
    RV.state.ledger.forEach((e) => {
      if (e.status === "creditado") credited += e.pts;
      else if (e.status === "pendente") pending += e.pts;
      else if (e.status === "resgatado") redeemed += e.pts;
    });
    const lifetime = RV.state.ledger.filter((e) => e.status === "creditado").reduce((a, e) => a + e.pts, 0);
    return { balance: credited - redeemed, pending, lifetime };
  };
  RV.level = () => {
    const lt = RV.wallet().lifetime;
    let idx = 0;
    RV.LEVELS.forEach((l, i) => { if (lt >= l.min) idx = i; });
    const cur = RV.LEVELS[idx], next = RV.LEVELS[idx + 1];
    return { idx: idx + 1, name: cur.name, next, progress: next ? (lt - cur.min) / (next.min - cur.min) : 1, lifetime: lt };
  };

  /* ---------- data da última atualização de cada árvore ----------
     Vale o registro mais recente: foto cidadã (não rejeitada) ou inspeção do IPT.
     Quanto mais antigo o registro, mais pontos a foto nova vale. */
  const DAY = 86400000;
  RV.parseBR = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || ""); return m ? new Date(+m[3], +m[2] - 1, +m[1], 12).getTime() : null; };
  RV.ago = (ms) => {
    const d = Math.max(0, (Date.now() - ms) / DAY);
    if (d < 1 / 24) return "agora há pouco";
    if (d < 1) { const h = Math.floor(d * 24); return `há ${h} h`; }
    if (d < 2) return "ontem";
    if (d < 31) return `há ${Math.floor(d)} dias`;
    if (d < 365) { const m = Math.floor(d / 30.4); return m === 1 ? "há 1 mês" : `há ${m} meses`; }
    const y = Math.floor(d / 365); return y === 1 ? "há 1 ano" : `há ${y} anos`;
  };
  RV.FRESH_TIERS = [
    { key: "recente", label: "Atualizada", maxDays: 182, bonus: 0 },
    { key: "media", label: "Pede atualização", maxDays: 365, bonus: 10 },
    { key: "antiga", label: "Desatualizada", maxDays: 730, bonus: 30 },
    { key: "velha", label: "Muito desatualizada", maxDays: Infinity, bonus: 60 }
  ];
  RV.FRESH_TIERS[1].bonus = RV.POINTS.atualiza6m; RV.FRESH_TIERS[2].bonus = RV.POINTS.atualiza1a; RV.FRESH_TIERS[3].bonus = RV.POINTS.atualiza2a;
  RV.freshness = (t) => {
    const obs = RV.state.observations.filter((o) => o.treeId === t.id && o.status !== "rejeitada").sort((a, b) => b.at - a.at)[0];
    let at, src;
    if (obs) { at = obs.at; src = "foto cidadã"; }
    else { at = RV.parseBR(t.dt) || (t.yr ? new Date(t.yr, 6, 1).getTime() : null); src = t.citizen ? "cadastro cidadão" : "inspeção do IPT"; }
    const days = at ? (Date.now() - at) / DAY : 99999;
    const tier = RV.FRESH_TIERS.find((x) => days <= x.maxDays);
    return { at, src, days, tier, hasPhoto: !!obs || !!t.citizen, ago: at ? RV.ago(at) : "sem registro",
      dateLabel: at ? new Date(at).toLocaleDateString("pt-BR") : "sem data" };
  };

  /* ---------- antifraude (verificações feitas em cada envio) ---------- */
  RV.fraudChecks = (cap) => {
    const s = RV.state, now = Date.now();
    const sameTree = cap.treeId && s.observations.find((o) => o.treeId === cap.treeId && o.status !== "rejeitada" && now - o.at < RV.RULES.cooldownDias * 86400000);
    const today = s.observations.filter((o) => now - o.at < 86400000).length;
    const dupPhoto = cap.photoHash && s.observations.some((o) => o.photoHash === cap.photoHash);
    const checks = [
      { key: "camera", ok: !cap.gallery, label: cap.gallery ? "Foto veio da galeria: relato aceito, mas sem pontos" : "Foto tirada pela câmera do app" },
      { key: "gps", ok: cap.fix.acc <= 15, label: `GPS coerente com o local (± ${cap.fix.acc} m)` },
      { key: "hora", ok: true, label: "Horário da foto confere com o servidor" },
      { key: "inedita", ok: !dupPhoto, label: dupPhoto ? "Foto repetida (mesma imagem já enviada)" : "Foto inédita (impressão digital da imagem)" },
      { key: "cooldown", ok: !sameTree, label: sameTree ? `Você já fotografou esta árvore nos últimos ${RV.RULES.cooldownDias} dias` : "Primeira foto sua desta árvore no mês" },
      { key: "teto", ok: today < RV.RULES.maxFotosDia, label: `Limite diário: ${today}/${RV.RULES.maxFotosDia} fotos` },
      { key: "clima", ok: !RV.fieldworkPaused(), label: RV.fieldworkPaused() ? "Alerta de temporal ativo: missões suspensas, foto vale 0 ponto" : "Sem alerta de temporal no local" }
    ];
    const blocked = checks.some((c) => !c.ok && c.key === "inedita");
    const zero = checks.some((c) => !c.ok);
    return { checks, blocked, zero };
  };

  /* ---------- cálculo de pontos ---------- */
  RV.pointsFor = (cap) => {
    const t = cap.treeId ? RV.getTree(cap.treeId) : null;
    const lines = [];
    if (cap.isNew) lines.push(["Árvore nova no cadastro", RV.POINTS.nova]);
    else lines.push(["Foto válida de árvore cadastrada", RV.POINTS.base]);
    if (t && RV.hasFlag(t, F.PONTO_CEGO) && !RV.overlay.has(t.id)) lines.push(["Ponto cego da base", RV.POINTS.pontoCego]);
    if (t && !cap.isNew) {
      const f = RV.freshness(t);
      if (!f.hasPhoto) lines.push(["Primeira foto desta árvore", RV.POINTS.primeiraFoto]);
      if (f.tier.bonus) lines.push([`Atualiza registro de ${f.dateLabel} (${f.ago})`, f.tier.bonus]);
    }
    if (t && t.pop === "Não identificada") lines.push(["Espécie identificada", RV.POINTS.especie]);
    if (cap.signals.some((s) => CRITICAL.includes(s))) lines.push(["Sinal crítico (se confirmado)", RV.POINTS.sinalCritico]);
    const total = lines.reduce((a, l) => a + l[1], 0);
    return { lines, total };
  };

  /* ---------- envio de uma observação ---------- */
  let seq = Date.now() % 100000;
  RV.photos = new Map(); // fotos ficam só na sessão (não cabem no localStorage)

  RV.submitObservation = (cap) => {
    const s = RV.state;
    const fraud = RV.fraudChecks(cap);
    if (fraud.blocked) return { blocked: true, fraud };

    let treeId = cap.treeId;
    if (cap.isNew) {
      treeId = "CID-" + (++seq);
      const nt = {
        id: treeId, dt: new Date().toLocaleDateString("pt-BR"), yr: 2026, lat: cap.treePos[0], lon: cap.treePos[1],
        pop: cap.ai.species.pop, sp: cap.ai.species.sci, h: cap.ai.height.v, copa: null, dap: String(cap.ai.dap.v),
        det: 0, concl: "não avaliada", st: "Provisória", fl: new Array(17).fill(0), hl: cap.ai.health.value,
        rk: 18 + (100 - cap.ai.health.value) * 0.5, wf: 0.45, citizen: true, provisional: true
      };
      s.newTrees.push(nt); RV.byId.set(nt.id, nt); RV.indexTree(nt);
    }
    const pts = RV.pointsFor({ ...cap, treeId });
    const critical = cap.signals.some((x) => CRITICAL.includes(x));
    const obs = {
      id: "OBS-" + (++seq), at: Date.now(), treeId, isNew: !!cap.isNew, scenario: cap.scenario,
      fix: { lat: cap.fix.lat, lon: cap.fix.lon, acc: cap.fix.acc, heading: cap.fix.heading },
      match: cap.match ? { decision: cap.match.decision, score: cap.match.score, candidates: cap.match.candidates } : null,
      ai: cap.ai, signals: cap.signals, photoHash: cap.photoHash || null, gallery: !!cap.gallery,
      status: "pendente", confirmations: 0, needed: cap.isNew || critical ? 3 : 2,
      pts: fraud.zero ? 0 : pts.total, breakdown: pts.lines, checks: fraud.checks, user: s.user.handle, windAt: s.windKmh
    };
    s.observations.push(obs);
    if (obs.pts > 0) s.ledger.push({ id: "L-" + obs.id, obsId: obs.id, pts: obs.pts, label: (obs.isNew ? "Árvore nova: " : "Foto: ") + RV.name(RV.getTree(treeId)), at: obs.at, status: "pendente" });
    if (cap.photo) RV.photos.set(obs.id, cap.photo);
    RV.rebuildOverlay();
    RV.save();
    RV.emit("observation", obs);
    scheduleConsensus(obs.id);
    return { obs, fraud };
  };

  /* ---------- consenso simulado: vizinhos confirmam a foto (acelerado para a demo) ---------- */
  const timers = new Map();
  function scheduleConsensus(obsId) {
    if (timers.has(obsId)) return;
    const tick = () => {
      const o = RV.state.observations.find((x) => x.id === obsId);
      if (!o || o.status !== "pendente") { timers.delete(obsId); return; }
      // consenso cidadão leva até needed-1; a última validação vem do gestor ou de mais um vizinho
      if (o.confirmations < o.needed - 1) {
        o.confirmations++;
        RV.save();
        RV.emit("consensus", o);
        timers.set(obsId, setTimeout(tick, 2600));
      } else {
        timers.delete(obsId);
        // a última validação fica com o gestor (fila de validação) — ou com um 3º vizinho após 12 s
        timers.set(obsId, setTimeout(() => { timers.delete(obsId); RV.validateObservation(obsId, "consenso"); }, 12000));
      }
    };
    timers.set(obsId, setTimeout(tick, 2200));
  }
  RV.resumeConsensus = () => RV.state.observations.filter((o) => o.status === "pendente").forEach((o) => scheduleConsensus(o.id));

  RV.validateObservation = (obsId, by = "gestor") => {
    const o = RV.state.observations.find((x) => x.id === obsId);
    if (!o || o.status !== "pendente") return;
    clearTimeout(timers.get(obsId)); timers.delete(obsId);
    o.status = "validada"; o.confirmations = o.needed; o.validatedBy = by;
    RV.state.ledger.forEach((e) => { if (e.obsId === obsId && e.status === "pendente") e.status = "creditado"; });
    const t = RV.getTree(o.treeId);
    if (t && t.provisional) { t.provisional = false; t.st = "Cadastrada por cidadãos"; }
    RV.state.user.acceptedObs = (RV.state.user.acceptedObs || 0) + 1;
    RV.state.user.trust = Math.min(1, RV.state.user.trust + 0.03);
    RV.rebuildOverlay(); RV.save();
    RV.emit("validated", o);
  };

  RV.rejectObservation = (obsId, reason = "Foto não mostra a árvore indicada") => {
    const o = RV.state.observations.find((x) => x.id === obsId);
    if (!o || o.status !== "pendente") return;
    clearTimeout(timers.get(obsId)); timers.delete(obsId);
    o.status = "rejeitada"; o.reason = reason;
    RV.state.ledger.forEach((e) => { if (e.obsId === obsId && e.status === "pendente") e.status = "estornado"; });
    if (o.isNew) {
      RV.state.newTrees = RV.state.newTrees.filter((t) => t.id !== o.treeId);
      RV.byId.delete(o.treeId);
    }
    RV.state.user.trust = Math.max(0, RV.state.user.trust - 0.15);
    RV.rebuildOverlay(); RV.save();
    RV.emit("rejected", o);
  };

  RV.sendToTechnician = (obsId) => {
    const o = RV.state.observations.find((x) => x.id === obsId);
    if (!o) return;
    o.tech = true;
    if (!RV.state.scheduledIds.includes(o.treeId)) RV.state.scheduledIds.push(o.treeId);
    RV.save();
    RV.validateObservation(obsId, "técnico");
  };

  /* ---------- conquistas ---------- */
  RV.BADGES = [
    { key: "guardiao", name: "Guardião do bairro", desc: "Primeira foto validada no seu bairro.", test: (v) => v.length >= 1 },
    { key: "precuva", name: "Sentinela pré-chuva", desc: "Foto validada em tempo firme, antes de chuva prevista.", test: (v) => v.some((o) => o.windAt != null && o.windAt < 35) },
    { key: "cego", name: "Caçador de pontos cegos", desc: "Atualizou árvore sem análise ou sem vistoria há 3+ anos.", test: (v) => v.some((o) => o.breakdown.some((l) => /Ponto cego|vistoria/.test(l[0]))) },
    { key: "botanico", name: "Botânico de calçada", desc: "Ajudou a identificar uma espécie desconhecida.", test: (v) => v.some((o) => o.breakdown.some((l) => /Espécie/.test(l[0]))) },
    { key: "cartografo", name: "Cartógrafo", desc: "Cadastrou uma árvore nova, confirmada por vizinhos.", test: (v) => v.some((o) => o.isNew) },
    { key: "rede", name: "Protetor da rede", desc: "Reportou de longe uma árvore encostando em fios.", test: (v) => v.some((o) => o.signals.includes("fios")) }
  ];
  RV.badgeState = () => {
    const v = RV.state.observations.filter((o) => o.status === "validada");
    return RV.BADGES.map((b) => ({ ...b, on: b.key === "guardiao" ? true : b.test(v) }));
  };

  /* ---------- ranking (vizinhos simulados com pseudônimo; nunca nome completo nem endereço) ---------- */
  const PEOPLE = ["Marina S.", "Diego A.", "Tereza M.", "Caio R.", "Bruna L.", "Seu Antônio", "Júlia P.", "Rafael K.", "Ana C.", "Pedro H.", "Lúcia F.", "Igor T.", "Camila N.", "Otávio B."];
  RV.ranking = (scope = "bairro", period = "semana") => {
    const rnd = RV.rng(RV.hashStr(scope + period));
    const mult = period === "semana" ? 1 : period === "mes" ? 4.1 : 17;
    const crowd = PEOPLE.map((name) => ({ name, pts: Math.round((120 + rnd() * 900) * mult / 10) * 10, me: false, bairro: scope === "cidade" ? ["Butantã", "Pinheiros", "Lapa", "Vila Sônia", "Rio Pequeno", "Jaguaré"][Math.floor(rnd() * 6)] : null }));
    const w = RV.wallet();
    const recent = RV.state.ledger.filter((e) => (e.status === "creditado" || e.status === "pendente") && Date.now() - e.at < (period === "semana" ? 7 : period === "mes" ? 30 : 9999) * 86400000).reduce((a, e) => a + e.pts, 0);
    crowd.push({ name: "Você", pts: period === "geral" ? w.lifetime + w.pending : recent, me: true, bairro: "Butantã" });
    if (scope === "cidade") crowd.forEach((c) => { if (!c.me) c.pts = Math.round(c.pts * 1.9 / 10) * 10; });
    crowd.sort((a, b) => b.pts - a.pts);
    return crowd.map((c, i) => ({ ...c, pos: i + 1 }));
  };
  RV.bairros = () => {
    const base = [["Pinheiros", 81], ["Butantã", 74], ["Lapa", 69], ["Vila Sônia", 58], ["Rio Pequeno", 52], ["Jaguaré", 41]];
    const extra = RV.state.observations.filter((o) => o.status !== "rejeitada").length;
    return base.map(([n, p]) => ({ name: n, pct: n === "Butantã" ? Math.min(99, p + extra) : p })).sort((a, b) => b.pct - a.pct);
  };

  /* ---------- resgates ---------- */
  RV.redeemInfo = (kind) => {
    const R = RV.RULES, now = Date.now();
    const used = RV.state.redemptions.filter((r) => r.kind === kind && now - r.at < (kind === "energia" ? 30 : 365) * 86400000).reduce((a, r) => a + r.valor, 0);
    const cap = kind === "energia" ? R.tetoEnergiaMes : R.tetoIptuAno;
    const bal = RV.wallet().balance;
    const maxByBal = Math.floor(bal / 1000) * 10;
    const room = Math.max(0, cap - used);
    return { used, cap, room, possible: Math.min(room, maxByBal), balance: bal };
  };
  RV.redeem = (kind) => {
    const info = RV.redeemInfo(kind);
    if (info.possible < 10) return { ok: false, info };
    const valor = Math.min(info.possible, 10);
    const pts = valor * RV.RULES.ptsPorReal;
    RV.state.ledger.push({ id: "R-" + (++seq), obsId: null, pts, label: kind === "energia" ? "Resgate: crédito na conta de luz" : "Resgate: abatimento no IPTU", at: Date.now(), status: "resgatado" });
    RV.state.redemptions.push({ id: "r-" + seq, kind, pts, valor, at: Date.now(), status: kind === "energia" ? "enviado à distribuidora" : "enviado à Prefeitura" });
    RV.save();
    RV.emit("redeemed", { kind, valor });
    return { ok: true, valor, pts };
  };
})();
