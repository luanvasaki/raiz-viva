/* Raiz Viva — painel de gestão: indicadores, validação das fotos cidadãs, fila de manejo e gráficos. */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F, S = RV.state;
  const G = (RV.gestao = {});
  const charts = {};
  let vfilter = "pendente", qfilter = "risco";

  G.render = () => {
    renderLead();
    renderValidation();
    renderQueue();
    renderCharts();
  };

  function renderLead() {
    const st = RV.mapView.stats;
    RV.$("#g-lead-label").textContent = `Árvores em risco crítico com vento de ${S.windKmh} km/h`;
    RV.$("#g-crit").textContent = st.crit;
    const people = RV.allTrees().filter((t) => RV.risk(t) >= 75 && RV.hasFlag(t, F.ALVO_PESSOAS)).length;
    RV.$("#g-lead-text").textContent = `${people} delas têm pessoas como alvo em caso de queda. Agendar o manejo reduz o risco no mapa na hora.`;
    RV.$("#g-power").textContent = st.power;
    RV.$("#g-traffic").textContent = st.traffic;
    const pend = S.observations.filter((o) => o.status === "pendente").length;
    const val = S.observations.filter((o) => o.status === "validada").length;
    RV.$("#g-citizen").textContent = S.observations.length;
    RV.$("#g-citizen-text").textContent = S.observations.length ? `${pend} aguardando validação, ${val} validadas` : "nenhuma foto recebida ainda; use a aba App do cidadão";
  }

  function thumbFor(o) {
    if (RV.photos.has(o.id)) return RV.photos.get(o.id);
    const t = RV.getTree(o.treeId);
    return t ? RV.treeIllustration(t, 224, 168) : "";
  }

  function renderValidation() {
    const list = S.observations.filter((o) => o.status === vfilter).sort((a, b) => b.at - a.at);
    const el = RV.$("#valid-list");
    if (!list.length) {
      el.innerHTML = `<p class="empty">${vfilter === "pendente" ? "Nenhuma foto aguardando validação. Envie uma pela aba App do cidadão para ver o fluxo." : "Nada por aqui ainda."}</p>`;
      return;
    }
    el.innerHTML = list.map((o) => {
      const t = RV.getTree(o.treeId);
      const name = t ? RV.name(t) : RV.cap(o.ai.species.pop);
      const matchTxt = o.isNew ? "Árvore nova (provisória)" : o.match && o.match.decision === "auto" ? `Mesma árvore, score ${o.match.score.toFixed(2).replace(".", ",")}` : o.match ? "Escolhida pelo cidadão entre candidatas" : "Missão";
      const sig = o.signals.length ? o.signals.map((s) => RV.SIGNALS[s].short).join(", ") : "nenhum sinal novo";
      const dots = Array.from({ length: o.needed }, (_, i) => `<i class="${i < o.confirmations ? "on" : ""}"></i>`).join("");
      return `<article class="vcard">
        <img class="vthumb" src="${thumbFor(o)}" alt="Foto enviada" />
        <div class="vcol">
          <h3>Árvore</h3>
          <p class="big">${RV.esc(name)}</p>
          <p class="mono muted" style="font-size:12px">${RV.esc(o.isNew ? o.treeId : "nº " + o.treeId)}</p>
          <p style="margin-top:6px">${RV.esc(matchTxt)}</p>
        </div>
        <div class="vcol">
          <h3>Triagem da IA</h3>
          <p>${RV.esc(RV.cap(o.ai.species.pop))} <span class="conf">${Math.round(o.ai.species.conf * 100)}%</span>, saúde visível ${o.ai.health.value}/100</p>
          <p>Sinais: ${RV.esc(sig)}</p>
          ${o.ai.hiddenRiskHint ? `<p class="muted" style="font-size:12px;margin-top:4px">${RV.esc(o.ai.hiddenRiskHint)}</p>` : ""}
        </div>
        <div class="vcol">
          <h3>Confiança</h3>
          <p><span class="dots">${dots}</span>${o.confirmations}/${o.needed} confirmações</p>
          <p>Usuário: confiança ${String(S.user.trust.toFixed(2)).replace(".", ",")}</p>
          <p>${o.pts} pts ${o.status === "pendente" ? "retidos" : o.status === "validada" ? "creditados" : "estornados"}</p>
          ${o.status !== "pendente" ? `<p class="status ${o.status}">${o.status === "validada" ? "Validada por " + RV.esc(o.validatedBy || "gestor") : "Rejeitada: " + RV.esc(o.reason || "")}</p>` : ""}
        </div>
        <div class="vacts">${o.status === "pendente" ? `
          <button class="btn sm" data-act="ok" data-id="${o.id}">Validar</button>
          <button class="btn sm ghost" data-act="tech" data-id="${o.id}">Validar e agendar vistoria</button>
          <button class="btn sm danger" data-act="no" data-id="${o.id}">Rejeitar</button>` : `<button class="btn sm ghost" data-act="map" data-id="${o.id}">Ver no mapa</button>`}
        </div>
      </article>`;
    }).join("");
  }
  RV.$("#valid-list").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const o = S.observations.find((x) => x.id === b.dataset.id);
    if (!o) return;
    if (b.dataset.act === "ok") { RV.validateObservation(o.id, "gestor"); RV.toast("Foto validada. Pontos creditados ao cidadão."); }
    if (b.dataset.act === "tech") { RV.sendToTechnician(o.id); RV.toast("Validada. Vistoria técnica agendada para esta árvore."); }
    if (b.dataset.act === "no") { RV.rejectObservation(o.id); RV.toast("Foto rejeitada. Pontos estornados e confiança do usuário reduzida."); }
    if (b.dataset.act === "map") RV.app.showOnMap(o.treeId);
  });
  RV.$("#vfilter").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-f]"); if (!b) return;
    vfilter = b.dataset.f;
    RV.$$("#vfilter button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    renderValidation();
  });

  function renderQueue() {
    let list = RV.allTrees().map((t) => ({ t, r: RV.risk(t), hl: RV.health(t), cit: RV.state.observations.some((o) => o.treeId === t.id && o.status === "validada"), sch: RV.isScheduled(t.id) }));
    if (qfilter === "fios") list = list.filter((x) => RV.power(x.t));
    if (qfilter === "cidada") list = list.filter((x) => RV.overlay.has(x.t.id));
    if (qfilter === "agendada") list = list.filter((x) => x.sch);
    list.sort((a, b) => (qfilter === "risco" && a.cit !== b.cit ? (a.cit ? -1 : 1) : b.r - a.r || a.hl - b.hl));
    const rows = list.slice(0, 12);
    RV.$("#queue").innerHTML = rows.length ? rows.map(({ t, r, hl, cit, sch }) => {
      const sig = [];
      if (RV.hasFlag(t, F.TRAFO)) sig.push("transformador"); else if (RV.hasFlag(t, F.REDE)) sig.push("rede primária");
      if (t.det >= 20) sig.push(`oco ${String(t.det).replace(".", ",")}%`);
      if (t.h >= 20) sig.push(`${String(t.h).replace(".", ",")} m`);
      if (RV.hasFlag(t, F.CUPIM)) sig.push("cupim");
      if (RV.hasFlag(t, F.FUNGO)) sig.push("fungo");
      if (RV.hasFlag(t, F.RACHADURA)) sig.push("rachadura");
      const ov = RV.overlay.get(t.id);
      if (ov) ov.signals.forEach((s) => sig.push(RV.SIGNALS[s].short.toLowerCase() + " (foto)"));
      const origin = sch ? `<span class="origin sch">Manejo agendado</span>` : cit ? `<span class="origin cit">Foto cidadã validada</span>` : t.citizen ? `<span class="origin cit">Cadastro cidadão</span>` : `<span class="origin">Inventário ${t.yr || ""}</span>`;
      return `<tr>
        <td><b>${RV.esc(RV.name(t))}</b><br /><small>nº ${RV.esc(t.id)}</small></td>
        <td><span class="score ${RV.riskLevel(r)}">${r}</span></td>
        <td class="mono">${hl}</td>
        <td>${RV.esc(Array.from(new Set(sig)).join(", ") || t.concl)}</td>
        <td>${origin}</td>
        <td><div class="acts"><button class="btn sm ghost" data-map="${RV.esc(t.id)}">Mapa</button><button class="btn sm" data-sch="${RV.esc(t.id)}" ${sch ? "disabled" : ""}>${sch ? "Agendado" : "Agendar"}</button></div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="6" class="empty">Nenhuma árvore neste filtro.</td></tr>`;
  }
  RV.$("#queue").addEventListener("click", (e) => {
    const m = e.target.closest("[data-map]"), s = e.target.closest("[data-sch]");
    if (m) RV.app.showOnMap(m.dataset.map);
    if (s) RV.app.schedule(s.dataset.sch);
  });
  RV.$("#qfilter").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-q]"); if (!b) return;
    qfilter = b.dataset.q;
    RV.$$("#qfilter button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    renderQueue();
  });

  /* ---------- gráficos: criados uma vez, depois só update('none') ---------- */
  function renderCharts() {
    if (typeof Chart === "undefined") return;
    const a = RV.DATA.analytics;
    const css = getComputedStyle(document.body);
    const ink2 = css.getPropertyValue("--ink-2").trim() || "#5A665F";
    const rule = css.getPropertyValue("--rule").trim() || "#DAD5C8";
    Chart.defaults.font.family = "'Archivo', sans-serif";
    Chart.defaults.font.size = 13.5;
    Chart.defaults.color = ink2;
    Chart.defaults.animation = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 300 };
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

    if (!charts.species) {
      const sp = a.topSpecies.slice().sort((x, y) => (y.hollow + y.removal + y.emergency) - (x.hollow + x.removal + x.emergency));
      charts.species = new Chart(RV.$("#c-species"), {
        type: "bar",
        data: {
          labels: sp.map((s) => cap(s.name)),
          datasets: [
            { label: "Poda emergencial", data: sp.map((s) => s.emergency), backgroundColor: "#4A0D24" },
            { label: "Remoção", data: sp.map((s) => s.removal), backgroundColor: "#9E1F2C" },
            { label: "Tronco oco", data: sp.map((s) => s.hollow), backgroundColor: "#F0A33A" }
          ]
        },
        options: {
          indexAxis: "y", responsive: true, maintainAspectRatio: false, barThickness: 16,
          plugins: { legend: { position: "bottom", align: "start", labels: { boxWidth: 10, boxHeight: 10 } } },
          scales: { x: { stacked: true, grid: { color: rule }, border: { display: false } }, y: { stacked: true, grid: { display: false }, border: { display: false } } }
        }
      });
    }
    const today = S.observations.filter((o) => o.status !== "rejeitada").length;
    const recsData = [a.recs.limpeza, a.recs.adequacao, a.recs.remocao, a.recs.monitoramento, a.recs.emergencial];
    if (!charts.recs) {
      charts.recs = new Chart(RV.$("#c-recs"), {
        type: "bar",
        data: { labels: ["Poda de limpeza", "Poda de adequação", "Remoção", "Monitoramento", "Poda emergencial"], datasets: [{ data: recsData, backgroundColor: ["#B9B3A5", "#B9B3A5", "#9E1F2C", "#F0A33A", "#4A0D24"], barThickness: 28 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { grid: { color: rule }, border: { display: false } }, x: { grid: { display: false }, border: { display: false } } } }
      });
    }
    const yr = a.yearCounts.slice();
    yr[yr.length - 1] += today;
    if (!charts.years) {
      charts.years = new Chart(RV.$("#c-years"), {
        type: "line",
        data: { labels: a.years.map(String), datasets: [{ data: yr, borderColor: "#0E5E4E", backgroundColor: "rgba(14,94,78,.08)", fill: true, tension: 0, pointRadius: 3, pointBackgroundColor: "#0E5E4E", borderWidth: 2 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { grid: { color: rule }, border: { display: false } }, x: { grid: { display: false }, border: { display: false } } } }
      });
    } else {
      charts.years.data.datasets[0].data = yr;
      charts.years.update("none");
    }
  }

  ["observation", "consensus", "validated", "rejected"].forEach((ev) => RV.on(ev, () => { if (S.view === "gestao") G.render(); RV.app.updateBadges(); }));
})();
