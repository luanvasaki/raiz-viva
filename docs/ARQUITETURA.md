# Raiz Viva: como o sistema funciona

Documento para a equipe e para a banca. Explica o fluxo completo do app do cidadão, o banco de dados, a IA, a gamificação com recompensas e o que o protótipo simula.

## 1. A ideia em uma frase

Cada foto que um morador tira de uma árvore vira uma vistoria leve. A IA faz a triagem, a foto é ligada à árvore certa do inventário (ou cria uma nova), os vizinhos e a prefeitura confirmam, e o morador ganha pontos que viram desconto na conta de luz e no IPTU.

## 2. Por que isso é necessário (dados do inventário do IPT)

| Ponto cego da base | Quantidade |
|---|---|
| Sem análise interna (`não avaliada`) | 1.143 de 1.843 (62%) |
| Sem espécie identificada | 176 |
| Sem vistoria desde 2023 ou antes | 299 |
| Sem GPS válido | 216 |
| Árvores ocas que pareciam vigorosas por fora | 137 de 153 (89,5%) |

A prefeitura não tem equipe para revisitar 1.843 árvores todo ano. O cidadão passa por elas todo dia.

## 3. Fluxo da foto, passo a passo

```
Cidadão                App                         Nuvem (Google)                      Prefeitura
  │ tira foto ───────► câmera do app (não aceita galeria para pontuar)
  │                    GPS + precisão + bússola + distância estimada
  │                    ──────────────► Cloud Storage (foto)
  │                                    Cloud Function: Gemini visão (JSON: espécie, saúde, sinais)
  │                                    Identificação: árvore existente ou nova?
  │ ◄──── laudo ────── espécie, idade, saúde visível, sinais
  │ confirma sinais ─► envio
  │                                    Antifraude (7 regras) → observação "pendente"
  │                                    Pontos "pendentes" no extrato
  │                                    Pede confirmação a vizinhos próximos ───────────►
  │                                    2 ou 3 confirmações  ou  gestor valida ◄──────── fila de validação
  │ ◄── pontos creditados              Atualiza risco da árvore, mapa e fila de manejo
  │ resgata ─────────► carteira ─────► lote mensal para Prefeitura (IPTU) e Enel (fatura)
```

## 4. Árvore existente ou árvore nova?

**O problema:** na base real, a árvore vizinha mais próxima fica, na mediana, a **3,6 m**. Em 10% dos casos, a cerca de 1 m. O GPS de celular erra de 5 a 15 m entre prédios. GPS sozinho escolhe a árvore errada.

**A solução: um score com cinco sinais.**

1. **Ponto fotografado.** O GPS diz onde a pessoa está. O ponto da árvore é projetado na direção da bússola, pela distância estimada na foto (AR ou tamanho aparente).
2. **Direção.** A câmera estava apontada para a candidata?
3. **Espécie.** A IA reconheceu a mesma espécie do cadastro?
4. **Porte.** A altura e o DAP estimados batem?
5. **Imagem.** A foto parece com a última foto daquela árvore? A comparação é feita por embedding de imagem.

```
score = 0,30·distância + 0,15·direção + 0,20·espécie + 0,10·porte + 0,25·imagem

score ≥ 0,75 e folga ≥ 0,15 sobre a 2ª  → mesma árvore (atualiza o registro)
score ≥ 0,45                             → pergunta ao cidadão "Qual destas?" (até 3, com nº da plaqueta)
abaixo                                   → árvore nova, PROVISÓRIA até 3 pessoas confirmarem
```

Duas árvores provisórias a menos de 4 m e com a mesma espécie são fundidas automaticamente.

Código: `js/matching.js`.

## 5. O que a IA consegue e o que não consegue ver

