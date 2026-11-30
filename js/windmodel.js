/* Raiz Viva: modelo de vento do grupo (notebook "mapas_arvores_vento_simulado_atual.ipynb").

   Índice = 100 × dano × ajuste de porte × fator vento
     dano (0 a 1)      = 1 − Π(1 − peso) dos sinais da inspeção; para oco e % de deterioração vale só o maior
     ajuste de porte   = 0,5 + 0,5 × porte (posição relativa de altura e área de copa; ausente = 0,5)
     fator vento       = (rajada / 90)², no máximo 1
     fator chuva       = 1 + 0,5 × saturação do solo × vulnerabilidade da raiz (acrescentado; ver risk.js)
   Prioridade = 100 × dano × ajuste de porte × alvos (não usa vento nem chuva).
   Níveis: Baixo < 10 ≤ Moderado < 25 ≤ Alto < 45 ≤ Muito alto.

   É um ÍNDICE EXPLORATÓRIO para priorizar vistoria, NÃO é probabilidade de queda. Os pesos e a
   referência de 90 km/h são hipóteses do grupo, ainda não validadas.

   Acrescentado aqui (sugestão dos especialistas):
   - limiar por árvore: a rajada a partir da qual ela passa para "Alto";
   - previsão de rajadas das próximas 48 h e vento de agora (Open-Meteo, sem chave);
   - estabilidade do ranking: em quantas de 500 simulações com pesos sorteados (±50%) a árvore
     continua entre as 30 prioritárias (mesmo teste de sensibilidade do notebook). */
