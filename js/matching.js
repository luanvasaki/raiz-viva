/* Raiz Viva — identificar se a foto é de uma árvore que já está no banco ou de uma árvore nova.

   Por que GPS sozinho não basta: na base real, a árvore vizinha mais próxima está, na mediana,
   a 3,6 m (10% estão a ~1 m). O GPS de celular erra 5–15 m entre prédios.
   Então o score combina 5 sinais:
     distância (ponderada pela precisão do GPS), direção da câmera (bússola),
     espécie que a IA reconheceu, porte (altura/DAP) e semelhança com a última foto daquela árvore.

   Decisão:
     score >= 0,75 e folga >= 0,15 para o 2º  -> mesma árvore (atualiza o registro)
     score >= 0,45                              -> pergunta ao cidadão "É esta?" (até 3 candidatas)
     abaixo disso                               -> árvore nova, provisória até 3 confirmações */
(function () {
  "use strict";
  const RV = window.RV;

  const W = { dist: 0.30, brg: 0.15, sp: 0.20, dim: 0.10, img: 0.25 };
  RV.MATCH_WEIGHTS = W;

  const genus = (sci) => String(sci || "").trim().split(/\s+/)[0].toLowerCase();

  function scoreCandidate(c, fix, ai) {
    // O GPS marca onde o CIDADÃO está, não a árvore. Projetamos o ponto fotografado na direção
    // da bússola, pela distância estimada na foto (AR / tamanho aparente, ±25%).
    const [pLat, pLon] = fix.subjectDist ? RV.offset(fix.lat, fix.lon, fix.subjectDist, fix.heading) : [fix.lat, fix.lon];
    const d = RV.distM(pLat, pLon, c.lat, c.lon);
    const sigma = Math.sqrt(fix.acc * fix.acc + 9 + (fix.subjectDist ? Math.pow(fix.subjectDist * 0.25, 2) : 0)); // + 3 m do cadastro + erro da distância
    const sDist = Math.exp(-(d * d) / (2 * sigma * sigma));

    const dUser = RV.distM(fix.lat, fix.lon, c.lat, c.lon);
    const dTheta = RV.angleDiff(fix.heading, RV.bearing(fix.lat, fix.lon, c.lat, c.lon));
    const sBrg = dUser < 3 ? 1 : Math.pow(Math.max(0, Math.cos((dTheta * Math.PI) / 180)), 2);

    let sSp = 0.35; // cadastro sem espécie: neutro
    if (c.sp && c.pop !== "Não identificada") {
      if (c.sp === ai.species.sci) sSp = ai.species.conf;
      else if (genus(c.sp) === genus(ai.species.sci)) sSp = 0.5 * ai.species.conf;
      else sSp = 0.1;
    }

    let sDim = 0.5;
    if (ai.height && c.h) sDim = Math.exp(-Math.abs(ai.height.v - c.h) / Math.max(3, 0.3 * c.h));

    // Semelhança visual com a última foto cidadã (embedding). Sem foto anterior: neutro.
    const sImg = fix.imgSim && fix.imgSim[c.id] != null ? fix.imgSim[c.id] : 0.5;

    const score = W.dist * sDist + W.brg * sBrg + W.sp * sSp + W.dim * sDim + W.img * sImg;
    return { tree: c, d, score, parts: { dist: sDist, brg: sBrg, sp: sSp, dim: sDim, img: sImg } };
  }

  RV.matchTree = (fix, ai) => {
    const radius = Math.max(25, 2.5 * fix.acc);
    const [pLat, pLon] = fix.subjectDist ? RV.offset(fix.lat, fix.lon, fix.subjectDist, fix.heading) : [fix.lat, fix.lon];
    const cands = RV.nearby(pLat, pLon, radius)
      .slice(0, 8)
      .map(({ tree }) => scoreCandidate(tree, fix, ai))
      .sort((a, b) => b.score - a.score);
    const top = cands[0], second = cands[1];
    const margin = top ? top.score - (second ? second.score : 0) : 0;
    let decision = "nova";
    if (top && top.score >= 0.75 && margin >= 0.15 && top.d <= Math.max(8, fix.acc)) decision = "auto";
    else if (top && top.score >= 0.45) decision = "confirmar";
    return { decision, candidates: cands.slice(0, 3), all: cands, margin, radius };
  };

  /* ---------- Simulação do GPS para a demo (não existe GPS real no protótipo) ---------- */
  /* scenario: "existente" | "denso" | "nova". Retorna { fix, trueTree } */
  RV.simulateFix = (scenario, treeId, seed) => {
    const rnd = RV.rng(seed);
    if (scenario === "nova") {
      // ponto real do campus sem nenhuma árvore cadastrada a 14 m
      const base = RV.getTree(treeId) || RV.trees[0];
      for (let k = 0; k < 60; k++) {
        const [lat, lon] = RV.offset(base.lat, base.lon, 18 + rnd() * 70, rnd() * 360);
        if (RV.nearby(lat, lon, 14).length === 0) {
          const acc = 6 + Math.round(rnd() * 4);
          const heading = Math.round(rnd() * 360);
          return { fix: { lat, lon, acc, heading, subjectDist: 5, imgSim: {} }, trueTree: null, treePos: RV.offset(lat, lon, 5, heading) };
        }
      }
    }
    let tree = RV.getTree(treeId);
    if (scenario === "denso") {
      // árvore com vizinha a menos de 3 m — o caso difícil
      const pool = RV.trees.filter((t) => t.h && RV.nearby(t.lat, t.lon, 3).length >= 2);
      tree = pool[Math.floor(rnd() * pool.length)] || tree;
    }
    if (!tree) tree = RV.trees[0];
    const acc = scenario === "denso" ? 12 : 5 + Math.round(rnd() * 4);
    const standOff = 4 + rnd() * 4; // o cidadão fica a 4–8 m da árvore
    const brgFromTree = rnd() * 360;
    const [ulat, ulon] = RV.offset(tree.lat, tree.lon, standOff, brgFromTree);
    const err = rnd() * acc * 0.8; // erro do GPS
    const [lat, lon] = RV.offset(ulat, ulon, err, rnd() * 360);
    const heading = (RV.bearing(ulat, ulon, tree.lat, tree.lon) + (rnd() - 0.5) * 20 + 360) % 360;
    const imgSim = {};
    RV.nearby(tree.lat, tree.lon, 30).forEach(({ tree: t }) => {
      if (!RV.overlay.has(t.id)) return; // só compara com árvores que já têm foto
      imgSim[t.id] = t.id === tree.id ? 0.82 + rnd() * 0.1 : 0.25 + rnd() * 0.2;
    });
    const subjectDist = Math.round(standOff * (0.85 + rnd() * 0.3) * 10) / 10;
    return { fix: { lat, lon, acc, heading: Math.round(heading), subjectDist, imgSim }, trueTree: tree };
  };
})();