| Consegue estimar pela foto | Não consegue |
|---|---|
| Espécie (60 a 90%, melhor com folha ou flor) | Oco e deterioração interna |
| Fungos (corpos de frutificação), rachaduras, cavidade aberta | Raízes abaixo do solo |
| Inclinação, galhos secos, copa rala ou amarelada | |
| Galhos encostando em fios, raiz exposta, calçada levantada | |
| Altura (±20%) e DAP (±15%, com cartão de referência) | |
| Idade: só uma faixa larga (DAP × fator de crescimento da espécie) | |

**Regra de ouro:** a foto só pode **piorar** a nota de uma árvore, nunca melhorar. Isso vale porque 89,5% das árvores ocas pareciam saudáveis por fora. Quando a foto não mostra nenhum sinal, o risco do cadastro continua igual.

Saída da IA (JSON, com confiança por campo): veja `js/vision.js`. Na versão real, o prompt do Gemini usa *structured output* com esse schema.

## 6. Pontos, ranking e recompensas

| Evento | Pontos |
|---|---|
| Foto válida de árvore cadastrada | 50 |
| Ponto cego (sem análise interna) | +50 |
| Primeira foto da árvore (ninguém fotografou ainda) | +40 |
| Atualiza registro antigo: 6–12 meses / 1–2 anos / mais de 2 anos | +10 / +30 / +60 |
| Espécie que faltava, identificada | +40 |
| Árvore nova (paga quando confirmada) | 80 |
| Sinal crítico confirmado | +60 |
| Validar a foto de outra pessoa | 10 |
| Alerta com foto no mapa (pago com 2 confirmações) | 30 |
| Confirmar o alerta de outra pessoa ("ainda está lá") | 10 |

**Data de cada registro.** Toda árvore mostra a data do último registro (foto cidadã ou inspeção do IPT) e há quanto tempo foi feito. A foto aparece com um carimbo de data. Quanto mais antigo o registro, mais a foto nova vale, e a camada "Data das fotos" do mapa mostra onde a base está desatualizada.

- Os pontos entram como **pendentes**. Viram **creditados** só depois da validação. Fraude gera **estorno**. O extrato é *append-only*: nada é editado.
- **Limites:** 20 fotos por dia; a mesma árvore só pontua 1 vez a cada 30 dias por pessoa.
- **Confiança do usuário** (0 a 1): sobe com acertos e cai 0,15 a cada rejeição.
- **Ranking** por bairro e pela cidade, por semana, mês e desde o início. Aparece só o apelido.
- **Resgate** (valores ilustrativos):
  - 1.000 pts = R$ 10;
  - conta de luz: até R$ 20 por mês;
  - IPTU: até R$ 150 por ano;
  - exige CPF verificado no Gov.br, conta com mais de 30 dias e 10 fotos aceitas.
- **Como viabilizar:**
  - IPTU: lei municipal no modelo dos créditos da Nota Fiscal Paulistana.
  - Energia: acordo com a distribuidora, por programa de Eficiência Energética ou P&D da ANEEL ou por patrocínio. O argumento é que a árvore caída na rede é custo direto para ela.

## 7. Antifraude (cada envio)

1. Foto pela câmera do app. Foto de galeria é aceita como relato, mas vale 0 ponto.
2. GPS coerente com a precisão informada. Bloqueio de localização falsa (mock location).
3. Horário da foto igual ao horário do servidor (diferença de até 2 min).
4. Foto inédita: impressão digital da imagem (pHash) e comparação por embedding.
5. Cooldown de 30 dias por árvore e por pessoa.
6. Teto diário de 20 fotos.
7. Clima: com alerta de temporal ativo, a foto é aceita e vale 0 ponto.

Além disso, um técnico audita 5% das fotos sorteadas, 100% dos sinais críticos e 100% dos usuários com pontuação fora da curva.

## 8. Segurança das pessoas

- Com vento a partir de 65 km/h, as missões ficam suspensas.
- Árvores junto à rede elétrica ou em risco crítico são fotografadas **da calçada oposta, a 10 m ou mais**.
- O app nunca pede para tocar, subir ou cavar.
- Emergência: 193 (Bombeiros) e 199 (Defesa Civil).

