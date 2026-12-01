/* Raiz Viva: configuração dos serviços Google.

   Copie este arquivo para js/config.js e preencha a chave. O js/config.js fica fora do git
   (.gitignore) para a chave não ir para o GitHub; o deploy do Firebase leva a cópia local.

   googleMapsKey: chave do Google Cloud com estas APIs ativadas:
     - Map Tiles API   (fundo do mapa: ruas e satélite do Google)
     - Weather API     (vento de agora e previsão de rajadas de 48 h)
     - Geocoding API   (endereço de cada árvore a partir da lat/long)
   No Google Cloud Console, restrinja a chave por "referenciadores HTTP" ao domínio do Firebase Hosting
   (ex.: https://SEU-PROJETO.web.app/*) e a essas duas APIs.

   Sem chave, o protótipo continua funcionando com serviços abertos (OpenStreetMap e Open-Meteo)
   e avisa isso na tela. */
window.RV_CONFIG = {
  googleMapsKey: "",
  language: "pt-BR",
  region: "BR"
};
