# Raiz Viva

Prevenção de queda de árvores no Butantã: mapa de risco climático, painel de gestão e app do cidadão com fotos validadas e recompensas.

🥈 **2º lugar no Desafio Empreende com IA (Google, 2026).**

Para abrir, dê dois cliques em `index.html` ou rode `python3 -m http.server 8080` nesta pasta e acesse http://localhost:8080.

Como o sistema funciona: `docs/ARQUITETURA.md`.

Serviços Google: cole a chave em `js/config.js` (Map Tiles API + Weather API) e publique com `firebase deploy --only hosting,firestore` (veja a seção 10 da arquitetura).

## Roteiro de demonstração (3 min)
1. **Alerta estilo Waze:** no mapa, toque em "Alertar", escolha "Galho quebrado", use a foto de demonstração e envie. Em segundos, 2 vizinhos confirmam e os pontos entram.
1. **Vento:** clique em "Agora" (vento real) e veja o gráfico de 48 h; troque a camada para "Vento × saúde" e abra uma árvore para ver a partir de qual rajada ela preocupa.
1. **Mapa de risco:** troque Firme, Chuva forte e Temporal no topo. Passe o mouse numa árvore para ver a história dela e clique para abrir a ficha.
2. **App do cidadão:** toque no botão da câmera, use a "Foto de demonstração" e escolha "Duas árvores muito próximas". À direita, o painel "Por trás da foto" mostra o score de identificação, a IA e o antifraude.
3. Envie a foto. Os pontos ficam pendentes e as confirmações dos vizinhos chegam em segundos.
4. **Gestão:** valide ou rejeite a foto na fila de validação. Os pontos são creditados ou estornados na carteira.
5. **Carteira:** troque 1.000 pts por R$ 10 na conta de luz ou no IPTU.
6. Para recomeçar do zero: "Reiniciar demonstração", no painel do app do cidadão.
