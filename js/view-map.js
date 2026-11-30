/* Raiz Viva — mapa de risco.
   Os 1.624 marcadores são criados UMA vez; mudar o vento só troca estilo (setStyle)
   e os pontos da mancha de calor (setLatLngs), com no máximo uma atualização por quadro. */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F, S = RV.state;
  const M = (RV.mapView = {});
  /* baixo risco em verde-folha discreto: o vermelho fica reservado para o que é realmente grave */
  const RISK_COLORS = { low: "#5E9470", mid: "#E0A13A", high: "#D2572A", crit: "#9E1F2C" };
  const FRESH_COLORS = { recente: "#CFE0E8", media: "#8DB4C7", antiga: "#4F86A3", velha: "#173F52" };
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  let map, heat, green, canvas, tiles = {}, activeTiles;
  const markers = new Map();
  const radiusLayer = L.layerGroup(), boltLayer = L.layerGroup(), zoneLayer = L.layerGroup(), selLayer = L.layerGroup(), newLayer = L.layerGroup();

  const MODES = {
    rain:    { title: "Risco de queda neste clima", scale: ["#F3E3A0", "#F0A33A", "#D2572A", "#9E1F2C", "#4A0D24"], ends: ["baixo", "crítico"] },
    wind:    { title: "Vento × saúde (modelo do grupo)", scale: ["#F3E3A0", "#F0A33A", "#D2572A", "#9E1F2C"], ends: ["baixo", "muito alto"] },
    health:  { title: "Saúde ruim (cadastro + fotos)", scale: ["#F3E3A0", "#F0A33A", "#D2572A", "#9E1F2C", "#4A0D24"], ends: ["regular", "muito ruim"] },
    power:   { title: "Risco junto à rede elétrica", scale: ["#F3E3A0", "#F0A33A", "#D2572A", "#9E1F2C", "#4A0D24"], ends: ["poste", "transformador"] },
    citizen: { title: "Data do último registro", scale: ["#CFE0E8", "#8DB4C7", "#4F86A3", "#173F52"], ends: ["até 6 meses", "mais de 2 anos"] }
  };
  /* mancha de risco: começa já em laranja e só fica vermelha onde há concentração de árvores graves */
  const RISK_GRADIENT = { 0.30: "#F0A33A", 0.55: "#D2572A", 0.80: "#A8283A", 1.0: "#6B1027" };
  const GREEN_GRADIENT = { 0.20: "#E3EFD6", 0.45: "#B5D59C", 0.70: "#7DB46E", 1.0: "#3F8A52" };
  const gradientOf = (mode) => mode === "citizen" ? { 0.3: "#CFE0E8", 0.65: "#8DB4C7", 1.0: "#4F86A3" } : RISK_GRADIENT;

  /* CARTO exige "referer": aberto direto do disco (file://) usamos o mapa de ruas da Esri */
  /* Fundo "Mapa": ruas do OpenStreetMap em tom neutro (filtro CSS), para os dados ganharem destaque.
     Aberto direto do disco (file://) usamos as ruas da Esri, que não exigem "referer". */
  RV.lightTiles = (opts = {}) => location.protocol === "file:"
    ? L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", Object.assign({ maxZoom: 19, className: "tiles-muted", attribution: "Tiles &copy; Esri" }, opts))
    : L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", Object.assign({ maxZoom: 19, className: "tiles-muted", attribution: "&copy; OpenStreetMap" }, opts));

  M.init = () => {
    map = L.map("map", { zoomControl: false, preferCanvas: true, minZoom: 12, maxZoom: 19 });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    tiles.light = RV.lightTiles();
    tiles.osm = location.protocol === "file:"
      ? L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Tiles &copy; Esri" })
      : L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" });
    tiles.sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Imagens &copy; Esri" });
    M.setBasemap(S.basemap || "light", true);

    canvas = L.canvas({ padding: 0.4 });
    [zoneLayer, radiusLayer, newLayer, boltLayer, selLayer].forEach((l) => l.addTo(map));
    RV.trees.forEach(addMarker);
    S.newTrees.forEach(addNewTreeMarker);

    /* duas manchas: verde = onde há mais copa saudável (fica por baixo); vermelha = concentração de risco */
    if (typeof L.heatLayer === "function") {
      green = L.heatLayer([], { radius: 34, blur: 30, maxZoom: 18, minOpacity: 0, max: 2.2, gradient: GREEN_GRADIENT }).addTo(map);
      heat = L.heatLayer([], { radius: 22, blur: 20, maxZoom: 18, minOpacity: 0, max: 1.8, gradient: RISK_GRADIENT }).addTo(map);
      if (green._canvas) green._canvas.classList.add("heat-green");
    }

    M.useGoogleTiles();
    fit();
    renderZones();
    M.update();
    map.on("zoomend", () => M.update());
    map.on("zoomend", () => zoneLayer.eachLayer((l) => l.getElement && l.getElement() && (l.getElement().style.display = map.getZoom() < 15 ? "none" : "")));
  };

  function fit() {
    const wide = window.innerWidth > 760;
    map.fitBounds([[-23.5594, -46.7432], [-23.5535, -46.7327]], { paddingTopLeft: [wide ? 30 : 10, 10], paddingBottomRight: [30, wide ? 70 : 220], maxZoom: 17 });
  }
  M.fit = fit;
  M.leaflet = () => map;
  M.invalidate = () => map && map.invalidateSize();

  /* Fundo do mapa do Google (Map Tiles API): cria uma sessão por tipo de mapa e troca as camadas */
  M.useGoogleTiles = async () => {
    if (!RV.google()) return false;
    const key = encodeURIComponent(RV.CONFIG.googleMapsKey);
    const muted = [{ featureType: "poi", stylers: [{ visibility: "off" }] }, { featureType: "transit", stylers: [{ visibility: "off" }] }, { featureType: "all", elementType: "geometry", stylers: [{ saturation: -60 }] }];
    const session = async (body) => {
      const r = await fetch(`https://tile.googleapis.com/v1/createSession?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ language: RV.CONFIG.language, region: RV.CONFIG.region }, body)) });
      if (!r.ok) throw new Error("Map Tiles API " + r.status);
      return (await r.json()).session;
    };
    try {
      const [light, road, sat] = await Promise.all([
        session({ mapType: "roadmap", styles: muted }), session({ mapType: "roadmap" }), session({ mapType: "satellite" })
      ]);
      const layer = (sess) => L.tileLayer(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${sess}&key=${key}`, { maxZoom: 21, maxNativeZoom: 20, attribution: "Dados do mapa &copy; Google" });
      tiles.light = layer(light); tiles.osm = layer(road); tiles.sat = layer(sat);
      M.setBasemap(S.basemap || "light", true);
      M.tileSource = "Google Map Tiles API";
      return true;
    } catch (e) {
      console.warn("Map Tiles API indisponível, mantendo OpenStreetMap:", e.message);
      return false;
    }
  };

  M.setBasemap = (key, silent) => {
    S.basemap = key;
    if (activeTiles) map.removeLayer(activeTiles);
    activeTiles = tiles[key].addTo(map);
    activeTiles.bringToBack();
    RV.$$(".basemaps button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.bm === key)));
    if (!silent) RV.save();
  };

  /* ---------- cartão ao passar o mouse: história da árvore ---------- */
  RV.treeHistory = (t) => {
    const items = [];
    RV.state.observations.filter((o) => o.treeId === t.id).sort((a, b) => b.at - a.at).forEach((o) => {
      const sig = o.signals.length ? o.signals.map((s) => RV.SIGNALS[s].short.toLowerCase()).join(", ") : "nenhum sinal visível novo";
      const st = o.status === "validada" ? "validada" : o.status === "rejeitada" ? "rejeitada" : `aguardando validação (${o.confirmations}/${o.needed})`;
      items.push({ cit: true, date: new Date(o.at).toLocaleDateString("pt-BR"), text: `${o.isNew ? "Cadastrada" : "Foto"} por cidadão, ${st}. IA: ${o.ai.species.pop}, saúde visível ${o.ai.health.value}/100; ${sig}.` });
    });
    if (!t.citizen) {
      const det = t.det > 0 ? `, ${String(t.det).replace(".", ",")}% de deterioração interna` : "";
      const concl = t.concl === "não avaliada" ? "sem análise interna" : t.concl.toLowerCase();
      items.push({ cit: false, date: t.dt || "sem data", text: `Inspeção técnica do IPT: ${t.st.toLowerCase()}, ${concl}${det}.` });
      const recs = RV.recs(t).map((r) => r.label.toLowerCase());
      if (recs.length) items.push({ cit: false, date: t.dt || "", text: `Recomendação: ${recs.join(", ")}.`, rec: true });
    }
    return items;
  };

  RV.treePhoto = (t) => {
    const last = RV.state.observations.filter((o) => o.treeId === t.id && RV.photos.has(o.id)).sort((a, b) => b.at - a.at)[0];
    return last ? { src: RV.photos.get(last.id), real: true } : { src: RV.treeIllustration(t), real: false };
  };

  /* carimbo de data sobre a foto (ou aviso de que ainda não há foto) */
  RV.photoStamp = (t, ph) => {
    const f = RV.freshness(t);
    return ph.real
      ? `<span class="ph-stamp">Foto cidadã · ${RV.esc(f.dateLabel)} · ${RV.esc(f.ago)}</span>`
      : `<span class="ph-stamp muted-stamp">Ilustração · sem foto cidadã ainda</span>`;
  };
  function freshLine(t) {
    const f = RV.freshness(t), pts = RV.pointsFor({ treeId: t.id, isNew: false, signals: [] }).total;
    return `<p class="fresh fresh-${f.tier.key}"><span><b>${f.tier.label}</b> · último registro ${RV.esc(f.ago)}<br><small>${RV.esc(f.src)}, ${RV.esc(f.dateLabel)}</small></span><span class="fresh-pts">+${pts} pts<small>por foto nova</small></span></p>`;
  }
  function windLine(t) {
    const w = RV.wind.of(t); if (!w) return "";
    const g = RV.wind.threshold(t), lv = RV.wind.level(RV.wind.index(t));
    return `<p class="windline"><span class="wl-dot" style="background:${lv.color}"></span><span>${g ? `Fica <b>alto</b> com rajadas a partir de <b class="mono">${g} km/h</b>` : "Não chega ao nível alto nem com 90 km/h"}<br><small>Modelo do grupo: índice ${RV.wind.index(t).toFixed(0)} (${lv.label.toLowerCase()}) a ${S.windKmh} km/h</small></span></p>`;
  }
  RV.freshLine = freshLine; RV.windLine = windLine;

  function hoverCard(t) {
    const r = RV.risk(t), hl = RV.health(t), age = RV.estimateAge(t);
    const ph = RV.treePhoto(t);
    const hist = RV.treeHistory(t).slice(0, 4);
    const name = RV.name(t);
    return `<div class="hc">
      <div class="ph-wrap"><img src="${ph.src}" alt="" width="300" height="160" />${RV.photoStamp(t, ph)}</div>
      <div class="hc-body">
        <div class="hc-top"><span class="mono hc-no">nº ${RV.esc(t.id.split("-").pop())}</span>${ph.real ? '<span class="hc-tag">foto cidadã</span>' : ""}${t.provisional ? '<span class="hc-tag">provisória</span>' : ""}</div>
        <b class="hc-name">${RV.esc(name)}</b>
        ${t.sp && t.pop !== "Não identificada" ? `<i class="hc-sci">${RV.esc(t.sp)}</i>` : ""}
        <p class="hc-loc">${RV.geo.cached(t) ? `${RV.esc(RV.geo.cached(t).text)}<br>` : ""}<span class="mono">${RV.geo.coords(t)}</span></p>
        <dl class="hc-kv">
          <div><dt>Idade est.</dt><dd>${age ? `${age.min}–${age.max} anos` : "sem DAP"}</dd></div>
          <div><dt>Saúde</dt><dd>${hl}/100</dd></div>
          <div><dt>Altura</dt><dd>${t.h ? String(t.h).replace(".", ",") + " m" : "n/d"}</dd></div>
          <div><dt>Risco agora</dt><dd><span class="score ${RV.riskLevel(r)}">${r}</span></dd></div>
        </dl>
        ${windLine(t)}
        ${freshLine(t)}
        <ol class="hc-hist">${hist.map((h) => `<li class="${h.cit ? "cit" : ""}"><time>${RV.esc(h.date)}</time>${RV.esc(h.text)}</li>`).join("")}</ol>
        <small class="hc-foot">Clique para abrir a ficha completa</small>
      </div></div>`;
  }

  function bindCommon(m, t) {
    m.bindTooltip(() => hoverCard(t), { direction: "auto", className: "tree-tip", opacity: 1, offset: [12, 0] });
    m.on("click", () => { m.closeTooltip(); M.select(t.id, false); });
  }

  function addMarker(t) {
    const m = L.circleMarker([t.lat, t.lon], { renderer: canvas, radius: 4, weight: 0.8, color: "#FFFFFF", fillOpacity: 0.92 });
    bindCommon(m, t);
    m.addTo(map);
    markers.set(t.id, m);
  }
  function addNewTreeMarker(t) {
    const m = L.marker([t.lat, t.lon], { icon: L.divIcon({ className: "", html: `<div class="new-pin ${t.provisional ? "" : "ok"}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }) });
    bindCommon(m, t);
    m.addTo(newLayer);
    markers.set(t.id, m);
  }
  RV.on("observation", (o) => { const t = RV.getTree(o.treeId); if (o.isNew && t && !markers.has(t.id)) addNewTreeMarker(t); M.update(); });
  RV.on("validated", (o) => {
    const t = RV.getTree(o.treeId);
    if (t && t.citizen && markers.has(t.id)) { newLayer.removeLayer(markers.get(t.id)); markers.delete(t.id); addNewTreeMarker(t); }
    M.update();
  });
  RV.on("rejected", (o) => { if (o.isNew && markers.has(o.treeId)) { newLayer.removeLayer(markers.get(o.treeId)); markers.delete(o.treeId); } M.update(); });

  /* ---------- estilo por modo ---------- */
  function styleFor(t, r, hl, power) {
    const mode = S.mode;
    let fill = RISK_COLORS.low, radius = 3.6, op = 0.9, show = true;
    const lvl = RV.riskLevel(r);
    if (RV.isScheduled(t.id)) { fill = "#0E5E4E"; radius = 5.5; }
    else if (mode === "rain") { fill = RISK_COLORS[lvl]; radius = lvl === "crit" ? 6.2 : lvl === "high" ? 5 : lvl === "mid" ? 4 : 3.2; op = lvl === "low" ? 0.7 : 0.92; }
    else if (mode === "wind") { const v = RV.wind.index(t), lv = RV.wind.level(v); fill = lv.key === "baixo" ? RISK_COLORS.low : lv.color; radius = lv.key === "muito" ? 6.4 : lv.key === "alto" ? 5.2 : lv.key === "moderado" ? 4.2 : 3.4; op = lv.key === "baixo" ? 0.7 : 0.95; }
    else if (mode === "health") { const hlv = RV.healthLevel(hl); fill = RISK_COLORS[hlv]; radius = hlv === "crit" ? 6 : hlv === "high" ? 4.8 : 3.4; }
    else if (mode === "power") { fill = power ? (RV.hasFlag(t, F.TRAFO) || r >= 70 ? RISK_COLORS.crit : RISK_COLORS.high) : "#B9B3A5"; radius = power ? 6.4 : 3; op = power ? 0.95 : 0.45; }
    else if (mode === "citizen") { const f = RV.freshness(t); fill = FRESH_COLORS[f.tier.key]; radius = { recente: 3.2, media: 3.6, antiga: 4.2, velha: 4.8 }[f.tier.key]; op = f.tier.key === "recente" ? 0.75 : 0.9; }
    if (S.onlyHigh) {
      if (mode === "rain" && r < 55) show = false;
      if (mode === "health" && hl > 60) show = false;
      if (mode === "power" && !power) show = false;
      if (mode === "citizen" && RV.freshness(t).days <= 365) show = false;
      if (mode === "wind" && RV.wind.index(t) < 25) show = false;
    }
    if (S.search && !matches(t)) show = false;
    const cit = RV.overlay.has(t.id);
    return { show, style: { radius, fillColor: fill, fillOpacity: show ? op : 0, opacity: show ? 1 : 0, color: cit ? "#2D6E8E" : "#FFFFFF", weight: cit ? 2.4 : radius >= 5 ? 1.2 : 0.7 } };
  }
  const matches = (t) => { const q = S.search.toLowerCase(); return t.id.toLowerCase().includes(q) || t.pop.toLowerCase().includes(q) || (t.sp || "").toLowerCase().includes(q); };

  /* mancha vermelha só para o que é grave: uma árvore isolada fica fraca, um grupo de graves fica vermelho */
  function heatWeight(t, r, hl, power) {
    switch (S.mode) {
      case "rain": return r >= 70 ? 0.35 + 0.65 * (r - 70) / 30 : 0;
      case "wind": { const v = RV.wind.index(t); return v >= 25 ? Math.min(1, 0.35 + (v - 25) / 40) : 0; }
      case "health": return hl <= 40 ? 0.35 + 0.65 * (40 - hl) / 40 : 0;
      case "power": return power && r >= 55 ? (RV.hasFlag(t, F.TRAFO) ? 1 : 0.4 + (r / 100) * 0.5) : 0;
      case "citizen": { const f = RV.freshness(t); return { recente: 0, media: 0, antiga: 0.25, velha: 0.5 }[f.tier.key]; }
    }
    return 0;
  }
  /* verde: copa saudável e de baixo risco (porte pesa: árvore grande e sã = mais sombra) */
  function greenWeight(t, r, hl) {
    if (r >= 55 || hl < 50) return 0;
    const size = Math.min(1, ((t.copa || 20) / 60 + (t.h || 8) / 18) / 2);
    return (hl / 100) * (0.45 + 0.55 * size);
  }

  M.stats = { crit: 0, power: 0, lowHealth: 0, traffic: 0 };
  function doUpdate() {
    if (!map) return;
    const pts = [], gpts = [], critList = [];
    let crit = 0, pw = 0, low = 0, traffic = 0;
    radiusLayer.clearLayers(); boltLayer.clearLayers();
    RV.allTrees().forEach((t) => {
      const r = RV.risk(t), hl = RV.health(t), power = RV.power(t);
      if (r >= 75) crit++;
      if (power && r >= 55) pw++;
      if (hl <= 35) low++;
      if (r >= 55 && (t.h || 0) >= 15) traffic++;
      const m = markers.get(t.id);
      const { show, style } = styleFor(t, r, hl, power);
      if (m && m.setStyle) m.setStyle(style);
      if (!show) return;
      if (S.showGreen && S.mode !== "power" && S.mode !== "citizen") { const g = greenWeight(t, r, hl); if (g > 0) gpts.push([t.lat, t.lon, g]); }
      if (S.showHeat) { const w = heatWeight(t, r, hl, power); if (w > 0) pts.push([t.lat, t.lon, Math.min(1, w)]); }
      if (S.showRadius && map.getZoom() >= 17 && (r >= 75 || (S.mode === "power" && power && r >= 55))) {
        L.circle([t.lat, t.lon], { radius: t.h || 10, color: power ? "#10231B" : "#9E1F2C", weight: 1, dashArray: "4 4", fill: false, interactive: false, renderer: canvas }).addTo(radiusLayer);
      }
      if (power && (S.mode === "power" || r >= 70 || RV.hasFlag(t, F.TRAFO))) {
        L.marker([t.lat, t.lon], { icon: L.divIcon({ className: "", html: `<div class="bolt-pin ${r >= 75 || RV.hasFlag(t, F.TRAFO) ? "crit" : ""}">${RV.icon("zap", 12)}</div>`, iconSize: [20, 20], iconAnchor: [10, 10] }) })
          .on("click", () => M.select(t.id, false)).bindTooltip(() => hoverCard(t), { direction: "auto", className: "tree-tip", opacity: 1, offset: [12, 0] }).addTo(boltLayer);
      }
      const inList = S.mode === "rain" ? r >= 68 : S.mode === "wind" ? RV.wind.index(t) >= 25 : S.mode === "health" ? hl <= 45 : S.mode === "power" ? power : RV.freshness(t).days > 730;
      if (inList) critList.push({ t, r, hl });
    });
    if (!S.showPoints) markers.forEach((m) => m.setStyle && m.setStyle({ opacity: 0, fillOpacity: 0 }));
    if (heat) {
      heat.setOptions({ gradient: gradientOf(S.mode), radius: S.mode === "power" ? 26 : 22 });
      heat.setLatLngs(S.showHeat ? pts : []);
      green.setLatLngs(gpts);
    }
    M.stats = { crit, power: pw, lowHealth: low, traffic };
    RV.$("#k-crit").textContent = crit;
    RV.$("#k-power").textContent = pw;
    RV.$("#k-health").textContent = low;
    renderLegend();
    renderCritList(critList);
    renderZoneMetrics();
    if (S.selectedId) renderSheet(RV.getTree(S.selectedId));
    RV.emit("stats", M.stats);
  }
  M.update = RV.rafThrottle(doUpdate);

  function renderLegend() {
    const md = MODES[S.mode];
    RV.$("#legend-title").textContent = md.title;
    RV.$("#legend-scale").innerHTML = md.scale.map((c) => `<span style="background:${c}"></span>`).join("");
    RV.$("#legend-ends").innerHTML = `<span>${md.ends[0]}</span><span>${md.ends[1]}</span>`;
    RV.$("#legend-green").hidden = !S.showGreen || S.mode === "power" || S.mode === "citizen";
  }

  function renderCritList(list) {
    if (S.mode === "wind") list.forEach((x) => (x.r = Math.round(RV.wind.index(x.t))));
    list.sort((a, b) => (S.mode === "health" ? a.hl - b.hl : b.r - a.r));
    const top = list.slice(0, 8);
    RV.$("#crit-count").textContent = list.length ? `${list.length} no total` : "";
    RV.$("#crit-list").innerHTML = top.length ? top.map(({ t, r, hl }) => `
      <li><button data-id="${RV.esc(t.id)}">
        <span><b>${RV.esc(RV.name(t))} <span class="mono muted" style="font-weight:400">nº ${RV.esc(t.id.split("-").pop())}</span></b>
        <small>Saúde ${hl} · ${t.h ? String(t.h).replace(".", ",") + " m" : "altura n/d"}${t.det > 0 ? ` · oco ${String(t.det).replace(".", ",")}%` : ""}${RV.power(t) ? " · rede elétrica" : ""}</small></span>
        <span class="score ${RV.riskLevel(r)}">${r}</span>
      </button></li>`).join("") : `<li class="muted" style="padding:6px 0">Nenhuma árvore neste filtro.</li>`;
  }
  RV.$("#crit-list").addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b) M.select(b.dataset.id, true); });

  /* ---------- zonas emblemáticas: pinos numerados (sem rótulos sobrepostos) ---------- */
  let activeZone = null;
  function renderZones() {
    zoneLayer.clearLayers();
    RV.DATA.hotspots.forEach((z, i) => {
      if (activeZone === z.id) L.circle([z.lat, z.lon], { radius: z.radius, color: "#10231B", weight: 1.2, dashArray: "3 5", fill: false, interactive: false, renderer: canvas }).addTo(zoneLayer);
      L.marker([z.lat, z.lon], { icon: L.divIcon({ className: "", html: `<div class="zone-pin ${activeZone === z.id ? "on" : ""}">${i + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }), keyboard: false })
        .bindTooltip(RV.esc(z.name), { direction: "top", offset: [0, -12] })
        .on("click", () => focusZone(z)).addTo(zoneLayer);
    });
  }
  function zoneCount(z) {
    return RV.nearby(z.lat, z.lon, z.radius).filter(({ tree }) => RV.risk(tree) >= 75).length;
  }
  function renderZoneMetrics() {
    RV.$("#zones").innerHTML = RV.DATA.hotspots.map((z, i) => {
      const n = zoneCount(z);
      return `<li><button data-z="${RV.esc(z.id)}" aria-current="${activeZone === z.id}">
        <span class="zn">${i + 1}</span>
        <span class="zt"><b>${RV.esc(z.name.replace(/\s*\(.*\)$/, ""))}</b><small>${RV.esc(z.tag)}</small></span>
        <span class="zm">${n} crít.</span></button></li>`;
    }).join("");
  }
  RV.$("#zones").addEventListener("click", (e) => { const b = e.target.closest("button[data-z]"); if (b) focusZone(RV.DATA.hotspots.find((z) => z.id === b.dataset.z)); });
  function focusZone(z) {
    activeZone = z.id;
    if (reduceMotion) map.setView([z.lat, z.lon], z.zoom); else map.flyTo([z.lat, z.lon], z.zoom, { duration: 0.8 });
    const modeMap = { power: "power", health: "health" };
    RV.app.setMode(modeMap[z.focusMode] || "rain");
    renderZones(); renderZoneMetrics();
    RV.toast(z.summary.length > 150 ? z.summary.slice(0, 148) + "…" : z.summary);
  }

  /* ---------- ficha completa ---------- */
  M.select = (id, fly) => {
    const t = RV.getTree(id);
    if (!t) return;
    S.selectedId = id;
    map.eachLayer((l) => l.closeTooltip && l.closeTooltip());
    if (fly) { if (reduceMotion) map.setView([t.lat, t.lon], 18); else map.flyTo([t.lat, t.lon], 18, { duration: 0.7 }); }
    RV.$("#sheet").hidden = false;
    renderSheet(t);
  };
  M.close = () => { S.selectedId = null; selLayer.clearLayers(); RV.$("#sheet").hidden = true; };

  function windBlock(t) {
    const w = RV.wind.of(t); if (!w) return "";
    const g = RV.wind.threshold(t), g45 = RV.wind.threshold(t, 45), lv = RV.wind.level(RV.wind.index(t));
    const fc = RV.wind.forecast, peak = fc && fc.length ? fc.reduce((a, h) => (h.gust > a.gust ? h : a)) : null;
    const hit = peak && g && peak.gust >= g;
    return `<section class="wblock">
      <h3 class="sub-h">Quando o vento ameaça esta árvore</h3>
      <dl class="wb-kv">
        <div><dt>Nível alto a partir de</dt><dd class="mono">${g ? g + " km/h" : "acima de 90 km/h"}</dd></div>
        <div><dt>Muito alto a partir de</dt><dd class="mono">${g45 ? g45 + " km/h" : "acima de 90 km/h"}</dd></div>
        <div><dt>Índice agora (${S.windKmh} km/h)</dt><dd class="mono"><span class="wl-dot" style="background:${lv.color}"></span>${RV.wind.index(t).toFixed(0)} · ${lv.label}</dd></div>
        <div><dt>Prioridade de vistoria</dt><dd class="mono">nº ${w.posicao} de ${RV.wind.rows.length}</dd></div>
        <div><dt>Efeito da chuva (${String(RV.soilMm()).replace(".", ",")} mm)</dt><dd class="mono">×${RV.wind.rainFactor(t).toFixed(2).replace(".", ",")} no índice · +${Math.round(RV.rainBoost(t))} pts no risco</dd></div>
      </dl>
      ${RV.rootReasons(t).length ? `<p class="fine">Raiz mais sensível à chuva: ${RV.esc(RV.rootReasons(t).join(", "))}.</p>` : ""}
      ${peak ? `<p class="callout ${hit ? "" : "ok"}">${hit ? `<b>Atenção:</b> a previsão tem rajada de ${peak.gust} km/h em ${peak.time.toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}, acima do limite desta árvore.` : `Previsão das próximas 48 h: rajada máxima de ${peak.gust} km/h, abaixo do limite desta árvore.`}</p>` : ""}
      <p class="fine">Sinais usados: ${w.sinais.length ? RV.esc(w.sinais.join(", ")) : "nenhum sinal de dano na inspeção"}. ${w.estabilidade ? `Fica entre as 30 prioritárias em ${w.estabilidade}% das 500 simulações com pesos sorteados.` : ""} ${w.interna ? "" : "Sem análise interna: o índice pode estar subestimado."} Índice exploratório, não é probabilidade de queda.</p>
    </section>`;
  }

  function renderSheet(t) {
    if (!t) return;
    selLayer.clearLayers();
    const r = RV.risk(t), hl = RV.health(t), lvl = RV.riskLevel(r), age = RV.estimateAge(t), ph = RV.treePhoto(t);
    L.circle([t.lat, t.lon], { radius: t.h || 10, color: "#10231B", weight: 2, dashArray: "5 4", fillColor: RISK_COLORS[lvl], fillOpacity: 0.12, interactive: false, renderer: canvas }).addTo(selLayer);
    L.circleMarker([t.lat, t.lon], { radius: 10, color: "#10231B", weight: 2.5, fill: false, interactive: false, renderer: canvas }).addTo(selLayer);

    RV.$("#s-no").textContent = `nº ${t.id}`;
    RV.$("#s-name").textContent = RV.name(t);
    RV.$("#s-sci").textContent = t.pop === "Não identificada" ? "Ponto cego: a foto cidadã ajuda a identificar" : t.sp || "";
    const powerParts = [];
    if (RV.hasFlag(t, F.REDE)) powerParts.push("rede primária");
    if (RV.hasFlag(t, F.TRAFO)) powerParts.push("transformador");
    if (RV.hasFlag(t, F.POSTE)) powerParts.push("poste");
    if (RV.hasSignal(t, "fios") && !powerParts.length) powerParts.push("fios (relato cidadão)");
    const defects = RV.defects(t), recs = RV.recs(t), hist = RV.treeHistory(t);
    const sched = RV.isScheduled(t.id);
    RV.$("#sheet-body").innerHTML = `
      <div class="ph-wrap sheet-ph"><img src="${ph.src}" alt="${ph.real ? "Foto enviada por cidadão" : "Ilustração da árvore em escala"}" />${RV.photoStamp(t, ph)}</div>
      ${RV.geo.block(t)}
      ${freshLine(t)}
      ${windBlock(t)}
      ${sched ? `<p class="callout ok"><b>Manejo agendado.</b> Equipe acionada; risco reduzido no mapa.</p>` : ""}
      ${RV.paradox(t) ? `<p class="callout warn"><b>A aparência engana.</b> Classificada como vigorosa por fora, mas tem oco interno ou indicação urgente.</p>` : ""}
      ${powerParts.length ? `<p class="callout power"><b>Rede elétrica.</b> Interferência com ${powerParts.join(", ")}. Em emergência: 193 (Bombeiros) ou 199 (Defesa Civil).</p>` : ""}
      <div class="meters">
        <div class="meter"><span>Risco com ${S.windKmh} km/h</span><strong style="color:${RISK_COLORS[lvl]}">${r}</strong><div class="bar"><i style="width:${r}%;background:${RISK_COLORS[lvl]}"></i></div><small>${RV.RISK_LABEL[lvl]}</small></div>
        <div class="meter"><span>Saúde</span><strong>${hl}</strong><div class="bar"><i style="width:${hl}%;background:${RISK_COLORS[RV.healthLevel(hl)]}"></i></div><small>${RV.esc(t.st)}</small></div>
      </div>
      <dl class="specs">
        <div><dt>Altura / raio de queda</dt><dd>${t.h ? `${String(t.h).replace(".", ",")} m` : "n/d"}</dd></div>
        <div><dt>Idade estimada</dt><dd>${age ? `${age.min} a ${age.max} anos` : "sem DAP"}</dd></div>
        <div><dt>DAP</dt><dd>${t.dap ? RV.esc(t.dap) + (RV.parseDap(t.dap) ? " cm" : "") : "n/d"}</dd></div>
        <div><dt>Área da copa</dt><dd>${t.copa ? String(t.copa).replace(".", ",") + " m²" : "n/d"}</dd></div>
        <div><dt>Análise interna</dt><dd>${RV.esc(t.concl)}${t.det > 0 ? ` (${String(t.det).replace(".", ",")}%)` : ""}</dd></div>
        <div><dt>Raiz e base</dt><dd>${RV.esc(RV.rootText(t))}</dd></div>
      </dl>
      ${RV.termiteProne(t) ? `<p class="callout"><b>Espécie suscetível a cupim subterrâneo.</b> O ataque começa pelo cerne e pode não aparecer por fora. Vale priorizar a análise interna.</p>` : ""}
      <h3 class="sub-h">Sinais registrados</h3>
      <div class="chips">${defects.length ? defects.map((d) => `<span class="chip ${d.sev}">${RV.esc(d.label)}</span>`).join("") : `<span class="chip ok">Nenhum defeito externo registrado</span>`}</div>
      <h3 class="sub-h">Recomendação técnica</h3>
      <div class="chips">${recs.length ? recs.map((d) => `<span class="chip ${d.sev}">${d.label}</span>`).join("") : `<span class="chip ok">Sem intervenção pendente</span>`}</div>
      <h3 class="sub-h">Histórico</h3>
      <ol class="timeline">${hist.map((h) => `<li class="${h.cit ? "cit" : ""}"><time>${RV.esc(h.date)}</time>${RV.esc(h.text)}</li>`).join("")}</ol>
      <div class="sheet-actions">
        <button class="btn" id="s-sched" ${sched ? "disabled" : ""}>${sched ? "Manejo já agendado" : "Agendar manejo preventivo"}</button>
        <button class="btn ghost" id="s-photo">${RV.icon("camera", 16)}Pedir foto aos cidadãos</button>
      </div>`;
    RV.$("#s-sched").onclick = () => { RV.app.schedule(t.id); };
    RV.$("#s-photo").onclick = () => RV.app.openCitizenFor(t.id);
    RV.geo.fill(RV.$("#sheet-body"), t);
  }
  RV.$("#s-close").addEventListener("click", M.close);
})();
