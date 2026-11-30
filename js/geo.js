/* Raiz Viva: endereço e coordenadas de cada árvore.
   Coordenadas vêm do inventário (lat/long WGS84). O endereço é buscado quando a ficha abre:
   - com chave Google (js/config.js): Geocoding API do Google (reverse geocoding);
   - sem chave: Nominatim/OpenStreetMap, só como reserva, uma consulta por vez.
   O resultado fica guardado no navegador para não consultar de novo. */
(function () {
  "use strict";
  const RV = window.RV;
  const G = (RV.geo = {});
  const KEY = "raizviva-enderecos";
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { cache = {}; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {} };
  const pending = new Map();
  let lastOsm = 0;
  let googleDenied = false; // a Geocoding API recusa chaves restritas por site (REQUEST_DENIED); depois da 1ª recusa, vai direto ao OSM

  G.coords = (t) => `${t.lat.toFixed(6)}, ${t.lon.toFixed(6)}`;
  G.mapsUrl = (t) => `https://www.google.com/maps/search/?api=1&query=${t.lat.toFixed(6)},${t.lon.toFixed(6)}`;
  G.cached = (t) => cache[t.id] || null;

  async function google(t) {
    const u = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${t.lat},${t.lon}&language=${RV.CONFIG.language}&region=br&key=${encodeURIComponent(RV.CONFIG.googleMapsKey)}`;
    const j = await (await fetch(u)).json();
    if (j.status === "REQUEST_DENIED") googleDenied = true;
    if (j.status !== "OK" || !j.results.length) throw new Error("Geocoding " + j.status);
    const r = j.results.find((x) => x.types.includes("street_address") || x.types.includes("premise")) || j.results[0];
    return { text: r.formatted_address.replace(/, Brasil$/, ""), src: "Google Geocoding API" };
  }
  async function osm(t) {
    const wait = Math.max(0, lastOsm + 1100 - Date.now()); // política do Nominatim: no máximo 1 consulta por segundo
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastOsm = Date.now();
    const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${t.lat}&lon=${t.lon}&zoom=18&addressdetails=1&accept-language=pt-BR`;
    const j = await (await fetch(u)).json();
    const a = j.address || {};
    const rua = a.road || a.pedestrian || a.footway || a.path || "";
    const parts = [rua && (a.house_number ? `${rua}, ${a.house_number}` : rua), a.suburb || a.city_district || a.neighbourhood, a.city || a.town].filter(Boolean);
    if (!parts.length) throw new Error("sem endereço");
    return { text: parts.join(" – "), src: "OpenStreetMap, sem chave Google", approx: !a.house_number };
  }
  /* devolve { text, src } ou null; chama onDone quando chegar */
  G.address = (t) => {
    if (cache[t.id]) return Promise.resolve(cache[t.id]);
    if (pending.has(t.id)) return pending.get(t.id);
    const p = (async () => {
      try {
        let r;
        if (RV.google() && !googleDenied) { try { r = await google(t); } catch (e) { r = await osm(t); } }
        else r = await osm(t);
        cache[t.id] = r; persist(); return r;
      } catch (e) { return null; } finally { pending.delete(t.id); }
    })();
    pending.set(t.id, p);
    return p;
  };

  /* bloco de localização para a ficha */
  G.block = (t) => {
    const c = cache[t.id];
    return `<section class="locblock" data-loc="${RV.esc(t.id)}">
      <h3 class="sub-h">Localização</h3>
      <p class="loc-addr">${RV.icon("pin", 17)}<span class="loc-text">${c ? RV.esc(c.text) : "Buscando endereço..."}</span></p>
      <p class="loc-coord"><span>Lat, long</span><b class="mono">${G.coords(t)}</b></p>
      <div class="loc-acts">
        <button class="btn ghost sm" data-copy="${G.coords(t)}">${RV.icon("check", 15)}Copiar coordenadas</button>
        <a class="btn ghost sm" href="${G.mapsUrl(t)}" target="_blank" rel="noopener">${RV.icon("map", 15)}Abrir no Google Maps</a>
      </div>
      <small class="fine loc-src">${c ? `Endereço aproximado (${RV.esc(c.src)}). Coordenadas do inventário do IPT, WGS84.` : "Coordenadas do inventário do IPT, WGS84."}</small>
    </section>`;
  };
  /* depois de desenhar a ficha: busca o endereço e preenche */
  G.fill = (root, t) => {
    const box = root.querySelector(`[data-loc="${CSS.escape(t.id)}"]`); if (!box) return;
    const cp = box.querySelector("[data-copy]");
    if (cp) cp.onclick = () => { (navigator.clipboard ? navigator.clipboard.writeText(cp.dataset.copy) : Promise.reject()).then(() => RV.toast("Coordenadas copiadas."), () => RV.toast(cp.dataset.copy)); };
    if (cache[t.id]) return;
    G.address(t).then((r) => {
      const el = box.querySelector(".loc-text"); if (!el || !box.isConnected) return;
      el.textContent = r ? r.text : "Endereço indisponível agora (sem internet). As coordenadas continuam valendo.";
      if (r) box.querySelector(".loc-src").textContent = `Endereço aproximado (${r.src}). Coordenadas do inventário do IPT, WGS84.`;
    });
  };
})();