## 9. LGPD

- Consentimentos separados: uso da foto e da localização é um; dados fiscais (IPTU e instalação de energia) é outro.
- O CPF fica guardado só como hash.
- Fotos públicas são publicadas sem EXIF, com rostos e placas borrados.
- O extrato fiscal fica guardado 5 anos. O resto pode ser apagado a pedido do titular.

## 10. Stack: tudo em serviços Google

Regra do hackathon: hospedagem, banco de dados e serviços são do Google.

| Camada | Serviço Google | O que faz |
|---|---|---|
| Hospedagem | **Firebase Hosting** | Publica o app (`firebase.json` já está na pasta) |
| Login | **Firebase Authentication** (telefone) | Conta do cidadão; o gestor recebe a *custom claim* `gestor` |
| Banco do app | **Cloud Firestore** | Coleções `trees`, `observations`, `alerts`, `users/{uid}/ledger`, `redemptions`; regras em `firestore.rules` |
| Consulta por região | Firestore + **geohash** | Alertas e árvores próximas do usuário |
| Fotos | **Cloud Storage for Firebase** | Fotos originais, sem EXIF público |
| Regras de negócio | **Cloud Functions for Firebase** | Antifraude, identificação da árvore, consenso, pontos, votos dos alertas |
| IA de imagem | **Gemini API** (Vertex AI) com saída estruturada | Espécie, saúde visível, sinais, porte |
| Mesma árvore? | **Vertex AI multimodal embeddings** | Compara a foto nova com a última foto da árvore |
| Mapa | **Google Maps Platform: Map Tiles API** | Fundo de ruas e satélite (já ligado no protótipo com a chave) |
| Endereço | **Google Maps Platform: Geocoding API** | Endereço de cada árvore a partir da lat/long (já ligado no protótipo com a chave) |
| Vento | **Google Maps Platform: Weather API** | Rajada atual e previsão de 48 h (já ligado no protótipo com a chave) |
| Avisos de temporal | **Firebase Cloud Messaging** + **Cloud Scheduler** | A cada hora, consulta a previsão; se passar do limite, avisa quem mora perto |
| Análise e modelo | **BigQuery** + **BigQuery ML** (boosted tree) | Inventário do IPT + fotos validadas; treina o modelo de risco (como o XGBoost de Medianeira) |
| Painel da prefeitura | **Looker Studio** | Indicadores ligados ao BigQuery |
| Integridade do app | **Firebase App Check** | Bloqueia chamadas de apps falsos |

Bibliotecas abertas que rodam só no navegador (não são serviços): Leaflet para desenhar o mapa sobre os tiles do Google e Chart.js para os gráficos. Se a banca exigir, o desenho do mapa pode migrar para o Maps JavaScript API sem mudar o resto.

**Como ligar os serviços Google no protótipo:**
1. No Google Cloud Console, crie uma chave e ative **Map Tiles API** e **Weather API**. Restrinja a chave ao domínio do Firebase Hosting.
2. Cole a chave em `js/config.js` (`googleMapsKey`).
3. Publique: `npm i -g firebase-tools`, `firebase login`, troque o ID do projeto em `.firebaserc` e rode `firebase deploy --only hosting,firestore`.

Sem chave, o protótipo usa OpenStreetMap e Open-Meteo e mostra isso na tela.

## 11. O que o protótipo simula

O protótipo não tem backend. Para a demo ser reproduzível:

- **GPS** é simulado em 3 cenários: árvore cadastrada, duas árvores muito próximas e árvore sem cadastro.
- **IA** gera o laudo a partir do registro real da planilha, com ruído determinístico (a mesma foto dá o mesmo resultado).
- **Consenso** dos vizinhos chega em segundos. Na vida real, leva horas ou dias.
- **Estado** fica salvo no navegador (`localStorage`). Na versão publicada, ele vai para o Firestore. O botão "Reiniciar demonstração" limpa tudo.
- **Alertas de vizinhos** de exemplo são criados na primeira abertura, e as confirmações do seu alerta chegam em segundos.