(function () {
  "use strict";
  const RV = window.RV, F = RV.F;
  const W = (RV.wind = {});

  W.REF = 90;
  W.TOP_N = 30;
  W.LEVELS = [
    { key: "baixo", label: "Baixo", min: 0, color: "#F3E3A0" },
    { key: "moderado", label: "Moderado", min: 10, color: "#F0A33A" },
    { key: "alto", label: "Alto", min: 25, color: "#D2572A" },
    { key: "muito", label: "Muito alto", min: 45, color: "#9E1F2C" }
  ];
  W.PESOS = {
    morta: 0.60, ocoAbertura: 0.50, ocoDescentralizado: 0.45, ocoCentralizado: 0.30,
    rachadura: 0.35, remocao: 0.40, podaEmergencial: 0.30, cupim: 0.25, fungo: 0.20,
    declinio: 0.20, copaDeseq: 0.20, galhoDeter: 0.15, galhoSeco: 0.08
  };
  W.PESO_DETERIORACAO = 0.40;
  const LABEL = {
    morta: "árvore morta", ocoAbertura: "oco com abertura", ocoDescentralizado: "oco descentralizado",
    ocoCentralizado: "oco centralizado", rachadura: "rachadura", remocao: "remoção recomendada",
    podaEmergencial: "poda emergencial", cupim: "cupim", fungo: "fungo", declinio: "declínio",
    copaDeseq: "copa desequilibrada", galhoDeter: "galhos deteriorados", galhoSeco: "galhos secos"
  };
  const OCOS = ["ocoAbertura", "ocoDescentralizado", "ocoCentralizado"];

  function signalsOf(t) {
    const has = (i) => RV.hasFlag(t, i);
    return {
      morta: t.st === "Morta",
      ocoAbertura: t.concl === "Oco com abertura",
      ocoDescentralizado: t.concl === "Deterioração Interna/Oco Descentralizado",
      ocoCentralizado: t.concl === "Deterioração Interna/Oco Centralizado",
      rachadura: has(F.RACHADURA), remocao: has(F.REMOCAO), podaEmergencial: has(F.PODA_EMERG),
      cupim: has(F.CUPIM), fungo: has(F.FUNGO), declinio: t.st === "Em declínio",
      copaDeseq: has(F.COPA_DESEQ), galhoDeter: has(F.GALHO_DETER), galhoSeco: has(F.GALHO_SECO)
    };
  }
  function dano(sig, pct, pesos, pesoPct) {
    let restante = 1;
    Object.keys(pesos).forEach((k) => { if (!OCOS.includes(k) && sig[k]) restante *= 1 - pesos[k]; });
    const oco = OCOS.reduce((a, k) => a + (sig[k] ? pesos[k] : 0), 0);
    const interno = Math.max(oco, pesoPct * Math.min((pct || 0) / 50, 1));
    return 1 - restante * (1 - interno);
  }

  /* porte: posição relativa (percentil) de altura e de área de copa, como rank(pct=True) do pandas */
  function pctRank(values) {
    const idx = values.map((v, i) => [v, i]).filter((x) => x[0] != null).sort((a, b) => a[0] - b[0]);
    const out = new Array(values.length).fill(null), n = idx.length;
    for (let i = 0; i < n;) {
      let j = i; while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
      const r = ((i + 1 + j + 1) / 2) / n;
      for (let k = i; k <= j; k++) out[idx[k][1]] = r;
      i = j + 1;
    }
    return out;
  }

  const model = new Map();
  W.of = (t) => model.get(t.id);

  W.build = () => {
    const trees = RV.allTrees();
    const hRank = pctRank(trees.map((t) => (t.h > 0 && t.h <= 50 ? t.h : null)));
    const cRank = pctRank(trees.map((t) => (t.copa > 0 ? t.copa : null)));
    const rows = trees.map((t, i) => {
      const sig = signalsOf(t);
      const pct = t.det >= 0 && t.det <= 100 ? t.det : 0;
      const porte = ((hRank[i] ?? 0.5) + (cRank[i] ?? 0.5)) / 2;
      const rede = RV.hasFlag(t, F.REDE) || RV.hasFlag(t, F.TRAFO);
      const alvos = 0.5 + 0.25 * RV.hasFlag(t, F.ALVO_PESSOAS) + 0.15 * RV.hasFlag(t, F.ALVO_BENS) + 0.10 * rede;
      const d = dano(sig, pct, W.PESOS, W.PESO_DETERIORACAO);
      const aj = 0.5 + 0.5 * porte;
      return { t, sig, pct, porte, aj, alvos, dano: d, prioridade: 100 * d * aj * alvos, top: 0 };
    });
    /* sensibilidade: 500 sorteios de pesos (±50%) e do peso do porte */
    const rnd = RV.rng(42);
    for (let s = 0; s < 500; s++) {
      const p = {}; Object.keys(W.PESOS).forEach((k) => (p[k] = Math.min(W.PESOS[k] * (0.5 + rnd()), 0.95)));
      const c = 0.25 + rnd() * 0.5, pp = W.PESO_DETERIORACAO * (0.5 + rnd());
      rows.map((r) => [r, dano(r.sig, r.pct, p, pp) * (1 - c + c * r.porte) * r.alvos])
        .sort((a, b) => b[1] - a[1]).slice(0, W.TOP_N).forEach(([r]) => r.top++);
    }
    rows.sort((a, b) => b.prioridade - a.prioridade);
    model.clear();
    rows.forEach((r, i) => {
      r.posicao = i + 1;
      r.estabilidade = Math.round(r.top / 5);
      r.sinais = Object.keys(r.sig).filter((k) => r.sig[k]).map((k) => LABEL[k]);
      if (r.pct > 0 && !r.sig.ocoAbertura && !r.sig.ocoDescentralizado && !r.sig.ocoCentralizado) r.sinais.push(`${String(r.pct).replace(".", ",")}% de deterioração`);
      r.interna = r.t.concl !== "não avaliada";
      r.porteIncompleto = !(r.t.h > 0 && r.t.h <= 50) || !(r.t.copa > 0);
      model.set(r.t.id, r);
    });
    W.rows = rows;
  };

  W.factor = (gust) => Math.min(Math.pow(gust / W.REF, 2), 1);
  /* chuva: o solo encharcado multiplica o índice por até 1 + W.RAIN × vulnerabilidade da raiz */
  W.RAIN = 0.5;
  W.rainFactor = (t, mm = RV.soilMm()) => 1 + W.RAIN * RV.saturation(mm) * RV.rootVuln(t);
  W.index = (t, gust = RV.state.windKmh, mm = RV.soilMm()) => { const r = model.get(t.id); return r ? 100 * r.dano * r.aj * W.factor(gust) * W.rainFactor(t, mm) : 0; };
  W.level = (v) => (v >= 45 ? W.LEVELS[3] : v >= 25 ? W.LEVELS[2] : v >= 10 ? W.LEVELS[1] : W.LEVELS[0]);
  /* rajada a partir da qual a árvore chega ao nível "Alto" (índice 25), com a chuva atual; null = não chega nem a 90 km/h */
  W.threshold = (t, idx = 25, mm = RV.soilMm()) => {
    const r = model.get(t.id);
    if (!r || r.dano <= 0) return null;
    const g = W.REF * Math.sqrt(idx / (100 * r.dano * r.aj * W.rainFactor(t, mm)));
    return g <= W.REF ? Math.round(g) : null;
  };
  W.countAt = (gust, minIdx = 25, mm = RV.soilMm()) => W.rows ? W.rows.filter((r) => 100 * r.dano * r.aj * W.factor(gust) * W.rainFactor(r.t, mm) >= minIdx).length : 0;
  /* chuva acumulada nas 24 h anteriores à hora i da previsão: parte da chuva já caída + a chuva prevista até lá */
  W.soilAt = (i) => {
    const fc = W.forecast || [], past = (W.live && W.live.rain24) || 0;
    const ahead = fc.slice(Math.max(0, i - 23), i + 1).reduce((a, h) => a + (h.rainMm || 0), 0);
    return Math.round((past * Math.max(0, 23 - i) / 24 + ahead) * 10) / 10;
  };

  /* ---------- tempo de agora e previsão: vento, temperatura e chuva (modelo; não é medição) ---------- */
  W.live = null;      // { gust, speed, dir, time }
  W.forecast = null;  // [{ time: Date, gust }]
  const CENTER = [-23.5565, -46.7380];
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
  /* códigos de tempo da OMM usados pelo Open-Meteo */
  const WMO = (c) => (c == null ? "" : c === 0 ? "Céu limpo" : c <= 2 ? "Parcialmente nublado" : c === 3 ? "Nublado" : c <= 48 ? "Neblina" : c <= 57 ? "Garoa" : c <= 67 ? "Chuva" : c <= 77 ? "Neve" : c <= 82 ? "Pancadas de chuva" : c <= 86 ? "Neve" : "Tempestade");
  W.compass = (deg) => ["N", "NE", "L", "SE", "S", "SO", "O", "NO"][Math.floor(((deg + 22.5) % 360) / 45)];
  /* Google Weather API (Google Maps Platform): condição atual + previsão por hora */
  async function fetchGoogle() {
    const key = encodeURIComponent(RV.CONFIG.googleMapsKey);
    const loc = `location.latitude=${CENTER[0]}&location.longitude=${CENTER[1]}&languageCode=${RV.CONFIG.language}`;
    const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error("Weather API " + r.status); return r.json(); };
    const cur = await get(`https://weather.googleapis.com/v1/currentConditions:lookup?key=${key}&${loc}`);
    const hours = [];
    let token = "";
    for (let page = 0; page < 3 && hours.length < 48; page++) {
      const j = await get(`https://weather.googleapis.com/v1/forecast/hours:lookup?key=${key}&${loc}&hours=48&pageSize=24${token ? "&pageToken=" + encodeURIComponent(token) : ""}`);
      (j.forecastHours || []).forEach((h) => {
        const pr = h.precipitation || {};
        hours.push({
          time: new Date(h.interval.startTime),
          gust: Math.round((h.wind && h.wind.gust && h.wind.gust.value) || (h.wind && h.wind.speed && h.wind.speed.value) || 0),
          temp: num(h.temperature && h.temperature.degrees),
          rainProb: num(pr.probability && pr.probability.percent),
          rainMm: num(pr.qpf && pr.qpf.quantity),
          storm: num(h.thunderstormProbability)
        });
      });
      if (!j.nextPageToken) break; token = j.nextPageToken;
    }
    const w = cur.wind || {};
    const pc = cur.precipitation || {}, hist = cur.currentConditionsHistory || {};
    W.live = {
      gust: Math.round((w.gust && w.gust.value) || (w.speed && w.speed.value) || 0), speed: Math.round((w.speed && w.speed.value) || 0), dir: (w.direction && w.direction.degrees) || 0, time: cur.currentTime || "",
      temp: num(cur.temperature && cur.temperature.degrees),
      feels: num(cur.feelsLikeTemperature && cur.feelsLikeTemperature.degrees),
      cond: (cur.weatherCondition && cur.weatherCondition.description && cur.weatherCondition.description.text) || "",
      humidity: num(cur.relativeHumidity),
      rainProb: num(pc.probability && pc.probability.percent),
      rain24: num(hist.qpf && hist.qpf.quantity),
      storm: num(cur.thunderstormProbability),
      tMax: num(hist.maxTemperature && hist.maxTemperature.degrees),
      tMin: num(hist.minTemperature && hist.minTemperature.degrees)
    };
    W.forecast = hours.slice(0, 48);
    W.source = "Google Weather API";
  }
  W.fetch = async () => {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + CENTER[0] + "&longitude=" + CENTER[1] +
      "&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,apparent_temperature,relative_humidity_2m,weather_code" +
      "&hourly=wind_gusts_10m,temperature_2m,precipitation_probability,precipitation&past_hours=24&forecast_days=3" +
      "&wind_speed_unit=kmh&timezone=America%2FSao_Paulo";
    if (RV.google()) {
      try { await fetchGoogle(); RV.emit("wind-data"); return W.live; }
      catch (e) { console.warn("Google Weather API indisponível, usando Open-Meteo:", e.message); }
    }
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(url, { signal: ctl.signal }); clearTimeout(tm);
      if (!res.ok) throw new Error(res.status);
      const j = await res.json();
      const H = j.hourly, c = j.current, nowMs = Date.now();
      const all = H.time.map((tm, i) => ({ time: new Date(tm), gust: Math.round(H.wind_gusts_10m[i] || 0), temp: num(H.temperature_2m[i]), rainProb: num(H.precipitation_probability[i]), rainMm: num(H.precipitation[i]), storm: null }));
      const past = all.filter((h) => h.time.getTime() < nowMs - 3600000 && h.time.getTime() >= nowMs - 25 * 3600000);
      const curH = all.find((h) => h.time.getTime() >= nowMs - 3600000);
      W.live = {
        gust: Math.round(c.wind_gusts_10m), speed: Math.round(c.wind_speed_10m), dir: c.wind_direction_10m, time: c.time.replace("T", " "),
        temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
        cond: WMO(c.weather_code), rainProb: curH ? curH.rainProb : null,
        rain24: past.length ? past.reduce((a, h) => a + (h.rainMm || 0), 0) : null, storm: null,
        tMax: past.length ? Math.max(...past.map((h) => h.temp)) : null, tMin: past.length ? Math.min(...past.map((h) => h.temp)) : null
      };
      W.forecast = all.filter((h) => h.time.getTime() >= nowMs - 3600000).slice(0, 48);
      W.source = RV.google() ? "Open-Meteo (Google Weather API falhou)" : "Open-Meteo (sem chave Google em js/config.js)";
    } catch (e) {
      W.live = null; W.forecast = null; W.source = null;
    }
    RV.emit("wind-data");
    return W.live;
  };
})();
