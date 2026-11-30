/* Raiz Viva — núcleo: namespace, estado, persistência, eventos e utilidades.
   Scripts clássicos (sem módulos ES) para funcionar também abrindo index.html direto. */
(function () {
  "use strict";
  const RV = (window.RV = window.RV || {});
  const DATA = window.COPA_SEGURA_DATA;
  RV.DATA = DATA;

  /* Índices das 17 flags de cada árvore (coluna fl de data/trees.js) */
  RV.CONFIG = Object.assign({ googleMapsKey: "", language: "pt-BR", region: "BR" }, window.RV_CONFIG || {});
  RV.google = () => !!RV.CONFIG.googleMapsKey;
  RV.F = {
    FUNGO: 0, CUPIM: 1, RACHADURA: 2, COPA_DESEQ: 3, GALHO_SECO: 4, GALHO_DETER: 5,
    POSTE: 6, REDE: 7, TRAFO: 8, ALVO_PESSOAS: 9, ALVO_BENS: 10,
    REMOCAO: 11, PODA_EMERG: 12, MONITOR: 13, PODA_LIMPEZA: 14, PODA_ADEQ: 15, PONTO_CEGO: 16
  };

  /* ---------- utilidades ---------- */
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  RV.esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ESC[c]);
  RV.$ = (sel, root = document) => root.querySelector(sel);
  RV.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  RV.fmt = (n) => Number(n).toLocaleString("pt-BR");
  RV.clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  RV.distM = (lat1, lon1, lat2, lon2) => {
    const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };
  RV.bearing = (lat1, lon1, lat2, lon2) => {
    const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
    const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  };
  RV.angleDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  RV.offset = (lat, lon, distM, bearingDeg) => {
    const b = rad(bearingDeg), d = distM / R, la = rad(lat), lo = rad(lon);
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return [(la2 * 180) / Math.PI, (lo2 * 180) / Math.PI];
  };

  /* PRNG determinístico (mulberry32) — a demo dá o mesmo resultado para a mesma foto/árvore */
  RV.hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  RV.rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  RV.parseDap = (dap) => { const n = parseFloat(String(dap || "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
  RV.cap = (s) => { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  RV.name = (t) => (!t ? "" : t.pop === "Não identificada" ? "Espécie não identificada" : RV.cap(t.pop));
  RV.today = () => new Date().toISOString().slice(0, 10);
  RV.nowLabel = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  /* ---------- índice das árvores ---------- */
  RV.trees = DATA ? DATA.trees : [];
  RV.byId = new Map(RV.trees.map((t) => [t.id, t]));
  /* grade espacial de ~11 m para busca de vizinhos sem varrer 1.624 árvores */
  const CELL = 0.0001;
  const grid = new Map();
  const key = (lat, lon) => `${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`;
  RV.indexTree = (t) => { const k = key(t.lat, t.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); };
  RV.trees.forEach(RV.indexTree);
  RV.nearby = (lat, lon, radiusM) => {
    const span = Math.ceil(radiusM / 11) + 1;
    const ci = Math.floor(lat / CELL), cj = Math.floor(lon / CELL);
    const out = [];
    for (let i = ci - span; i <= ci + span; i++) for (let j = cj - span; j <= cj + span; j++) {
      const arr = grid.get(`${i}:${j}`); if (!arr) continue;
      for (const t of arr) { const d = RV.distM(lat, lon, t.lat, t.lon); if (d <= radiusM) out.push({ tree: t, d }); }
    }
    return out.sort((a, b) => a.d - b.d);
  };

  /* ---------- estado ---------- */
  const STORE_KEY = "raizviva-v1";
  const defaults = () => ({
    view: "map",
    mode: "rain",
    windKmh: 55,
    soilMm: null, // chuva real acumulada em 24 h (modo "Agora" ou hora da previsão); null = cenário simulado
    basemap: "light",
    showHeat: true, showGreen: true, showAlerts: true, showPoints: true, showRadius: true, onlyHigh: false,
    search: "",
    selectedId: null,
    queueFilter: "pending",
    scheduledIds: [],
    observations: [],   // contribuições do cidadão (ver gamification.js)
    alerts: [],         // alertas com foto no mapa (estilo Waze), ver alerts.js
    newTrees: [],       // árvores cadastradas por cidadãos (provisórias até consenso)
    ledger: [],         // extrato de pontos { id, obsId, pts, status: pendente|creditado|estornado, label, at }
    redemptions: [],    // resgates { id, kind: iptu|energia, pts, valor, at }
    user: { name: "Você", handle: "guardiao.butanta", bairro: "Butantã", trust: 0.62, streak: 3, consent: true },
    phone: { tab: "home", step: "idle" }
  });
  RV.defaults = defaults;

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaults();
      return Object.assign(defaults(), JSON.parse(raw));
    } catch (e) { return defaults(); }
  }
  RV.state = load();
  RV.save = () => {
    try {
      const s = RV.state;
      const persist = { windKmh: s.windKmh, basemap: s.basemap, scheduledIds: s.scheduledIds, observations: s.observations,
        newTrees: s.newTrees, ledger: s.ledger, redemptions: s.redemptions, user: s.user, alerts: s.alerts, alertsSeeded: s.alertsSeeded };
      localStorage.setItem(STORE_KEY, JSON.stringify(persist));
    } catch (e) { /* modo privado: segue sem persistir */ }
  };
  RV.resetDemo = () => {
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
    location.reload();
  };

  /* árvores cadastradas por cidadãos entram no mesmo índice */
  RV.state.newTrees.forEach((t) => { RV.byId.set(t.id, t); RV.indexTree(t); });
  RV.allTrees = () => RV.trees.concat(RV.state.newTrees);
  RV.getTree = (id) => RV.byId.get(id);

  /* ---------- barramento de eventos ---------- */
  const handlers = {};
  RV.on = (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); };
  RV.emit = (ev, payload) => { (handlers[ev] || []).forEach((fn) => { try { fn(payload); } catch (e) { console.error(ev, e); } }); };

  /* ---------- toast ---------- */
  let toastTimer = null;
  RV.toast = (msg) => {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3400);
  };

  /* debounce por frame — o slider de vento não reconstrói o mapa a cada pixel */
  RV.rafThrottle = (fn) => { let queued = false, lastArgs; return (...args) => { lastArgs = args; if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fn(...lastArgs); }); }; };
})();