## 12. Arquivos

```
index.html            estrutura das 3 telas
css/app.css           visual "copa e sinalização" (tokens no topo)
data/trees.js         1.624 árvores com GPS do inventário do IPT (higienizadas)
js/core.js            estado, persistência, índice espacial, utilidades
js/risk.js            saúde e risco climático; camada de observações cidadãs
js/matching.js        árvore existente ou nova (score de 5 sinais)
js/vision.js          laudo da IA (simulado), idade estimada, ilustração em escala
js/config.js          chave Google (Map Tiles API e Weather API)
js/gamification.js    pontos, data do último registro, consenso, antifraude, ranking, carteira
js/windmodel.js       modelo de vento do grupo (notebook), limiar por árvore, previsão
js/alerts.js          alertas com foto no mapa (estilo Waze)
js/view-map.js        mapa de risco, cartão ao passar o mouse, ficha da árvore
js/view-gestao.js     indicadores, validação das fotos, fila de manejo, gráficos
js/view-cidadao.js    app do cidadão e painel "Por trás da foto"
js/app.js             inicialização e controles globais
```

Para rodar: `python3 -m http.server 8080` dentro da pasta e abra `http://localhost:8080`. Também funciona abrindo o `index.html` direto (nesse caso, o mapa usa o fundo de ruas da Esri).

## 13. O que as fontes do grupo (NotebookLM) acrescentaram

| Dado | Fonte |
|---|---|
| Butantã teve 492 quedas de árvore em 2025, a maior entre as subprefeituras de SP | Defesa Civil, via G1 (14/01/2026) |
| 5.030 registros de queda de árvore em 2025 (83% das ocorrências); chamados +26,5% sobre 2024 | G1 (14/01/2026) |
| Temporal de 12/03/2025: ~330 árvores, 110 no Butantã; 173 mil clientes sem luz; 1 morte | Revista Emergência / Jornal de Brasília |
| Em 456 quedas no centro de SP: 46% galhos, 33% raízes, 21% troncos; preditores: colo asfixiado por concreto, estado da madeira, podas drásticas | Agência FAPESP |
| Raízes em áreas verdes têm volume 54% maior que em calçadas | Agência FAPESP |
| Risco 2x maior em ruas com prédios de 5+ andares; bairros com mais de 40 anos | Agência FAPESP / eCycle |
| Cupim subterrâneo (*Coptotermes gestroi*) ataca o cerne sem sinal externo; sinal visível: túneis de terra no tronco. Espécies mais suscetíveis: sibipiruna, quaresmeira, jacarandá-mimoso, tipuana, flamboyant | Infobibos / Instituto Biológico |
| ML em Medianeira (PR): XGBoost com 1.141 árvores e 33 variáveis, 71% de acurácia e 94% de precisão na classe "Ruim" | Reis et al. (2026) |

**O que mudou no app por causa disso:**
- Três sinais novos que o cidadão consegue ver na foto: base cimentada até o tronco, poda drástica recente e erva-de-passarinho. O sinal de cupim agora descreve o que se vê: túneis de terra.
- Aviso de "espécie suscetível a cupim" na ficha da árvore.
- Faixa de contexto com dados reais e fonte na tela de Gestão.

**Diferencial frente a Arbolink, GAIA Arboriza, greehill e Geosite.** Essas ferramentas são feitas para técnicos e prefeituras. O Raiz Viva transforma o morador em sensor: as fotos passam por validação, o risco se ajusta ao clima previsto e há recompensa concreta (IPTU e conta de luz) para quem mantém a base atualizada.

**Próximo passo técnico.** Treinar um modelo (XGBoost, como em Medianeira) com as 1.843 inspeções do IPT somadas às observações cidadãs validadas. O modelo substitui a fórmula fixa de risco usada hoje.

Lacuna: as fontes não detalham a metodologia TRAQ (categorias formais de probabilidade e consequência). Se a banca perguntar, vale citar diretamente o manual da ISA.

