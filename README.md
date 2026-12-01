# Raiz Viva

Prevenção de queda de árvores no Butantã: mapa de risco climático, painel de gestão e app do cidadão com fotos validadas e recompensas.

🥈 **2º lugar no Desafio Empreende com IA**, realizado no Google Engineering Center em São Paulo, em 27 de novembro de 2026, no tema cidades inteligentes.

Protótipo no ar: [raiz-viva-hackathon.web.app](https://raiz-viva-hackathon.web.app/)

Como o sistema foi pensado, o que a demo simula e o modelo de vento: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

## O problema

A subprefeitura do Butantã registrou 492 quedas de árvore em 2025, a maior marca da cidade (Defesa Civil, via G1). No temporal de 12/03/2025, 110 das cerca de 330 árvores derrubadas em São Paulo estavam na região, e 173 mil clientes ficaram sem energia (Prefeitura e Enel, via Revista Emergência). Um estudo no centro de SP mostrou que 33% das quedas começaram pela raiz (Agência FAPESP).

O inventário de inspeção do IPT tem 1.843 registros (2017 a 2026). Destes, 1.143 não têm análise interna, 299 estão sem vistoria desde 2023 ou antes, e 137 das 153 árvores ocas pareciam vigorosas por fora. A prefeitura não revisita a base inteira todo ano; o morador passa por essas árvores todo dia.

O Raiz Viva cruza esse inventário com o cenário climático do momento e com fotos enviadas por cidadãos, para ajudar o gestor a decidir **onde vistoriar primeiro**.

## O que o app faz

Três entradas no mesmo sistema (no celular: Mapa, Missões, Fotografar, Pontos e Gestão).

### Mapa de risco
- Camadas de risco na chuva, estrutura e porte, vento × saúde, saúde (oco, fungo, cupim, árvore morta), conflito com a rede elétrica, data das fotos, mancha de risco e alertas.
- Controle de cenário climático (chuva e rajadas) para recalcular a prioridade.
- Tempo de agora e das próximas 48 h (Google Weather API): temperatura, sensação, chance e volume de chuva, chuva acumulada em 24 h, umidade e chance de tempestade, com avisos de solo encharcado, tempestade e calor.
- Índice relativo de 0 a 100 para **ordenar vistorias**. Não é a chance de a árvore cair — isso está escrito na própria interface.
- Alertas com foto no mapa (estilo Waze): galho, árvore caída, inclinação, fios, rachadura ou raiz.

### Gestão da arborização
- As 1.624 árvores com coordenada, dentro do recorte do Butantã.
- Fila de manejo ordenada pelo índice no vento escolhido.
- Indicadores: espécies com ocorrências graves, oco confirmado na análise interna, recomendações de manejo e inspeções atrasadas.
- Fila de validação das fotos cidadãs.

### Área do cidadão
- Envio de foto pela câmera, missões e carteira de pontos.
- Identificação da árvore (existente ou nova) e painel “Por trás da foto”.
- Pontos que, no desenho do produto, poderiam virar abatimento na conta de luz ou no IPTU. Os valores em reais são **ilustrativos**: dependem de lei municipal e de acordo com a distribuidora.

**Regra de honestidade:** a foto do cidadão só pode **piorar** a nota de uma árvore, nunca melhorar. Oco e deterioração interna não aparecem do lado de fora.

## O que este repositório é (e o que a demo simula)

Este código é o **protótipo da apresentação**: não tem backend. Para a demo ser reproduzível:

- A “IA” em `js/vision.js` é **simulada**: o laudo sai do registro real da planilha, com ruído determinístico. Na versão completa, a foto iria para o Cloud Storage e uma Cloud Function chamaria o Gemini (visão) com saída em JSON; a espécie seria conferida em paralelo no Pl@ntNet.
- O estado fica no `localStorage` do navegador. O botão **Reiniciar demonstração** limpa tudo.
- O consenso dos vizinhos chega em segundos. Na vida real, levaria horas ou dias.
- O GPS da demo usa cenários prontos (árvore cadastrada, duas árvores muito próximas, árvore sem cadastro).

O que já roda de verdade no cliente: o mapa, o índice de risco, o modelo de vento, a fila de manejo e o inventário do IPT carregado em `data/trees.js`.

## Como o risco é calculado

A prioridade é código determinístico, a partir dos sinais da inspeção e dos sinais confirmados na foto, com método inspirado no ISA TRAQ (nível 1). O modelo de vento do grupo (o mesmo do notebook `mapas_arvores_vento_simulado_atual.ipynb`, implementado em `js/windmodel.js`) combina dano, porte e rajada:

```
índice     = 100 × dano × (0,5 + 0,5 × porte) × min((rajada / 90)², 1) × (1 + 0,5 × saturação × raiz)
prioridade = 100 × dano × (0,5 + 0,5 × porte) × alvos        (não usa vento nem chuva)
saturação  = (chuva em 24 h − 10 mm) / 50 mm, entre 0 e 1
raiz       = vulnerabilidade da raiz e da base, de 0,15 a 1 (raiz exposta, inclinação, base cimentada, árvore morta, copa desequilibrada, cupim…)
níveis: Baixo < 10 ≤ Moderado < 25 ≤ Alto < 45 ≤ Muito alto
```

**Chuva no risco.** Solo encharcado segura menos a raiz, e 33% das quedas no centro de SP começaram por ela. No modo "Agora", a chuva usada é a real das últimas 24 h; numa hora da previsão, é a chuva acumulada até ela; nos cenários simulados, deriva do cenário. O risco do mapa soma até 24 × saturação × raiz pontos.

É um **índice exploratório** para priorizar vistoria, com hipóteses ainda não validadas em campo. Há um teste de estabilidade do ranking (500 simulações com pesos sorteados) para ver quais árvores continuam entre as 30 prioritárias.

Clima: previsão de rajadas das próximas 48 h e vento atual via [Open-Meteo](https://open-meteo.com/) (sem chave). Se houver uma chave do Google Cloud em `js/config.js`, o app tenta Map Tiles, Weather e Geocoding e cai nos serviços abertos se a chamada falhar.

## Stack

| Camada | Neste protótipo |
|---|---|
| Interface | HTML, CSS e JavaScript (sem framework), fonte Archivo |
| Mapa | Leaflet 1.9 e Leaflet.heat. Tiles: OpenStreetMap (ou CARTO) no servidor local; Esri se o arquivo for aberto direto do disco; Google Map Tiles se houver chave |
| Gráficos | Chart.js 4 |
| Clima | Open-Meteo; Google Weather API só com chave em `js/config.js` |
| Endereço | Nominatim (OpenStreetMap); Geocoding API só com chave |
| Dados | Inventário de inspeção do IPT em `data/trees.js` (1.624 árvores com GPS, higienizadas) |
| Estado da demo | `localStorage` no navegador |

O desenho da versão publicada (Firebase Hosting, Authentication, Firestore, Cloud Functions, Gemini via backend, App Check) está em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md), seção 10. Esse backend **não está neste repositório**.

## Como rodar localmente

Não precisa instalar dependências. Na pasta do repositório:

```bash
python3 -m http.server 8080
```

Abra http://localhost:8080.

Também funciona dar dois cliques em `index.html`. Nesse caso, o mapa de ruas usa tiles da Esri, que não exigem cabeçalho `Referer`.

Serviços Google (opcional): crie uma chave no Google Cloud com **Map Tiles API** e **Weather API** (a Geocoding API recusa chaves restritas por site; o endereço vem do OpenStreetMap), restrinja por referenciador HTTP ao seu domínio (`http://localhost:8080/*` e, se for publicar, o domínio do Firebase Hosting), copie `js/config.example.js` para `js/config.js` e cole a chave em `googleMapsKey`. O `js/config.js` está no `.gitignore`: a chave não vai para o GitHub, mas o `firebase deploy` publica a cópia local. Sem chave, o protótipo segue no OpenStreetMap e no Open-Meteo e avisa isso na tela.

Não coloque chave de Gemini, Vertex AI ou conta de serviço nesse arquivo. Essas chamadas, na versão completa, devem ir por Cloud Function, não pelo navegador.

Para publicar o hosting e as regras do Firestore: `firebase deploy --only hosting,firestore`. O `.firebaserc` aponta para o projeto `raiz-viva-ee4ea` e o `firebase.json` publica no site `raiz-viva-hackathon`.

## Roteiro de demonstração (cerca de 3 min)

1. **Alerta estilo Waze:** no mapa, toque em “Alertar”, escolha “Galho quebrado”, use a foto de demonstração e envie. Em segundos, 2 vizinhos confirmam e os pontos entram.
2. **Vento:** clique em “Agora” (vento real) e veja o gráfico de 48 h; troque a camada para “Vento × saúde” e abra uma árvore para ver a partir de qual rajada ela preocupa.
3. **Mapa de risco:** troque Firme, Chuva forte e Temporal no topo. Passe o mouse numa árvore para ver a história dela e clique para abrir a ficha.
4. **App do cidadão:** toque no botão da câmera, use a “Foto de demonstração” e escolha “Duas árvores muito próximas”. À direita, o painel “Por trás da foto” mostra o score de identificação, a IA e o antifraude.
5. Envie a foto. Os pontos ficam pendentes e as confirmações dos vizinhos chegam em segundos.
6. **Gestão:** valide ou rejeite a foto na fila de validação. Os pontos são creditados ou estornados na carteira.
7. **Carteira:** troque 1.000 pts por R$ 10 na conta de luz ou no IPTU (valores ilustrativos).
8. Para recomeçar do zero: “Reiniciar demonstração”, no painel do app do cidadão.

## Equipe

Desafio Empreende com IA, 27/11/2026, Google Engineering Center — São Paulo:

- **Luan Vasaki** — desenvolvimento do app
- **Marcelo Fukuya Ohno**
- **Rebeca Nalin**
- **Julio Pedrassoli**

O modelo de vento e a análise dos dados de inspeção foram trabalho do grupo. Desenvolvi o app com apoio de IA (Claude Code): eu defini o problema, especifiquei a solução, revisei o código e validei o que foi para o protótipo. A responsabilidade pelo que está aqui é nossa.

## Dados

`data/trees.js` traz o recorte higienizado do inventário de inspeção do IPT usado na demo (1.624 árvores com coordenada). Os IDs e os pontos no mapa vêm dessa base. O inventário pertence ao IPT; este repositório o usa no contexto do desafio.

## Contato

- GitHub: [luanvasaki](https://github.com/luanvasaki)
- LinkedIn: [linkedin.com/in/luanvasaki](https://www.linkedin.com/in/luanvasaki/)
- E-mail: luanvasaki9@gmail.com
