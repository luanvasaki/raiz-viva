/* Raiz Viva — app do cidadão (celular simulado) + painel "Por trás da foto".
   Fluxo da foto: capturar → IA analisa → identificar a árvore (existente ou nova) → laudo → envio
   → pontos pendentes → consenso/validação → pontos creditados. */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F, S = RV.state;
  const C = (RV.cidadao = {});
  const screen = () => RV.$("#app-screen");
  const USER_POS = [-23.5566, -46.7372]; // posição simulada do cidadão (campus do Butantã)
  let tab = "home", step = 0, cap = null, mini = null, missionFilter = "perto", rankScope = "bairro", rankPeriod = "semana";
  let lastObsId = null;

  const fmtPts = (n) => RV.fmt(n);
  const dist = (t) => Math.round(RV.distM(USER_POS[0], USER_POS[1], t.lat, t.lon));
  const distTxt = (m) => (m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " km" : m + " m");
  const titleOf = (t) => (RV.name(t));

  /* ---------- navegação ---------- */
  C.go = (name) => {
    tab = name;
    if (name !== "camera") destroyMini();
    RV.$$("#app-nav button").forEach((b) => { if (b.dataset.tab === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    render();
    screen().scrollTop = 0;
    RV.emit("cit-tab", name);
  };
  C.current = () => tab;
  RV.$("#app-nav").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]");
    if (!b) return;
    if (b.dataset.tab === "camera") C.startCapture(null); else C.go(b.dataset.tab);
  });

  function render() {
    const fn = { home: home, missoes: missoes, camera: camera, ranking: ranking, carteira: carteira }[tab];
    screen().innerHTML = fn();
    bind();
    if (tab === "camera" && step === 3) setTimeout(drawMini, 30);
    renderPipeline();
  }
  C.render = render;

  /* ---------- telas ---------- */
  function wxCard() {
    const w = S.windKmh;
    if (w >= 65) return `<div class="wx-card severe">${RV.icon("storm", 20)}<div><b>Temporal: ${w} km/h</b>Missões suspensas. Evite ficar sob árvores e longe de fios caídos. Emergência: 193 ou 199.</div></div>`;
    if (w >= 35) return `<div class="wx-card">${RV.icon("rain", 20)}<div><b>Chuva forte prevista: ${w} km/h</b>${RV.mapView.stats.crit} árvores em risco crítico no bairro. Não estacione sob copas altas.</div></div>`;
    return `<div class="wx-card calm">${RV.icon("sun", 20)}<div><b>Tempo firme: ${w} km/h</b>Bom momento para fotografar. Fotos antes da chuva valem a conquista Sentinela pré-chuva.</div></div>`;
  }

  function missionPool() {
    const all = RV.trees.filter((t) => RV.blind(t) || RV.freshness(t).days > 365 || t.pop === "Não identificada" || RV.power(t));
    let list = all.map((t) => ({ t, d: dist(t) }));
    if (missionFilter === "perto") list = list.filter((x) => x.d < 900).sort((a, b) => a.d - b.d);
    if (missionFilter === "antigas") list = list.map((x) => ({ ...x, days: RV.freshness(x.t).days })).filter((x) => x.days > 365).sort((a, b) => b.days - a.days || a.d - b.d);
    if (missionFilter === "rede") list = list.filter((x) => RV.power(x.t)).sort((a, b) => a.d - b.d);
    return list.slice(0, 10);
  }
  function missionRow({ t, d }) {
    const done = S.observations.some((o) => o.treeId === t.id && o.status !== "rejeitada");
    const pts = RV.pointsFor({ treeId: t.id, isNew: false, signals: [] }).total;
    const f = RV.freshness(t);
    const why = t.pop === "Não identificada" ? "Sem espécie no cadastro" : f.tier.bonus >= 30 ? `Último registro ${f.ago}` : RV.blind(t) ? "Sem análise interna" : "Junto à rede elétrica";
    const danger = RV.power(t) || RV.risk(t) >= 75;
    return `<li><button class="mrow" data-mission="${RV.esc(t.id)}" ${RV.fieldworkPaused() ? "disabled" : ""}>
      <b>${RV.esc(titleOf(t))}</b>
      <small>${why} · ${distTxt(d)}${f.tier.bonus < 30 ? ` · atualizada ${f.ago}` : ""}</small>
      ${danger ? `<span class="warnline">${RV.icon("alert", 13)}Fotografe da calçada oposta, a 10 m ou mais</span>` : ""}
      <span class="pts ${done ? "done" : ""}">${done ? "enviada" : "+" + pts}</span>
    </button></li>`;
  }

  function home() {
    const lv = RV.level(), w = RV.wallet();
    const mine = S.observations.slice().sort((a, b) => b.at - a.at).slice(0, 3);
    const near = (missionFilter = "perto", missionPool().slice(0, 3));
    return `<div class="scr">
      <div class="scr-head"><div><h2>Butantã</h2><span class="sub">${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</span></div>
        <button class="pts-pill" data-go="carteira">${fmtPts(w.balance)} pts</button></div>
      ${wxCard()}
      <div class="lvl">
        <div class="lvl-top"><span class="lvl-name">Nível ${lv.idx} · ${lv.name}</span><span class="lvl-pts">${fmtPts(lv.lifetime)} pts</span></div>
        <div class="bar"><i style="width:${Math.round(lv.progress * 100)}%"></i></div>
        <small>${lv.next ? `Faltam ${fmtPts(lv.next.min - lv.lifetime)} pts para ${lv.next.name}` : "Nível máximo"}${w.pending ? ` · ${fmtPts(w.pending)} pts aguardando validação` : ""}</small>
      </div>
      <div class="sec-h"><h3>Perto de você</h3><button class="link" data-go="missoes">Ver missões</button></div>
      <ul class="mrows">${near.map(missionRow).join("")}</ul>
      ${mine.length ? `<div class="sec-h"><h3>Suas últimas fotos</h3></div><ul class="ledger">${mine.map((o) => `<li><span>${RV.esc((RV.getTree(o.treeId) || {}).pop || o.ai.species.pop)}</span><span class="v ${o.status === "pendente" ? "pend" : o.status === "rejeitada" ? "est" : ""}">${o.pts ? "+" + o.pts : "0"}</span><small>${o.status === "pendente" ? `aguardando ${o.confirmations}/${o.needed}` : o.status}</small></li>`).join("")}</ul>` : ""}
      <div class="sec-h"><h3>Conquistas</h3><span class="muted" style="font-size:12px">${RV.badgeState().filter((b) => b.on).length} de ${RV.BADGES.length}</span></div>
      <div class="badges">${RV.badgeState().map((b) => `<div class="badge ${b.on ? "" : "off"}" title="${RV.esc(b.desc)}">${RV.icon(badgeIcon(b.key), 22)}${RV.esc(b.name)}</div>`).join("")}</div>
    </div>`;
  }
  const badgeIcon = (k) => ({ guardiao: "shield", precuva: "rain", cego: "eye", botanico: "leaf", cartografo: "pin", rede: "zap" }[k]);

  function missoes() {
    const list = missionPool();
    return `<div class="scr">
      <div class="scr-head"><div><h2>Missões</h2><span class="sub">Árvores que a prefeitura precisa ver de novo</span></div></div>
      ${RV.fieldworkPaused() ? `<div class="wx-card severe">${RV.icon("storm", 20)}<div><b>Missões suspensas</b>Com vento acima de 65 km/h nenhuma foto vale pontos. Fique em local seguro.</div></div>` : ""}
      <div class="seg full" role="radiogroup" aria-label="Filtrar missões" style="margin:${RV.fieldworkPaused() ? 12 : 0}px 0 12px">
        ${[["perto", "Perto"], ["antigas", "Fotos antigas"], ["rede", "Rede elétrica"]].map(([k, l]) => `<button role="radio" aria-checked="${missionFilter === k}" data-mf="${k}">${l}</button>`).join("")}
      </div>
      <ul class="mrows">${list.map(missionRow).join("")}</ul>
      <p class="legal">Nunca suba, toque ou cave junto à árvore. Árvores perto de fios: fotografe de longe. Pontos só são liberados depois que vizinhos ou a prefeitura confirmam a foto.</p>
    </div>`;
  }

  /* ---------- captura ---------- */
  C.startCapture = (treeId) => {
    const target = treeId ? RV.getTree(treeId) : null;
    cap = { scenario: target ? "missao" : "existente", treeId: target ? target.id : null, photo: null, gallery: false, signals: new Set(), seed: (Date.now() % 1e6) | 0 };
    step = 1;
    C.go("camera");
  };

  const STEPS = 5;
  const stepsBar = () => `<div class="steps" aria-hidden="true">${Array.from({ length: STEPS }, (_, i) => `<i class="${i < step ? "on" : ""}"></i>`).join("")}</div>`;

  function camera() {
    if (!cap) { cap = { scenario: "existente", treeId: null, photo: null, gallery: false, signals: new Set(), seed: (Date.now() % 1e6) | 0 }; step = 1; }
    return { 1: capStep, 2: analyzingStep, 3: matchStep, 4: reportStep, 5: doneStep }[step]();
  }

  function capStep() {
    const target = cap.treeId ? RV.getTree(cap.treeId) : null;
    const sc = [
      target ? ["missao", "Árvore da missão", `${titleOf(target)}, nº ${target.id.split("-").pop()}`] : null,
      ["existente", "Árvore cadastrada perto de mim", "O GPS encontra a árvore no inventário"],
      ["denso", "Duas árvores muito próximas", "Caso difícil: o app pergunta qual é"],
      ["nova", "Árvore que não está no cadastro", "Vira registro provisório até 3 confirmações"]
    ].filter(Boolean);
    return `<div class="scr">
      <div class="scr-head"><div><h2>Fotografar</h2><span class="sub">Passo 1 de 5 · Foto</span></div><button class="back" data-go="home">${RV.icon("close", 16)}Cancelar</button></div>
      ${stepsBar()}
      <div class="viewfinder">
        ${cap.photo ? `<img src="${cap.photo}" alt="Foto da árvore" />` : guideSvg()}
        <div class="vf-hint"><span>Do chão até a copa</span><span>GPS ± ${cap.scenario === "denso" ? 12 : 7} m</span></div>
      </div>
      <div class="cap-actions">
        <label class="btn file-btn">${RV.icon("camera", 16)}Tirar foto<input type="file" accept="image/*" capture="environment" id="cap-file" /></label>
        <button class="btn ghost" id="cap-demo">${RV.icon("image", 16)}Foto de demonstração</button>
      </div>
      <div class="field"><span>Simulação de local (só no protótipo)</span>
        <div class="opts">${sc.map(([k, l, d]) => `<label class="opt"><input type="radio" name="sc" value="${k}" ${cap.scenario === k ? "checked" : ""} /><span>${l}<small>${d}</small></span></label>`).join("")}</div>
      </div>
      <button class="btn block" id="cap-go" style="margin-top:14px" ${cap.photo ? "" : "disabled"}>Analisar foto</button>
    </div>`;
  }
  function guideSvg() {
    return `<svg class="vf-guide" viewBox="0 0 356 300" preserveAspectRatio="none" aria-hidden="true">
      <rect width="356" height="300" fill="#2A332F"/>
      <g fill="none" stroke="#9FE1C8" stroke-width="1.5" stroke-dasharray="6 5" opacity=".85">
        <ellipse cx="178" cy="98" rx="104" ry="70"/><path d="M162 166 L158 268 M194 166 L198 268"/><path d="M120 270 H236"/>
      </g>
      <g stroke="#ffffff" stroke-width="2" opacity=".7"><path d="M20 20h22M20 20v22M336 20h-22M336 20v22M20 280h22M20 280v-22M336 280h-22M336 280v-22"/></g>
      <text x="178" y="104" fill="#ffffff" opacity=".8" font-family="Archivo, sans-serif" font-size="13" text-anchor="middle">Enquadre a copa inteira</text>
      <text x="178" y="222" fill="#ffffff" opacity=".8" font-family="Archivo, sans-serif" font-size="13" text-anchor="middle">e a base do tronco</text>
    </svg>`;
  }

  function demoPhotoFor() {
    const sim = simulate();
    const t = sim.trueTree || { pop: "sibipiruna", h: 11, dap: "28", st: "Vigorosa", fl: [] };
    return RV.treeIllustration(t, 356, 300);
  }
  function simulate() {
    if (!cap.sim) {
      const base = cap.treeId || (RV.trees.find((t) => t.id === "08901007-315") || RV.trees[0]).id;
      const sc = cap.scenario === "missao" ? "existente" : cap.scenario;
      let id = base;
      if (cap.scenario === "existente" && !cap.treeId) {
        const pool = RV.nearby(USER_POS[0], USER_POS[1], 160).map((x) => x.tree).filter((t) => t.h && RV.nearby(t.lat, t.lon, 6).length === 1);
        id = (pool[cap.seed % Math.max(1, pool.length)] || RV.trees[0]).id;
      }
      cap.sim = RV.simulateFix(sc, id, cap.seed);
    }
    return cap.sim;
  }

  function analyzingStep() {
    return `<div class="scr">
      <div class="scr-head"><div><h2>Analisando</h2><span class="sub">Passo 2 de 5 · IA</span></div></div>
      ${stepsBar()}
      <div class="viewfinder" style="height:240px"><img src="${cap.photo}" alt="" /><div class="scan"></div></div>
      <div class="analyzing"><ul id="an-list">
        ${["Nitidez e enquadramento", "Espécie (folhas, casca e copa)", "Sinais no tronco, na base e na copa", `Localização: GPS ± ${cap.sim.fix.acc} m, bússola ${cap.sim.fix.heading}°`, "Busca no cadastro num raio de 25 m"].map((l) => `<li>${RV.icon("clock", 16)}${l}</li>`).join("")}
      </ul></div>
    </div>`;
  }
  function runAnalysis() {
    const items = RV.$$("#an-list li");
    items.forEach((li, i) => setTimeout(() => { li.classList.add("done"); li.querySelector(".ic").outerHTML = RV.icon("check", 16); }, 300 + i * 330));
    setTimeout(() => {
      cap.ai = RV.analyzePhoto(cap.sim.trueTree, cap.seed, { gallery: cap.gallery });
      cap.match = RV.matchTree(cap.sim.fix, cap.ai);
      const top = cap.match.candidates[0];
      cap.choice = cap.match.decision === "auto" ? top.tree.id : cap.match.decision === "nova" ? "__new" : null;
      cap.signals = new Set(cap.ai.detected);
      step = 3; render();
    }, 300 + items.length * 330 + 250);
  }

  function matchStep() {
    const m = cap.match, top = m.candidates[0];
    let card = "";
    if (m.decision === "auto") card = `<div class="decision auto"><b>Árvore encontrada no cadastro</b>${RV.esc(titleOf(top.tree))}, nº ${RV.esc(top.tree.id.split("-").pop())}, a ${Math.round(top.d)} m. Score ${top.score.toFixed(2).replace(".", ",")}. Sua foto vai atualizar o registro dela.</div>`;
    else if (m.decision === "confirmar") card = `<div class="decision confirmar"><b>Qual destas é a sua árvore?</b>Há ${m.candidates.length} árvores cadastradas muito perto umas das outras. Confira o número na plaqueta, se houver.</div>
      <div class="opts" style="margin-top:10px">${m.candidates.map((c, i) => `<label class="opt"><input type="radio" name="cand" value="${RV.esc(c.tree.id)}" ${cap.choice === c.tree.id ? "checked" : ""}/><span><b>${i + 1}. ${RV.esc(titleOf(c.tree))}</b> <span class="mono muted">nº ${RV.esc(c.tree.id.split("-").pop())}</span><small>a ${Math.round(c.d)} m · ${c.tree.h ? String(c.tree.h).replace(".", ",") + " m de altura" : "altura n/d"} · compatibilidade ${Math.round(c.score * 100)}%</small></span></label>`).join("")}
        <label class="opt"><input type="radio" name="cand" value="__new" ${cap.choice === "__new" ? "checked" : ""}/><span><b>Nenhuma destas</b><small>Cadastrar como árvore nova</small></span></label></div>`;
    else card = `<div class="decision nova"><b>Nenhuma árvore cadastrada aqui</b>Ela entra no mapa como provisória e é confirmada quando 3 vizinhos fotografarem a mesma árvore.</div>`;
    return `<div class="scr">
      <div class="scr-head"><div><h2>Qual árvore é esta?</h2><span class="sub">Passo 3 de 5 · Localização</span></div></div>
      ${stepsBar()}
      <div class="minimap" id="minimap" aria-label="Mapa com sua posição e as árvores próximas"></div>
      ${card}
      <button class="btn block" id="match-go" style="margin-top:14px" ${cap.choice ? "" : "disabled"}>Continuar</button>
    </div>`;
  }
  function drawMini() {
    destroyMini();
    const el = RV.$("#minimap");
    if (!el) return;
    const f = cap.sim.fix;
    mini = L.map(el, { zoomControl: false, attributionControl: false, dragging: true, scrollWheelZoom: false }).setView([f.lat, f.lon], 19);
    RV.lightTiles({ attribution: "" }).addTo(mini);
    RV.nearby(f.lat, f.lon, 40).forEach(({ tree }) => L.circleMarker([tree.lat, tree.lon], { radius: 4, color: "#fff", weight: 1, fillColor: "#8F897B", fillOpacity: 0.9 }).addTo(mini));
    L.circle([f.lat, f.lon], { radius: f.acc, color: "#2D6E8E", weight: 1, fillColor: "#2D6E8E", fillOpacity: 0.08 }).addTo(mini);
    const a = RV.offset(f.lat, f.lon, 16, f.heading - 18), b = RV.offset(f.lat, f.lon, 16, f.heading + 18);
    L.polygon([[f.lat, f.lon], a, b], { color: "#2D6E8E", weight: 0, fillOpacity: 0.18 }).addTo(mini);
    L.circleMarker([f.lat, f.lon], { radius: 6, color: "#fff", weight: 2, fillColor: "#2D6E8E", fillOpacity: 1 }).addTo(mini);
    if (cap.match.decision !== "nova") {
      cap.match.candidates.forEach((c, i) => L.marker([c.tree.lat, c.tree.lon], { icon: L.divIcon({ className: "", html: `<div class="zone-pin ${cap.choice === c.tree.id ? "on" : ""}" style="width:22px;height:22px;font-size:11px">${i + 1}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(mini));
    } else {
      const p = cap.sim.treePos || RV.offset(f.lat, f.lon, 5, f.heading);
      L.marker(p, { icon: L.divIcon({ className: "", html: `<div class="new-pin"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(mini);
    }
  }
  function destroyMini() { if (mini) { mini.remove(); mini = null; } }

  function reportStep() {
    const ai = cap.ai, isNew = cap.choice === "__new";
    const t = isNew ? null : RV.getTree(cap.choice);
    const pts = RV.pointsFor({ treeId: isNew ? null : cap.choice, isNew, signals: Array.from(cap.signals) });
    const fraud = RV.fraudChecks({ treeId: isNew ? null : cap.choice, fix: cap.sim.fix, gallery: cap.gallery, photoHash: cap.photoHash });
    const sig = Object.keys(RV.SIGNALS);
    const lv = (q) => (q === "bom" ? "low" : q === "regular" ? "mid" : "crit");
    const fillsGap = t && t.pop === "Não identificada";
    return `<div class="scr">
      <div class="scr-head"><div><h2>Laudo da foto</h2><span class="sub">Passo 4 de 5 · Resultado</span></div></div>
      ${stepsBar()}
      <div class="report">
        <div class="report-top"><div><b>${RV.esc(RV.cap(ai.species.pop))}</b><i>${RV.esc(ai.species.sci)}</i>${fillsGap ? `<div class="chip citizen" style="margin-top:6px;display:inline-block">Preenche espécie que faltava no cadastro</div>` : ""}</div><span class="conf">conf. ${Math.round(ai.species.conf * 100)}%</span></div>
        <div class="rgrid">
          <div><span>Saúde visível</span><strong><span class="score ${RV.healthLevel(ai.health.value)}">${ai.health.value}/100</span></strong></div>
          <div><span>Idade estimada</span><strong>${ai.age.min} a ${ai.age.max} anos</strong></div>
          <div><span>Altura</span><strong>~${ai.height.v} m</strong></div>
          <div><span>DAP</span><strong>~${ai.dap.v} cm</strong></div>
          <div><span>Tronco</span><strong><span class="score ${lv(ai.trunk)}">${ai.trunk}</span></strong></div>
          <div><span>Copa e galhos</span><strong><span class="score ${lv(ai.crown)}">${ai.crown}</span></strong></div>
          <div style="grid-column:1/-1;border-left:0"><span>Folhas</span><strong>${RV.esc(ai.leaves)}</strong></div>
        </div>
        <div class="cant">${RV.icon("eye", 16)}<span><b>Não dá para ver na foto:</b> ${ai.notAssessable.join(" e ").toLowerCase()}. ${ai.hiddenRiskHint ? RV.esc(ai.hiddenRiskHint) : "Por isso a foto nunca melhora a nota do cadastro."}</span></div>
      </div>
      <div class="field"><span>Confirme o que você vê (a IA marcou ${ai.detected.length})</span>
        <div class="opts">${sig.map((k) => `<label class="opt"><input type="checkbox" class="sig" value="${k}" ${cap.signals.has(k) ? "checked" : ""}/><span>${RV.esc(RV.SIGNALS[k].label)}${ai.signals[k] && ai.signals[k].p >= 0.5 ? `<small>IA: ${Math.round(ai.signals[k].p * 100)}% de certeza</small>` : ""}</span></label>`).join("")}</div>
      </div>
      <div class="field"><span>Pontos desta foto</span>
        <ul class="rlines report">${pts.lines.map(([l, v]) => `<li><span>${RV.esc(l)}</span><span class="mono">+${v}</span></li>`).join("")}
          <li><b>Total ${fraud.zero ? "(esta foto não pontua)" : "(pendente até validação)"}</b><b class="mono">${fraud.zero ? 0 : pts.total}</b></li></ul>
      </div>
      <button class="btn block" id="rep-go" style="margin-top:14px">Enviar para a prefeitura</button>
      <p class="legal">A foto é publicada sem rostos, placas nem localização exata da sua casa. Ao enviar, você concorda com o uso da imagem para gestão da arborização (LGPD).</p>
    </div>`;
  }

  function doneStep() {
    const o = S.observations.find((x) => x.id === lastObsId);
    if (!o) return `<div class="scr"><p>Envio não encontrado.</p></div>`;
    const t = RV.getTree(o.treeId);
    const dots = Array.from({ length: o.needed }, (_, i) => `<i class="${i < o.confirmations ? "on" : ""}"></i>`).join("");
    const credited = o.status === "validada";
    const rk = RV.ranking("bairro", "semana").find((x) => x.me);
    return `<div class="scr">
      <div class="scr-head"><div><h2>${credited ? "Foto validada" : "Foto enviada"}</h2><span class="sub">Passo 5 de 5</span></div></div>
      ${stepsBar()}
      <section class="thanks">
        <span class="thanks-ic">${RV.icon("check", 26)}</span>
        <h3>Obrigado pela sua contribuição!</h3>
        <p>${o.isNew ? "Você colocou uma árvore nova no mapa do Butantã." : `A ${RV.esc(t ? RV.name(t) : "árvore")} agora tem registro de hoje.`} A prefeitura e os vizinhos já veem a sua foto.</p>
        <dl class="thanks-kv">
          <div><dt>Espécie</dt><dd>${RV.esc(o.ai.species.pop)} <small>${Math.round(o.ai.species.conf * 100)}%</small></dd></div>
          <div><dt>Saúde visível</dt><dd>${o.ai.health.value}/100</dd></div>
          <div><dt>Idade estimada</dt><dd>${o.ai.age ? `${o.ai.age.min}–${o.ai.age.max} anos` : "n/d"}</dd></div>
          <div><dt>Sinais</dt><dd>${o.signals.length ? RV.esc(o.signals.map((x) => RV.SIGNALS[x].short.toLowerCase()).join(", ")) : "nenhum novo"}</dd></div>
        </dl>
      </section>
      <div class="reward">
        <div class="big">+${o.pts}</div>
        <span class="state ${credited ? "ok" : ""}">${credited ? "pontos creditados" : o.pts ? "pontos pendentes" : "relato aceito, sem pontos"}</span>
        <p style="margin-top:12px;font-size:13.5px">${o.isNew ? "Árvore nova cadastrada como provisória" : `Registro da ${RV.esc(t ? RV.name(t) : "árvore")} nº ${RV.esc(o.treeId.split("-").pop())} atualizado`}.</p>
        <div class="consensus"><span class="dots">${dots}</span><b>${o.confirmations} de ${o.needed} confirmações</b>
          <p class="muted" style="margin-top:4px">${credited ? `Validada por ${RV.esc(o.validatedBy)}.` : o.needed === 3 ? "Árvore nova ou sinal crítico: precisa de 3 confirmações (vizinhos ou gestor)." : "Precisa de 2 confirmações de vizinhos ou do gestor."} Na demonstração, as confirmações chegam em segundos.</p></div>
        <p class="muted" style="margin-top:12px;font-size:13px">Você está em ${rk ? rk.pos + "º" : "-"} no Butantã nesta semana.</p>
      </div>
      <div class="cap-actions"><button class="btn ghost" data-go="ranking">Ver ranking</button><button class="btn" id="again">Nova foto</button></div>
    </div>`;
  }

  /* ---------- ranking ---------- */
  function ranking() {
    const list = RV.ranking(rankScope, rankPeriod);
    const me = list.find((x) => x.me);
    const top10 = list.slice(0, 10);
    const rows = top10.concat(me.pos > 10 ? [me] : []);
    return `<div class="scr">
      <div class="scr-head"><div><h2>Ranking</h2><span class="sub">Pontos validados e pendentes</span></div></div>
      <div class="seg full" role="radiogroup" aria-label="Abrangência">${[["bairro", "Butantã"], ["cidade", "São Paulo"]].map(([k, l]) => `<button role="radio" aria-checked="${rankScope === k}" data-rs="${k}">${l}</button>`).join("")}</div>
      <div class="seg full" role="radiogroup" aria-label="Período" style="margin-top:8px">${[["semana", "Semana"], ["mes", "Mês"], ["geral", "Desde o início"]].map(([k, l]) => `<button role="radio" aria-checked="${rankPeriod === k}" data-rp="${k}">${l}</button>`).join("")}</div>
      <div class="podium">${list.slice(0, 3).map((p) => `<div><span>${p.pos}º</span><b>${RV.esc(p.name)}</b><strong>${fmtPts(p.pts)}</strong></div>`).join("")}</div>
      <ol class="rank-list">${rows.slice(3).map((p) => `<li class="${p.me ? "me" : ""}"><span class="p">${p.pos}º</span><span>${RV.esc(p.name)}${p.bairro && rankScope === "cidade" ? `<small>${RV.esc(p.bairro)}</small>` : ""}</span><span class="v">${fmtPts(p.pts)}</span></li>`).join("")}</ol>
      <div class="sec-h"><h3>Bairros: cobertura de vistorias</h3></div>
      <ul class="hbars">${RV.bairros().map((b) => `<li class="${b.name === "Butantã" ? "me" : ""}"><span>${b.name}</span><span class="bar"><i style="width:${b.pct}%"></i></span><span class="v">${b.pct}%</span></li>`).join("")}</ul>
      <p class="legal">O ranking mostra apelidos, nunca nome completo ou endereço. Contas suspeitas de fraude são retiradas e têm os pontos estornados.</p>
    </div>`;
  }

  /* ---------- carteira ---------- */
  function carteira() {
    const w = RV.wallet(), en = RV.redeemInfo("energia"), ip = RV.redeemInfo("iptu");
    const led = S.ledger.slice().sort((a, b) => b.at - a.at).slice(0, 10);
    const card = (kind, icon, title, sub, info, period) => `<div class="redeem">
      <div class="redeem-top">${RV.icon(icon, 22)}<div><b>${title}</b><small>${sub}</small></div></div>
      <div class="bar"><i style="width:${Math.round((info.used / info.cap) * 100)}%"></i></div>
      <div class="cap"><span>R$ ${info.used} usados</span><span>teto R$ ${info.cap}/${period}</span></div>
      <button class="btn block sm" data-redeem="${kind}" ${info.possible >= 10 ? "" : "disabled"}>${info.possible >= 10 ? `Trocar 1.000 pts por R$ 10` : info.room < 10 ? "Teto do período atingido" : "Saldo insuficiente"}</button>
    </div>`;
    return `<div class="scr">
      <div class="scr-head"><div><h2>Carteira</h2><span class="sub">1.000 pts = R$ 10 (valor ilustrativo)</span></div></div>
      <div class="balance"><span>Saldo disponível</span><strong>${fmtPts(w.balance)} pts</strong><small>${fmtPts(w.pending)} pts aguardando validação · equivale a R$ ${(w.balance / 100).toFixed(2).replace(".", ",")}</small></div>
      ${card("energia", "bolt", "Conta de luz", "Crédito na fatura · instalação nº ••••4821", en, "mês")}
      ${card("iptu", "building", "IPTU", "Abatimento no carnê · imóvel SQL •••.•••.••21-0", ip, "ano")}
      <div class="sec-h"><h3>Requisitos para resgatar</h3></div>
      <ul class="reqs">
        <li>${RV.icon("check", 15)}CPF verificado pelo Gov.br (nível prata)</li>
        <li>${RV.icon("check", 15)}Conta com mais de 30 dias e ${S.user.acceptedObs || 0} fotos aceitas (mínimo 10)</li>
        <li>${RV.icon("check", 15)}Titular da instalação e do imóvel</li>
      </ul>
      <div class="sec-h"><h3>Extrato</h3></div>
      <ul class="ledger">${led.map((e) => `<li><span>${RV.esc(e.label)}</span><span class="v ${e.status === "resgatado" ? "neg" : e.status === "pendente" ? "pend" : e.status === "estornado" ? "est" : ""}">${e.status === "resgatado" ? "−" : "+"}${fmtPts(e.pts)}</span><small>${new Date(e.at).toLocaleDateString("pt-BR")} · ${e.status}</small></li>`).join("")}</ul>
      <p class="legal">Proposta: o desconto no IPTU depende de lei municipal (no modelo dos créditos da Nota Fiscal Paulistana) e o crédito na conta de luz, de acordo com a distribuidora. Os valores e tetos aqui são ilustrativos.</p>
    </div>`;
  }

  /* ---------- eventos dentro do celular ---------- */
  function bind() {
    const sc = screen();
    sc.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => C.go(b.dataset.go)));
    sc.querySelectorAll("[data-mission]").forEach((b) => (b.onclick = () => C.startCapture(b.dataset.mission)));
    sc.querySelectorAll("[data-mf]").forEach((b) => (b.onclick = () => { missionFilter = b.dataset.mf; render(); }));
    sc.querySelectorAll("[data-rs]").forEach((b) => (b.onclick = () => { rankScope = b.dataset.rs; render(); }));
    sc.querySelectorAll("[data-rp]").forEach((b) => (b.onclick = () => { rankPeriod = b.dataset.rp; render(); }));
    sc.querySelectorAll("[data-redeem]").forEach((b) => (b.onclick = () => {
      const r = RV.redeem(b.dataset.redeem);
      RV.toast(r.ok ? `R$ ${r.valor} enviados para ${b.dataset.redeem === "energia" ? "a distribuidora" : "a Prefeitura"}. Aparece na próxima fatura.` : "Não foi possível resgatar agora.");
      render(); RV.app.updateBadges();
    }));
    if (tab !== "camera") return;
    const file = RV.$("#cap-file", sc);
    if (file) file.onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = (ev) => { cap.photo = ev.target.result; cap.photoHash = "h" + RV.hashStr(cap.photo.slice(0, 5000) + f.size); cap.gallery = false; render(); };
      rd.readAsDataURL(f);
    };
    const demo = RV.$("#cap-demo", sc);
    if (demo) demo.onclick = () => { cap.sim = null; cap.photo = demoPhotoFor(); cap.photoHash = "d" + cap.seed; render(); };
    sc.querySelectorAll('input[name="sc"]').forEach((r) => (r.onchange = () => { cap.scenario = r.value; cap.sim = null; if (cap.photoHash && cap.photoHash[0] === "d") cap.photo = demoPhotoFor(); render(); }));
    const go = RV.$("#cap-go", sc);
    if (go) go.onclick = () => { simulate(); step = 2; render(); runAnalysis(); };
    sc.querySelectorAll('input[name="cand"]').forEach((r) => (r.onchange = () => { cap.choice = r.value; RV.$("#match-go").disabled = false; drawMini(); renderPipeline(); }));
    const mg = RV.$("#match-go", sc);
    if (mg) mg.onclick = () => { step = 4; render(); };
    sc.querySelectorAll(".sig").forEach((c) => (c.onchange = () => { if (c.checked) cap.signals.add(c.value); else cap.signals.delete(c.value); const top = sc.scrollTop; render(); screen().scrollTop = top; }));
    const rg = RV.$("#rep-go", sc);
    if (rg) rg.onclick = submit;
    const ag = RV.$("#again", sc);
    if (ag) ag.onclick = () => C.startCapture(null);
  }

  function submit() {
    const isNew = cap.choice === "__new";
    const treePos = isNew ? (cap.sim.treePos || RV.offset(cap.sim.fix.lat, cap.sim.fix.lon, 5, cap.sim.fix.heading)) : null;
    const top = cap.match.candidates.find((c) => c.tree.id === cap.choice);
    const res = RV.submitObservation({
      scenario: cap.scenario, treeId: isNew ? null : cap.choice, isNew, treePos, fix: cap.sim.fix,
      match: { decision: cap.match.decision, score: top ? top.score : 0, candidates: cap.match.candidates.map((c) => ({ id: c.tree.id, d: Math.round(c.d * 10) / 10, score: Math.round(c.score * 100) / 100 })) },
      ai: cap.ai, signals: Array.from(cap.signals), photo: cap.photo, photoHash: cap.photoHash, gallery: cap.gallery
    });
    if (res.blocked) { RV.toast("Envio bloqueado: esta mesma foto já foi enviada antes."); cap.blocked = res.fraud; renderPipeline(); return; }
    lastObsId = res.obs.id;
    cap.sent = res.obs;
    RV.$("#feed").insertAdjacentHTML("afterbegin", `<li><time>${RV.nowLabel()}</time><span>Você enviou foto de ${RV.esc(RV.cap(res.obs.ai.species.pop))}${res.obs.isNew ? " (árvore nova)" : ""}. ${res.obs.pts} pts pendentes.</span></li>`);
    step = 5; render(); RV.app.updateBadges();
  }

  /* ---------- painel "Por trás da foto" ---------- */
  function renderPipeline() {
    const el = RV.$("#pipeline");
    if (!el) return;
    const o = cap && cap.sent ? S.observations.find((x) => x.id === cap.sent.id) : null;
    const f = cap && cap.sim ? cap.sim.fix : null;
    const row = (k, sub, v, live) => `<li class="${live ? "live" : ""}"><div class="pl-k">${k}<small>${sub}</small></div><div class="pl-v ${v ? "" : "wait"}">${v || "aguardando"}</div></li>`;
    const pct = (x) => (x * 100).toFixed(0);

    const capV = f ? `<dl class="kv"><dt>Origem</dt><dd>${cap.gallery ? "galeria" : "câmera do app"}</dd><dt>GPS</dt><dd>${f.lat.toFixed(6)}, ${f.lon.toFixed(6)} (± ${f.acc} m)</dd><dt>Bússola</dt><dd>${f.heading}°</dd><dt>Impressão da foto</dt><dd>${RV.esc(cap.photoHash || "-")}</dd></dl>` : "";
    const aiV = cap && cap.ai ? `<dl class="kv"><dt>Espécie</dt><dd>${RV.esc(cap.ai.species.sci)} · ${pct(cap.ai.species.conf)}%</dd>${cap.ai.species.alts.map((a) => `<dt>Alternativa</dt><dd>${RV.esc(a.sci)} · ${pct(a.conf)}%</dd>`).join("")}<dt>Saúde visível</dt><dd>${cap.ai.health.value}/100</dd><dt>Idade</dt><dd>${cap.ai.age.min}–${cap.ai.age.max} anos (conf. ${pct(cap.ai.age.conf)}%)</dd><dt>Sinais</dt><dd>${cap.ai.detected.length ? cap.ai.detected.map((s) => `${s} ${pct(cap.ai.signals[s].p)}%`).join(", ") : "nenhum"}</dd><dt>Não avaliável</dt><dd>oco, raiz abaixo do solo</dd><dt>Modelo</dt><dd>${RV.esc(cap.ai.model)}</dd></dl>` : "";
    const mV = cap && cap.match ? `<table class="ctable"><thead><tr><th>Candidata</th><th>dist.</th><th>direção</th><th>espécie</th><th>porte</th><th>imagem</th><th>score</th></tr></thead><tbody>
      ${cap.match.all.slice(0, 4).map((c, i) => `<tr class="${cap.choice === c.tree.id ? "win" : ""}"><td>${i + 1}. ${RV.esc(RV.name(c.tree))} nº ${RV.esc(c.tree.id.split("-").pop())}</td><td>${c.d.toFixed(1)} m</td><td>${c.parts.brg.toFixed(2)}</td><td>${c.parts.sp.toFixed(2)}</td><td>${c.parts.dim.toFixed(2)}</td><td>${c.parts.img.toFixed(2)}</td><td>${c.score.toFixed(2)}</td></tr>`).join("") || `<tr><td colspan="7">nenhuma árvore em ${Math.round(cap.match.radius)} m</td></tr>`}
      </tbody></table><p style="margin-top:6px">Decisão: <b>${{ auto: "mesma árvore (automático)", confirmar: "perguntar ao cidadão", nova: "árvore nova provisória" }[cap.match.decision]}</b>${cap.choice ? ` · escolhida: ${cap.choice === "__new" ? "árvore nova" : "nº " + RV.esc(cap.choice.split("-").pop())}` : ""}. Pesos: distância 0,30 · direção 0,15 · espécie 0,20 · porte 0,10 · imagem 0,25.</p>` : "";
    const checks = cap && (cap.blocked || o || (cap.ai && step >= 4)) ? (cap.blocked || (o ? { checks: o.checks } : RV.fraudChecks({ treeId: cap.choice === "__new" ? null : cap.choice, fix: f, gallery: cap.gallery, photoHash: cap.photoHash }))).checks : null;
    const frV = checks ? `<ul class="checklist">${checks.map((c) => `<li class="${c.ok ? "ok" : "no"}">${RV.icon(c.ok ? "check" : "close", 15)}<span>${RV.esc(c.label)}</span></li>`).join("")}</ul>` : "";
    const conV = o ? `<span class="dots">${Array.from({ length: o.needed }, (_, i) => `<i class="${i < o.confirmations ? "on" : ""}"></i>`).join("")}</span>${o.confirmations}/${o.needed} · ${o.status === "validada" ? "validada por " + RV.esc(o.validatedBy) : o.status === "rejeitada" ? "rejeitada" : "vizinhos confirmando; a última confirmação pode vir do gestor na aba Gestão"}` : "";
    const ptsV = o ? `<ul class="checklist">${o.breakdown.map(([l, v]) => `<li class="ok"><span class="mono" style="min-width:42px">+${v}</span><span>${RV.esc(l)}</span></li>`).join("")}</ul><p style="margin-top:6px">${o.pts} pts · <b>${o.status === "validada" ? "creditados no extrato" : o.status === "rejeitada" ? "estornados" : "pendentes no extrato"}</b></p>` : "";

    el.innerHTML =
      row("1. Captura", "foto, GPS e bússola", capV, step === 1 || step === 2) +
      row("2. IA", "Gemini + Pl@ntNet (simulado)", aiV, step === 2) +
      row("3. Identificação", "existente ou nova?", mV, step === 3) +
      row("4. Antifraude", "regras de cada envio", frV, step === 4) +
      row("5. Consenso", "vizinhos e gestor", conV, o && o.status === "pendente") +
      row("6. Pontos", "extrato append-only", ptsV, !!o);
  }
  C.renderPipeline = renderPipeline;

  /* testes de antifraude para a apresentação */
  C.fraudDemo = (kind) => {
    if (!cap || !cap.sent) { RV.toast("Envie uma foto primeiro."); return; }
    if (kind === "repeat") {
      const res = RV.submitObservation({ ...cap.sent, treeId: cap.sent.treeId, isNew: false, fix: cap.sim.fix, ai: cap.ai, signals: Array.from(cap.signals), photoHash: cap.photoHash });
      RV.toast(res.blocked ? "Bloqueado: foto repetida detectada pela impressão digital da imagem." : "Aceito.");
      cap.blocked = res.fraud || null; renderPipeline();
    }
  };

  ["consensus", "validated", "rejected", "redeemed"].forEach((ev) => RV.on(ev, () => { if (S.view === "cidadao" && (tab !== "camera" || step === 5)) render(); else renderPipeline(); }));
  RV.on("stats", () => { if (S.view === "cidadao" && (tab === "home" || tab === "missoes")) render(); });

  C.feedSeed = () => {
    const f = RV.$("#feed");
    const items = [
      ["14:02", "Diego A. fotografou uma tipuana na Rua do Matão. Rachadura confirmada por 3 vizinhos."],
      ["13:47", "Prefeitura agendou poda emergencial do eucalipto nº 1724 (50 m, 60,7% deteriorado)."],
      ["13:15", "Marina S. identificou a espécie de uma árvore sem cadastro: ingá."],
      ["12:40", "Seu Antônio cadastrou uma árvore nova na Av. Prof. Mello Moraes."]
    ];
    f.innerHTML = items.map(([t, s]) => `<li><time>${t}</time><span>${RV.esc(s)}</span></li>`).join("");
  };
})();