## 14. Modelo de vento do grupo (notebook `mapas_arvores_vento_simulado_atual.ipynb`)

O app usa a mesma fórmula do notebook, em `js/windmodel.js`:

```
índice     = 100 × dano × (0,5 + 0,5 × porte) × min((rajada / 90)², 1)
prioridade = 100 × dano × (0,5 + 0,5 × porte) × alvos        (não usa vento)
níveis: Baixo < 10 ≤ Moderado < 25 ≤ Alto < 45 ≤ Muito alto
```

- **Dano:** 1 − Π(1 − peso) dos sinais da inspeção (morta 0,60; oco com abertura 0,50; rachadura 0,35; remoção 0,40; cupim 0,25; fungo 0,20...). Entre o oco e o % de deterioração, vale só o maior.
- **Porte:** percentil de altura e de área de copa. Alturas acima de 50 m são descartadas.

**O que os especialistas acrescentaram:**
1. **Limiar por árvore:** "fica alto com rajadas a partir de X km/h". É a resposta direta para "quando o vento derruba as árvores com menos saúde". Aparece no cartão e na ficha.
2. **Previsão real de 48 h** (Google Weather API) com o pico de rajada e quantas árvores passam para nível alto nesse pico. O botão "Ver no mapa" leva direto para essa situação.
3. **Aviso na ficha** quando a previsão passa do limite daquela árvore.
4. **Estabilidade do ranking:** em quantas de 500 simulações com pesos sorteados (±50%) a árvore continua entre as 30 prioritárias. É o mesmo teste do notebook.
5. **Camada "Vento × saúde"** no mapa, com os níveis do modelo.

**Diferenças em relação ao notebook:**
- O porte é calculado sobre as 1.624 árvores com GPS, não sobre as 1.843 linhas. Por isso os valores podem variar um pouco.
- A direção do vento ainda não entra, como no notebook.
- O índice é exploratório e não é probabilidade de queda.

## 15. Alertas com foto no mapa (estilo Waze)

O botão amarelo "Alertar" fica no mapa principal. O fluxo é este:

1. O cidadão escolhe o tipo: galho pendurado, árvore caída, inclinando, galho nos fios, rachadura ou raiz.
2. Tira a foto. A foto é obrigatória e recebe data e hora.
3. Arrasta o mapa até o alfinete ficar sobre o local. O app mostra a árvore cadastrada mais próxima.
4. Envia o alerta.

Depois do envio:
- O alerta aparece para todos com a idade ("há 2 h").
- Os vizinhos respondem "Ainda está lá?":
  - 2 confirmações creditam +30 pts para quem enviou;
  - 2 respostas "não está mais" tiram o alerta do mapa.
- Um alerta confirmado sobre uma árvore soma o sinal correspondente ao risco dela por 30 dias.
- Durante temporal, o alerta é aceito, mas vale 0 ponto.

## 16. Um sistema só para cidadão e gestor

O cidadão vê o mesmo mapa completo da prefeitura: risco, vento, saúde, fios, data das fotos e alertas. No celular há uma única barra inferior com Mapa, Missões, Fotografar, Pontos e Gestão. As telas do cidadão ocupam a tela inteira; a moldura de celular só aparece na versão de computador, para a apresentação.

## 17. Endereço e coordenadas de cada árvore

- **Coordenadas (lat, long, WGS84):** vêm do inventário do IPT e aparecem no cartão e na ficha da árvore, com botões "Copiar coordenadas" e "Abrir no Google Maps".
- **Endereço:** buscado quando a ficha abre, pela **Google Geocoding API** (chave em `js/config.js`). Sem chave, o OpenStreetMap entra só como reserva. O endereço fica guardado e passa a aparecer também no cartão.
- **Na versão publicada:** o endereço é calculado uma vez por árvore numa Cloud Function e gravado no Firestore (campo `address`), para não consultar o serviço a cada visita.
