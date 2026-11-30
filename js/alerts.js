/* Raiz Viva: alertas do cidadão direto no mapa principal (no estilo do Waze).

   Fluxo: botão "Alertar" → o que você está vendo → foto (obrigatória) → arrasta o mapa até o alfinete
   ficar no lugar → enviar. O alerta aparece no mapa com data e hora; vizinhos respondem
   "Ainda está lá?" e, com 2 confirmações, os pontos são creditados. Dois "não está mais" tiram o alerta do mapa.
   Alerta confirmado em cima de uma árvore soma o sinal correspondente ao risco dela.
   Segurança: durante temporal o alerta é aceito, mas vale 0 ponto; em perigo imediato, 193 / 199. */
(function () {
  "use strict";
  const RV = window.RV, S = RV.state;
  const A = (RV.alerts = {});
  const DAY = 86400000, HOUR = 3600000;

  A.TYPES = {
    galho:     { label: "Galho quebrado ou pendurado", short: "Galho pendurado", icon: "alert", sev: "high", signal: "galhoSeco", pen: 10 },
    caida:     { label: "Árvore caída", short: "Árvore caída", icon: "tree", sev: "crit", signal: null, pen: 0 },
    inclinada: { label: "Árvore inclinando", short: "Inclinando", icon: "alert", sev: "crit", signal: "inclinacao", pen: 16 },
    fios:      { label: "Galho encostando nos fios", short: "Galho nos fios", icon: "zap", sev: "crit", signal: "fios", pen: 16 },
    rachadura: { label: "Rachadura ou oco no tronco", short: "Rachadura", icon: "eye", sev: "high", signal: "rachadura", pen: 14 },
    raiz:      { label: "Raiz levantando a calçada", short: "Raiz exposta", icon: "leaf", sev: "mid", signal: "raiz", pen: 10 }
  };
  A.photos = new Map(); // só na sessão (fotos não cabem no localStorage)

  let map, layer, draft = null, seq = Date.now() % 100000;
  const markers = new Map();

  const nearestTree = (lat, lon) => {
    const near = RV.nearby(lat, lon, 18).sort((a, b) => a.d - b.d)[0];
    return near ? { tree: near.tree, d: Math.round(near.d) } : null;
  };
  const photoOf = (a) => A.photos.get(a.id) || (a.treeId && RV.getTree(a.treeId) ? RV.treeIllustration(RV.getTree(a.treeId)) : RV.treeIllustration({ pop: "", h: 10, st: "Vigorosa", fl: [] }));
  const when = (ms) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  A.active = () => S.alerts.filter((a) => a.status !== "resolvido");

  /* ---------- alertas de vizinhos para a demonstração ---------- */
  function seed() {
    if (S.alertsSeeded) return;
    const ranked = RV.trees.filter((t) => t.h && RV.risk(t) >= 60).sort((a, b) => RV.risk(b) - RV.risk(a));
    const plan = [
      [0, "galho", 18 / 60, 3, "Marina S."], [6, "fios", 2.7, 5, "Diego A."], [14, "rachadura", 26, 2, "Seu Antônio"],
      [27, "raiz", 4 * 24, 1, "Júlia R."], [40, "inclinada", 9 * 24, 1, "Paulo M."]
    ];
    const now = Date.now();
    plan.forEach(([i, type, hAgo, conf, who]) => {
      let t = ranked[i] || ranked[0];
      if (type === "fios") t = ranked.find((x) => RV.power(x)) || t;
      const off = RV.offset ? RV.offset(t.lat, t.lon, 2.5, (i * 47) % 360) : [t.lat, t.lon];
      S.alerts.push({ id: "ALR-s" + i, at: now - hAgo * HOUR, type, lat: off[0], lon: off[1], treeId: t.id, user: who, own: false,
        confirmations: conf, needed: 2, dismissals: hAgo > 48 ? 1 : 0, votes: [], status: conf >= 2 ? "confirmado" : "ativo", pts: 0 });
    });
    S.alertsSeeded = true;
    RV.save();
  }

  /* ---------- marcadores ---------- */
  function pinHtml(a) {
    const ty = A.TYPES[a.type], old = Date.now() - a.at > 3 * DAY;
    return `<div class="al-pin sev-${ty.sev} ${old ? "old" : ""} ${a.status === "ativo" ? "pending" : ""}">${RV.icon(ty.icon, 15)}</div>`;
  }
  function tipHtml(a) {
    const ty = A.TYPES[a.type], t = a.treeId ? RV.getTree(a.treeId) : null;
    const real = A.photos.has(a.id);
    return `<div class="hc al-card">
      <div class="ph-wrap"><img src="${photoOf(a)}" alt="" width="300" height="150" /><span class="ph-stamp ${real ? "" : "muted-stamp"}">${real ? "Foto do alerta" : "Ilustração"} · ${when(a.at)} · ${RV.ago(a.at)}</span></div>
      <div class="hc-body">
        <div class="hc-top"><span class="al-sev sev-${ty.sev}">${ty.sev === "crit" ? "Perigo" : ty.sev === "high" ? "Atenção" : "Aviso"}</span><span class="hc-tag">alerta cidadão</span></div>
        <b class="hc-name">${ty.label}</b>
        <p class="hc-loc"><span class="mono">${a.lat.toFixed(6)}, ${a.lon.toFixed(6)}</span></p>
        <p class="al-meta">${t ? `${RV.esc(RV.name(t))} nº ${RV.esc(t.id.split("-").pop())}` : "Sem árvore cadastrada a menos de 18 m"} · enviado por ${RV.esc(a.own ? "você" : a.user)}</p>
        <p class="al-conf">${a.status === "confirmado" ? `<b>Confirmado</b> por ${a.confirmations} vizinhos` : `${a.confirmations} de ${a.needed} confirmações`}${a.dismissals ? ` · ${a.dismissals} disse${a.dismissals > 1 ? "ram" : ""} que já foi resolvido` : ""}</p>
        <small class="hc-foot">Clique para confirmar ou avisar que já foi resolvido</small>
      </div></div>`;
  }
  function popHtml(a) {
    const ty = A.TYPES[a.type], voted = a.votes.includes(S.user.handle);
    const body = a.own
      ? `<p>Seu alerta. ${a.status === "confirmado" ? `Confirmado: +${a.pts} pts creditados.` : `Aguardando vizinhos (${a.confirmations}/${a.needed}). Os pontos ficam pendentes até lá.`}</p>`
      : voted ? `<p>Obrigado, sua resposta já foi registrada.</p>`
      : `<p class="al-q">Ainda está lá?</p>
         <div class="al-acts"><button class="btn al-act" data-act="yes" data-id="${a.id}">${RV.icon("check", 16)}Sim, ainda está</button>
         <button class="btn ghost al-act" data-act="no" data-id="${a.id}">Não está mais</button></div>
         <p class="fine">Confirmar vale +${RV.POINTS.confirmarAlerta} pts. Só responda se estiver vendo o local.</p>`;
    return `<div class="al-pop"><b>${ty.label}</b><small>${when(a.at)} · ${RV.ago(a.at)}</small>${body}
      ${a.treeId ? `<button class="link al-act" data-act="tree" data-id="${a.id}">Abrir ficha da árvore</button>` : ""}</div>`;
  }
  function draw(a) {
    if (markers.has(a.id)) { layer.removeLayer(markers.get(a.id)); markers.delete(a.id); }
    if (a.status === "resolvido") return;
    const m = L.marker([a.lat, a.lon], { icon: L.divIcon({ className: "", html: pinHtml(a), iconSize: [32, 38], iconAnchor: [16, 38] }), zIndexOffset: 800, keyboard: true, title: A.TYPES[a.type].label })
      .bindTooltip(() => tipHtml(a), { direction: "auto", className: "tree-tip", opacity: 1, offset: [10, -18] })
      .bindPopup(() => popHtml(a), { className: "al-popup", maxWidth: 280, offset: [0, -30] });
    m.addTo(layer); markers.set(a.id, m);
  }
  A.redraw = () => { layer.clearLayers(); markers.clear(); if (S.showAlerts) A.active().forEach(draw); count(); };
  function count() {
    const el = RV.$("#alert-count"); if (!el) return;
    const n = A.active().filter((a) => Date.now() - a.at < 7 * DAY).length;
    el.textContent = n ? `${n} alerta${n > 1 ? "s" : ""} no mapa` : "";
  }

  /* ---------- votos ---------- */
  function vote(id, yes) {
    const a = S.alerts.find((x) => x.id === id); if (!a || a.votes.includes(S.user.handle)) return;
    a.votes.push(S.user.handle);
    if (yes) {
      a.confirmations++;
      if (a.confirmations >= a.needed) a.status = "confirmado";
      S.ledger.push({ id: "L-v" + (++seq), obsId: a.id, pts: RV.POINTS.confirmarAlerta, label: `Confirmou alerta: ${A.TYPES[a.type].short}`, at: Date.now(), status: "creditado" });
      RV.toast(`Obrigado. +${RV.POINTS.confirmarAlerta} pts por confirmar o alerta.`);
    } else {
      a.dismissals++;
      if (a.dismissals >= 2) { a.status = "resolvido"; RV.toast("Alerta retirado do mapa: dois vizinhos disseram que já foi resolvido."); }
      else RV.toast("Anotado. O alerta sai do mapa quando mais um vizinho disser o mesmo.");
    }
    RV.save(); map.closePopup(); A.redraw(); RV.mapView.update(); RV.app && RV.app.updateBadges();
  }

  /* ---------- risco: alerta confirmado soma o sinal à árvore ---------- */
  A.penaltyFor = (t) => {
    let p = 0;
    A.active().forEach((a) => { if (a.treeId === t.id && a.status === "confirmado" && Date.now() - a.at < 30 * DAY) p = Math.max(p, A.TYPES[a.type].pen); });
    return p;
  };
  const baseRisk = RV.risk;
  RV.risk = (t, wind, mm) => { const r = baseRisk(t, wind, mm); const p = A.penaltyFor(t); return p ? RV.clamp(r + p, 5, 100) : r; };
  const baseHist = RV.treeHistory;
  RV.treeHistory = (t) => {
    const items = baseHist(t);
    S.alerts.filter((a) => a.treeId === t.id).forEach((a) => items.unshift({ cit: true, date: when(a.at), text: `Alerta no mapa: ${A.TYPES[a.type].label.toLowerCase()} (${a.status === "resolvido" ? "resolvido" : a.status === "confirmado" ? `confirmado por ${a.confirmations}` : "aguardando confirmação"}).` }));
    return items;
  };

  /* ---------- painel de envio ---------- */
  const panel = () => RV.$("#report");
  A.open = () => {
    draft = { type: null, photo: null, real: false, at: null };
    map.closePopup(); map.eachLayer((l) => l.closeTooltip && l.closeTooltip());
    panel().hidden = false;
    RV.$(".map-wrap").classList.add("placing");
    RV.$("#btn-alert").setAttribute("aria-expanded", "true");
    renderPanel();
    map.on("move", onMove);
  };
  A.close = () => {
    draft = null; panel().hidden = true;
    RV.$(".map-wrap").classList.remove("placing");
    RV.$("#btn-alert").setAttribute("aria-expanded", "false");
    map.off("move", onMove);
  };
  const onMove = RV.rafThrottle(() => { const el = RV.$("#rp-where"); if (el) el.innerHTML = whereText(); });
  function whereText() {
    const c = map.getCenter(), n = nearestTree(c.lat, c.lng);
    return n ? `Sobre <b>${RV.esc(RV.name(n.tree))} nº ${RV.esc(n.tree.id.split("-").pop())}</b> (${n.d} m do alfinete)` : "Nenhuma árvore cadastrada a menos de 18 m do alfinete";
  }
  function renderPanel() {
    const p = panel(), storm = RV.fieldworkPaused();
    if (!draft.type) {
      p.innerHTML = `<header class="rp-head"><b>O que você está vendo?</b><button class="tool-btn" data-rp="close" aria-label="Fechar">${RV.icon("close", 18)}</button></header>
        <div class="rp-grid">${Object.entries(A.TYPES).map(([k, ty]) => `<button class="rp-type sev-${ty.sev}" data-type="${k}"><span class="rp-ic">${RV.icon(ty.icon, 22)}</span>${ty.label}</button>`).join("")}</div>
        <p class="rp-safe">${RV.icon("alert", 15)}<span>Em perigo imediato, ligue <b>193</b> (Bombeiros) ou <b>199</b> (Defesa Civil). Não pare no meio da rua para fotografar.</span></p>`;
    } else {
      const ty = A.TYPES[draft.type];
      p.innerHTML = `<header class="rp-head"><button class="link" data-rp="back">${RV.icon("chevL", 16)}Trocar</button><b>${ty.label}</b><button class="tool-btn" data-rp="close" aria-label="Fechar">${RV.icon("close", 18)}</button></header>
        <div class="rp-photo">${draft.photo
          ? `<div class="ph-wrap"><img src="${draft.photo}" alt="Foto do alerta" /><span class="ph-stamp">${draft.real ? "Foto" : "Foto de demonstração"} · ${when(draft.at)}</span></div>`
          : `<label class="btn rp-cam">${RV.icon("camera", 18)}Tirar foto<input type="file" accept="image/*" capture="environment" id="rp-file" hidden /></label>
             <button class="btn ghost" data-rp="demo">${RV.icon("image", 18)}Foto de demonstração</button>`}</div>
        <p class="rp-where">${RV.icon("pin", 16)}<span id="rp-where">${whereText()}</span></p>
        <p class="fine">Arraste o mapa até o alfinete ficar sobre o local.</p>
        <p class="rp-pts">${storm ? "Temporal em curso: o alerta é aceito, mas não vale pontos. Sua segurança vem primeiro." : `<b>+${RV.POINTS.alerta} pts</b> quando 2 vizinhos confirmarem`}</p>
        <button class="btn rp-send" data-rp="send" ${draft.photo ? "" : "disabled"}>Enviar alerta</button>`;
    }
    RV.$$("[data-type]", p).forEach((b) => (b.onclick = () => { draft.type = b.dataset.type; renderPanel(); }));
    RV.$$("[data-rp]", p).forEach((b) => (b.onclick = () => {
      const k = b.dataset.rp;
      if (k === "close") A.close();
      if (k === "back") { draft.type = null; renderPanel(); }
      if (k === "demo") { const c = map.getCenter(), n = nearestTree(c.lat, c.lng); draft.photo = RV.treeIllustration(n ? n.tree : { pop: "", h: 10, st: "Vigorosa", fl: [] }); draft.real = false; draft.at = Date.now(); renderPanel(); }
      if (k === "send") submit();
    }));
    const f = RV.$("#rp-file", p);
    if (f) f.onchange = (e) => {
      const file = e.target.files[0]; if (!file) return;
      const rd = new FileReader();
      rd.onload = (ev) => shrink(ev.target.result, (url) => { draft.photo = url; draft.real = true; draft.at = Date.now(); renderPanel(); });
      rd.readAsDataURL(file);
    };
    const first = p.querySelector("[data-type], .rp-cam, [data-rp='send']"); if (first) first.focus({ preventScroll: true });
  }
  function shrink(src, done) {
    const img = new Image();
    img.onload = () => { const k = Math.min(1, 640 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); done(c.toDataURL("image/jpeg", 0.8)); };
    img.onerror = () => done(src);
    img.src = src;
  }
  function submit() {
    const c = map.getCenter(), n = nearestTree(c.lat, c.lng), storm = RV.fieldworkPaused();
    const a = { id: "ALR-" + (++seq), at: draft.at || Date.now(), type: draft.type, lat: c.lat, lon: c.lng, treeId: n ? n.tree.id : null,
      user: S.user.handle, own: true, confirmations: 0, needed: 2, dismissals: 0, votes: [], status: "ativo", pts: storm ? 0 : RV.POINTS.alerta };
    S.alerts.push(a);
    if (draft.photo) A.photos.set(a.id, draft.photo);
    if (a.pts) S.ledger.push({ id: "L-" + a.id, obsId: a.id, pts: a.pts, label: `Alerta com foto: ${A.TYPES[a.type].short}`, at: Date.now(), status: "pendente" });
    RV.save(); A.close(); A.redraw();
    RV.toast(a.pts ? `Alerta enviado. +${a.pts} pts ficam pendentes até 2 vizinhos confirmarem.` : "Alerta enviado. Obrigado, e fique em local seguro.");
    RV.app && RV.app.updateBadges();
    RV.emit("alert", a);
    simulateNeighbors(a);
  }
  /* na vida real os vizinhos levam minutos ou horas; na demonstração, segundos */
  function simulateNeighbors(a) {
    [4000, 9000].forEach((ms) => setTimeout(() => {
      const x = S.alerts.find((y) => y.id === a.id); if (!x || x.status !== "ativo") return;
      x.confirmations++;
      if (x.confirmations >= x.needed) {
        x.status = "confirmado";
        const e = S.ledger.find((l) => l.obsId === x.id && l.status === "pendente"); if (e) e.status = "creditado";
        RV.toast(x.pts ? `Seu alerta foi confirmado por 2 vizinhos: +${x.pts} pts creditados.` : "Seu alerta foi confirmado por 2 vizinhos.");
      }
      RV.save(); A.redraw(); RV.mapView.update(); RV.app && RV.app.updateBadges();
    }, ms));
  }

  A.init = () => {
    map = RV.mapView.leaflet();
    layer = L.layerGroup().addTo(map);
    seed();
    A.redraw();
    S.alerts.filter((a) => a.own && a.status === "ativo").forEach(simulateNeighbors);
    RV.$("#btn-alert").addEventListener("click", () => (panel().hidden ? A.open() : A.close()));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && draft) A.close(); });
    map.getContainer().addEventListener("click", (e) => {
      const b = e.target.closest(".al-act"); if (!b) return;
      const a = S.alerts.find((x) => x.id === b.dataset.id); if (!a) return;
      if (b.dataset.act === "tree") { map.closePopup(); RV.mapView.select(a.treeId, true); }
      else vote(a.id, b.dataset.act === "yes");
    });
  };
})();
