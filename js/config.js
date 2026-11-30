/* Raiz Viva: configuração dos serviços Google.

   googleMapsKey: chave do Google Cloud com estas APIs ativadas:
     - Map Tiles API   (fundo do mapa: ruas e satélite do Google)
     - Weather API     (vento de agora e previsão de rajadas de 48 h)
     - Geocoding API   (endereço de cada árvore a partir da lat/long)
   No Google Cloud Console, restrinja a chave por "referenciadores HTTP" ao domínio do Firebase Hosting
   (ex.: https://SEU-PROJETO.web.app/*) e a essas duas APIs.

   Sem chave, o protótipo continua funcionando com serviços abertos (OpenStreetMap e Open-Meteo)
   e avisa isso na tela. */
window.RV_CONFIG = {
  googleMapsKey: "AIzaSyBU4yElegmxszOFSGBTQ0zNEparzLceT-g",
  language: "pt-BR",
  region: "BR"
};
