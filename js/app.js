/* Raiz Viva — inicialização e controles globais. */
(function () {
  "use strict";
  const RV = window.RV, S = RV.state;
  const A = (RV.app = {});

  if (!RV.DATA || !RV.trees.length) {
    document.getElementById("main").innerHTML = `<p class="empty" style="padding:40px">Não foi possível carregar data/trees.js.</p>`;
    return;
  }
  RV.hydrateIcons();

  /* ---------- abas principais (padrão ARIA tabs com setas) ---------- */
  const tabs = RV.$$(".view-tab");
  A.switchView = (name, focus) => {
    S.view = name;
    tabs.forEach((t) => {
      const on = t.dataset.view === name;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    RV.$$(".view").forEach((v) => { const on = v.id === `view-${name}`; v.classList.toggle("active", on); v.hidden = !on; });
    if (name === "map") setTimeout(RV.mapView.invalidate, 40);
    if (name === "gestao") RV.gestao.render();
    if (name === "cidadao") RV.cidadao.render();
    if (typeof syncMnav === "function") syncMnav();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => A.switchView(t.dataset.view));
    t.addEventListener("keydown", (e) => {
      const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (k) { e.preventDefault(); A.switchView(tabs[(i + k + tabs.length) % tabs.length].dataset.view, true); }
      if (e.key === "Home") { e.preventDefault(); A.switchView(tabs[0].dataset.view, true); }
      if (e.key === "End") { e.preventDefault(); A.switchView(tabs[tabs.length - 1].dataset.view, true); }
    });
  });
  RV.$$("[data-goto]").forEach((b) => b.addEventListener("click", () => A.switchView(b.dataset.goto)));
  RV.$("#pts-pill").addEventListener("click", () => { A.switchView("cidadao"); RV.cidadao.go("carteira"); });

  /* radiogroups com setas */
  function arrowRadios(container, onPick) {
    const items = () => RV.$$('[role="radio"]', container);
    container.addEventListener("keydown", (e) => {
      const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      const list = items(), i = list.indexOf(document.activeElement);
      const next = list[(i + k + list.length) % list.length];
      next.focus(); onPick(next);
    });
  }

  /* ---------- navegação do celular (mesmo sistema para cidadão e gestor) ---------- */
  const mq = window.matchMedia("(max-width: 760px)");
  function syncMnav() {
    let key = S.view;
    if (S.view === "cidadao") { const t = RV.cidadao.current ? RV.cidadao.current() : "home"; key = "cidadao:" + (t === "camera" ? "camera" : t === "missoes" ? "missoes" : "home"); }
    RV.$$("#mnav button").forEach((b) => { if (b.dataset.go === key) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  }
  RV.$("#mnav").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-go]"); if (!b) return;
    const [view, sub] = b.dataset.go.split(":");
    A.switchView(view);
    if (sub === "camera") RV.cidadao.startCapture(null); else if (sub) RV.cidadao.go(sub);
    syncMnav();
  });
  RV.on("cit-tab", syncMnav);

  /* ---------- clima ---------- */
  const slider = RV.$("#wind");
  let liveOn = false;
  A.setWind = (v, live = false, soil = null) => {
    liveOn = live;
    S.windKmh = Number(v);
    S.soilMm = soil;
    slider.value = S.windKmh;
    RV.$$(".wx-btn").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.wind === "live" ? live : !live && Math.abs(Number(b.dataset.wind) - S.windKmh) <= 6)));
    const sat = RV.saturation();
    RV.$("#wind-readout").textContent = S.soilMm != null
      ? `${S.windKmh} km/h · chuva 24 h: ${String(S.soilMm).replace(".", ",")} mm`
      : `${S.windKmh} km/h · ${RV.rainMm(S.windKmh)} mm/h`;
    RV.$("#soil-readout").innerHTML = `Solo: <b>${sat >= 0.99 ? "encharcado" : sat >= 0.4 ? "muito úmido" : sat > 0 ? "úmido" : "seco"}</b> · ${24 * sat * 0.67 < 1 ? "a chuva ainda não pesa no risco" : `a chuva soma de ${Math.round(24 * sat * 0.15)} a ${Math.round(24 * sat * 0.67)} pts no risco`}`;
    RV.$("#wind-label").textContent = RV.weatherLabel(S.windKmh);
    RV.mapView.update();
    RV.save();
  };
  slider.addEventListener("input", (e) => { fcHour = null; A.setWind(e.target.value); renderForecast(); });
  const pickWx = (b) => {
    fcHour = null; setTimeout(renderForecast);
    if (b.dataset.wind !== "live") return A.setWind(b.dataset.wind);
    if (RV.wind.live) { A.setWind(RV.clamp(RV.wind.live.gust, 15, 85), true, RV.wind.live.rain24 != null ? Math.round(RV.wind.live.rain24 * 10) / 10 : null); RV.toast(`Rajada de agora no Butantã: ${RV.wind.live.gust} km/h, vindo de ${RV.wind.compass(RV.wind.live.dir)} (${RV.wind.source}).`); }
    else RV.toast("Vento de agora indisponível (sem internet ou serviço fora do ar). Use os cenários simulados.");
  };
  RV.$$(".wx-btn").forEach((b) => b.addEventListener("click", () => pickWx(b)));
  arrowRadios(RV.$(".wx"), pickWx);

  /* previsão de rajadas: barras das próximas 48 h e quantas árvores passam para "alto" no pico */
  /* previsão de rajadas: barras das próximas 48 h; as horas de vento mais forte viram botões
     que mostram no mapa quais árvores passam para "alto" naquela hora (modelo de vento do grupo) */
  let fcHour = null;
  const hourLabel = (d) => d.toLocaleString("pt-BR", { weekday: "short", hour: "2-digit" }) + "h";
  A.analyzeHour = (i) => {
    const h = RV.wind.forecast && RV.wind.forecast[i]; if (!h) return;
    fcHour = i;
    A.setMode("wind");
    A.setWind(RV.clamp(h.gust, 15, 85), false, RV.wind.soilAt(i));
    renderForecast();
  };

  /* ---------- tempo de agora + temperatura e chuva das próximas 48 h ---------- */
  const deg = (v) => (v == null ? "–" : `${Math.round(v)}°`);
  const mm = (v) => (v == null ? "–" : `${v < 10 ? v.toFixed(1).replace(".", ",") : Math.round(v)} mm`);
  const sum = (arr, k) => arr.reduce((a, h) => a + (h[k] || 0), 0);
  function nowCard(lv, fc) {
    if (!lv || lv.temp == null) return "";
    const next24 = (fc || []).slice(0, 24);
    const rainNext = sum(next24, "rainMm");
    const wet = (lv.rain24 || 0) + rainNext;
    const stormMax = next24.reduce((a, h) => Math.max(a, h.storm || 0), 0);
    const hot = next24.reduce((a, h) => Math.max(a, h.temp == null ? -99 : h.temp), lv.temp);
    const notes = [];
    if (wet >= 30) notes.push(`<b>Solo vai encharcar:</b> ${mm(lv.rain24)} nas últimas 24 h e ${mm(rainNext)} previstos nas próximas 24 h. Solo saturado segura menos a raiz; no modo "Agora" o risco já soma a chuva, com peso maior para árvores com problema na raiz ou inclinadas.`);
    if (stormMax >= 40) notes.push(`<b>Tempestade:</b> até ${stormMax}% de chance nas próximas 24 h. Rajadas fortes e chuva intensa costumam vir juntas.`);
    if (hot >= 32) notes.push(`<b>Calor:</b> máxima de ${deg(hot)} prevista. Tarde quente favorece temporal no fim do dia.`);
    return `<div class="wx-now">
      <div class="wx-now-main"><span class="wx-now-t mono">${deg(lv.temp)}</span><span class="wx-now-c">${RV.esc(lv.cond || "Tempo agora")}<small>sensação ${deg(lv.feels)}${lv.tMax != null ? ` · 24 h: ${deg(lv.tMin)} a ${deg(lv.tMax)}` : ""}</small></span></div>
      <dl class="wx-now-kv">
        <div><dt>Chance de chuva</dt><dd class="mono">${lv.rainProb == null ? "–" : lv.rainProb + "%"}</dd></div>
        <div><dt>Chuva em 24 h</dt><dd class="mono">${mm(lv.rain24)}</dd></div>
        <div><dt>Umidade</dt><dd class="mono">${lv.humidity == null ? "–" : lv.humidity + "%"}</dd></div>
        ${lv.storm != null ? `<div><dt>Tempestade</dt><dd class="mono">${lv.storm}%</dd></div>` : ""}
      </dl>
      ${notes.map((n) => `<p class="callout wx-note">${n}</p>`).join("")}
    </div>`;
  }
  function tempRainChart(fc) {
    const pts = fc.filter((h) => h.temp != null);
    if (pts.length < 2) return "";
    const ts = pts.map((h) => h.temp), lo = Math.floor(Math.min(...ts)) - 1, hi = Math.ceil(Math.max(...ts)) + 1;
    const w = 100 / fc.length, y = (t) => 4 + (1 - (t - lo) / (hi - lo)) * 36;
    const rain = fc.map((h, i) => { const p = h.rainProb || 0; const ht = (p / 100) * 40; return p ? `<rect x="${(i * w).toFixed(2)}" y="${(44 - ht).toFixed(1)}" width="${(w - 0.6).toFixed(2)}" height="${ht.toFixed(1)}" class="fc-rain"><title>${hourLabel(h.time)}: ${p}% de chance de chuva${h.rainMm ? `, ${mm(h.rainMm)}` : ""}</title></rect>` : ""; }).join("");
    const line = fc.map((h, i) => (h.temp == null ? null : `${(i * w + w / 2).toFixed(2)},${y(h.temp).toFixed(1)}`)).filter(Boolean).join(" ");
    const iMax = fc.reduce((b, h, i) => (h.temp != null && h.temp > (fc[b].temp ?? -99) ? i : b), 0);
    const iMin = fc.reduce((b, h, i) => (h.temp != null && h.temp < (fc[b].temp ?? 99) ? i : b), 0);
    const rainTotal = sum(fc, "rainMm"), probMax = fc.reduce((a, h) => Math.max(a, h.rainProb || 0), 0);
    return `<div class="fc-head fc-head-2"><span>Temperatura e chuva</span><span><i class="lg lg-t"></i>°C <i class="lg lg-r"></i>chuva %</span></div>
      <svg viewBox="0 0 100 46" preserveAspectRatio="none" class="fc-bars fc-tr" role="img" aria-label="Temperatura e chance de chuva por hora nas próximas 48 horas">${rain}<polyline points="${line}" class="fc-temp" /></svg>
      <p class="fc-sum mono">Máx ${deg(fc[iMax].temp)} (${hourLabel(fc[iMax].time)}) · Mín ${deg(fc[iMin].temp)} (${hourLabel(fc[iMin].time)}) · Chuva até ${probMax}%${rainTotal >= 0.1 ? `, ${mm(rainTotal)} no total` : ""}</p>`;
  }
  function renderForecast() {
    const box = RV.$("#forecast"), fc = RV.wind.forecast, lv = RV.wind.live;
    RV.$("#wx-live-val").textContent = lv ? `${lv.gust} km/h` : "sem dado";
    if (!fc || !fc.length) { box.innerHTML = `<p class="fine">Previsão de rajadas indisponível agora. Os cenários acima continuam funcionando.</p>`; return; }
    const maxG = Math.max(70, ...fc.map((h) => h.gust));
    const w = 100 / fc.length;
    const bars = fc.map((h, i) => { const ht = Math.max(2, (h.gust / maxG) * 40); const c = h.gust >= 65 ? "var(--r4)" : h.gust >= 35 ? "var(--r2)" : "var(--canopy)"; return `<rect x="${(i * w).toFixed(2)}" y="${(44 - ht).toFixed(1)}" width="${(w - 0.6).toFixed(2)}" height="${ht.toFixed(1)}" fill="${c}" ${fcHour === i ? 'class="on"' : ""}/><rect class="hit" data-h="${i}" x="${(i * w).toFixed(2)}" y="0" width="${w.toFixed(2)}" height="46"><title>${hourLabel(h.time)}: ${h.gust} km/h</title></rect>`; }).join("");
    const y65 = 44 - (65 / maxG) * 40;
    /* as 3 horas mais fortes, separadas por pelo menos 3 h */
    const top = [];
    fc.map((h, i) => ({ h, i })).sort((a, b) => b.h.gust - a.h.gust).forEach((x) => { if (top.length < 3 && top.every((y) => Math.abs(y.i - x.i) >= 3)) top.push(x); });
    const sel = fcHour != null ? fc[fcHour] : null;
    box.innerHTML = `${nowCard(lv, fc)}<div class="fc-head"><span>Rajadas nas próximas 48 h</span><span>toque numa hora</span></div>
      <svg viewBox="0 0 100 46" preserveAspectRatio="none" class="fc-bars" role="img" aria-label="Previsão de rajadas por hora">${bars}<line x1="0" x2="100" y1="${y65.toFixed(1)}" y2="${y65.toFixed(1)}" class="fc-line" /></svg>
      <p class="fc-sub">Horas de vento mais forte</p>
      <div class="fc-peaks">${top.map(({ h, i }) => { const n = RV.wind.countAt(h.gust, 25, RV.wind.soilAt(i)); return `<button class="fc-peak ${fcHour === i ? "on" : ""}" data-h="${i}"><b>${hourLabel(h.time)}</b><span>${h.gust} km/h</span><small>${n ? `${n} em nível alto` : "nenhuma em nível alto"}</small></button>`; }).join("")}</div>
      ${tempRainChart(fc)}
      ${sel ? `<p class="fc-note">Mapa mostrando <b>${hourLabel(sel.time)}</b>, rajada de ${sel.gust} km/h e ${String(RV.wind.soilAt(fcHour)).replace(".", ",")} mm de chuva em 24 h: <b>${RV.wind.countAt(sel.gust)}</b> árvores em nível alto e <b>${RV.wind.countAt(sel.gust, 45)}</b> em muito alto.</p>` : ""}
      <small class="fine">Fonte: ${RV.wind.source}. Índice do modelo de vento do grupo; não é probabilidade de queda.</small>`;
    RV.$$("[data-h]", box).forEach((b) => b.addEventListener("click", () => A.analyzeHour(Number(b.dataset.h))));
  }
  RV.on("wind-data", () => { renderForecast(); if (RV.mapView.ready) RV.mapView.update(); });

  let lastSeverity = null;
  RV.on("stats", (st) => {
    const strip = RV.$("#alert-strip"), w = S.windKmh;
    const sev = w >= 65 ? "severe" : w >= 35 ? "warn" : "calm";
    strip.hidden = sev === "calm";
    strip.classList.toggle("severe", sev === "severe");
    RV.$("#alert-title").textContent = sev === "severe" ? `Temporal com rajadas de ${w} km/h.` : `Chuva forte com rajadas de ${w} km/h.`;
    RV.$("#alert-text").textContent = sev === "severe"
      ? `${st.crit} árvores em risco iminente, ${st.power} junto à rede elétrica. Missões cidadãs suspensas.`
      : `${st.crit} árvores em risco crítico e ${st.power} junto a fios. Evite estacionar sob os raios marcados.`;
    if (lastSeverity && sev !== lastSeverity) strip.setAttribute("aria-live", "polite"); else strip.removeAttribute("aria-live");
    lastSeverity = sev;
    if (S.view === "gestao") RV.gestao.render();
  });

  /* ---------- camadas ---------- */
  A.setMode = (mode) => {
    S.mode = mode;
    RV.$$(".lens").forEach((b) => { const on = b.dataset.mode === mode; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
    RV.mapView.update();
  };
  RV.$$(".lens").forEach((b) => b.addEventListener("click", () => A.setMode(b.dataset.mode)));
  arrowRadios(RV.$(".lenses"), (b) => A.setMode(b.dataset.mode));
  [["#chk-heat", "showHeat"], ["#chk-green", "showGreen"], ["#chk-alerts", "showAlerts"], ["#chk-points", "showPoints"], ["#chk-radius", "showRadius"], ["#chk-high", "onlyHigh"]].forEach(([sel, key]) => {
    RV.$(sel).addEventListener("change", (e) => { S[key] = e.target.checked; if (key === "showAlerts") RV.alerts.redraw(); RV.mapView.update(); });
  });
  let searchT;
  RV.$("#search").addEventListener("input", (e) => { clearTimeout(searchT); searchT = setTimeout(() => { S.search = e.target.value.trim(); RV.mapView.update(); }, 160); });
  RV.$$(".basemaps button").forEach((b) => b.addEventListener("click", () => RV.mapView.setBasemap(b.dataset.bm)));
  RV.$("#btn-fit").addEventListener("click", () => RV.mapView.fit());
  RV.$("#dock-toggle").addEventListener("click", (e) => {
    const d = RV.$("#dock"); const c = d.classList.toggle("collapsed");
    e.currentTarget.setAttribute("aria-expanded", String(!c));
    setTimeout(RV.mapView.invalidate, 220);
  });

  /* ---------- ações compartilhadas ---------- */
  A.schedule = (id) => {
    if (!S.scheduledIds.includes(id)) S.scheduledIds.push(id);
    RV.save();
    const t = RV.getTree(id);
    RV.toast(`Manejo preventivo agendado: ${RV.name(t)} nº ${id.split("-").pop()}.`);
    RV.mapView.update();
    if (S.view === "gestao") RV.gestao.render();
  };
  A.showOnMap = (id) => { A.switchView("map"); setTimeout(() => RV.mapView.select(id, true), 80); };
  A.openCitizenFor = (id) => { A.switchView("cidadao"); RV.cidadao.startCapture(id); };
  A.updateBadges = () => {
    const pend = S.observations.filter((o) => o.status === "pendente").length;
    const c = RV.$("#tab-count"); c.hidden = !pend; c.textContent = pend;
    RV.$("#pts-pill-val").textContent = RV.fmt(RV.wallet().balance);
  };

  /* ---------- acessibilidade ---------- */
  RV.$("#btn-contrast").addEventListener("click", (e) => {
    const on = document.body.classList.toggle("hc");
    e.currentTarget.setAttribute("aria-pressed", String(on));
  });
  function speak() {
    if (!("speechSynthesis" in window)) { RV.toast("Leitura em voz alta indisponível neste navegador."); return; }
    speechSynthesis.cancel();
    const st = RV.mapView.stats, w = S.windKmh;
    const msg = w < 35
      ? `Raiz Viva. Tempo firme, ventos de ${w} quilômetros por hora. Bom momento para fotografar as árvores das missões do seu bairro.`
      : `Alerta Raiz Viva. Previsão de rajadas de ${w} quilômetros por hora. ${st.crit} árvores em risco crítico de queda e ${st.power} junto à rede elétrica no Butantã. Não estacione nem fique sob árvores grandes. Em emergência, ligue 193 ou 199.`;
    const u = new SpeechSynthesisUtterance(msg); u.lang = "pt-BR"; u.rate = 1.02;
    speechSynthesis.speak(u);
  }
  RV.$("#btn-voice").addEventListener("click", speak);
  RV.$("#btn-alert-voice").addEventListener("click", speak);

  RV.$("#btn-reset").addEventListener("click", RV.resetDemo);
  const fr = RV.$("#btn-fraud");
  if (fr) fr.addEventListener("click", () => RV.cidadao.fraudDemo("repeat"));

  /* rodapé do painel */
  const m = RV.DATA.meta;
  RV.$("#dock-foot").innerHTML = `Base: relatório de inspeção do IPT, ${RV.fmt(m.totalRaw)} registros. ${RV.fmt(m.mapped)} com GPS válido no mapa (${m.recoveredCoords} coordenadas corrigidas); ${m.unmapped} sem GPS ficam fora do mapa.`;

  const clock = () => { RV.$("#sb-time").textContent = RV.nowLabel(); };
  clock(); setInterval(clock, 30000);

  /* ---------- boot ---------- */
  RV.wind.build();
  RV.mapView.init();
  RV.mapView.ready = true;
  if (mq.matches) { RV.$("#dock").classList.add("collapsed"); RV.$("#dock-toggle").setAttribute("aria-expanded", "false"); setTimeout(RV.mapView.invalidate, 60); }
  RV.alerts.init();
  renderForecast();
  RV.wind.fetch();
  A.setWind(S.windKmh);
  A.updateBadges();
  RV.cidadao.feedSeed();
  RV.resumeConsensus();
  ["validated", "rejected", "redeemed"].forEach((ev) => RV.on(ev, A.updateBadges));
  window.addEventListener("resize", RV.rafThrottle(() => RV.mapView.invalidate()));
})();
