/* Medición de Birth: solo páginas públicas, previa aceptación. */
(function () {
  'use strict';
  var publicPaths = ["/","/letreros-publicitarios-talca.html","/letreros-luminosos-talca.html","/diseno-grafico-talca.html","/letras-corporeas-3d-talca.html","/paginas-web-talca.html","/proyectos-letreros-talca.html","/senaletica-talca.html","/proyecto-totem-luminoso-talca.html","/corte-laser-talca.html","/impresion-digital-talca.html","/impresion-lonas-pvc-talca.html","/acrilicos-personalizados-talca.html","/stickers-personalizados-talca.html","/vinilos-adhesivos-talca.html","/microperforados-talca.html","/palomas-publicitarias-talca.html","/bastidores-publicitarios-talca.html","/cajas-luminosas-talca.html","/pendones-publicitarios-talca.html"];
  if (location.hostname !== 'www.bspublicidad.cl' || publicPaths.indexOf(location.pathname) === -1 || window.birthTrack) return;

  var measurementId = 'G-LDEJJ4NJ9J';
  var preferenceKey = 'birth_analytics_consent';
  var disableKey = 'ga-disable-' + measurementId;
  var pageLocation = location.origin + location.pathname;
  var services = ['Letreros luminosos', 'Cajetín Luminoso LED', 'Letras Corpóreas 3D', 'Señalética corporativa', 'Acrílicos de puerta y pared', 'Corte y grabado láser', 'Letreros publicitarios', 'Diseño gráfico', 'Página Web', 'Vinilos y Vitrinas', 'Bastidor Publicitario', 'Acrílico 360°', 'Gran Formato / Rotulación', 'Otro / No estoy seguro', 'Impresión de lonas', 'Stickers personalizados', 'Microperforados', 'Palomas publicitarias', 'Pendones publicitarios'];
  var events = {
    whatsapp_click: 'whatsapp_click',
    email_quote_click: 'email_quote_click',
    phone_click: 'phone_click',
    directions_click: 'directions_click',
    quote_start: 'quote_start',
    quote_email_success: 'generate_lead',
    quote_error: 'quote_error'
  };
  var choice = '';
  var loaded = false;
  var referrer = null;
  try {
    var referringUrl = new URL(document.referrer);
    if (referringUrl.protocol === 'https:' || referringUrl.protocol === 'http:') referrer = referringUrl;
  } catch (_) {}
  var refHost = referrer ? referrer.hostname : '';
  var pageReferrer = referrer ? referrer.origin + '/' : '';
  var sourceAliases = {
    'chatgpt': 'chatgpt', 'chatgpt.com': 'chatgpt', 'openai': 'chatgpt', 'chat.openai.com': 'chatgpt',
    'gemini': 'gemini', 'gemini.google.com': 'gemini', 'copilot': 'copilot', 'copilot.microsoft.com': 'copilot',
    'perplexity': 'perplexity', 'perplexity.ai': 'perplexity', 'claude': 'claude', 'claude.ai': 'claude',
    'google': 'google', 'google_business_profile': 'google_business_profile', 'google_maps': 'google_business_profile',
    'bing': 'bing', 'bing_places': 'bing_places', 'apple_maps': 'apple_maps',
    'duckduckgo': 'duckduckgo', 'yahoo': 'yahoo', 'brave': 'brave',
    'instagram': 'instagram', 'ig': 'instagram', 'facebook': 'facebook', 'fb': 'facebook',
    'tiktok': 'tiktok', 'meta': 'meta'
  };
  var knownSources = ['direct', 'other'].concat(Object.values(sourceAliases));
  var params = new URLSearchParams(location.search);
  var utmSource = (params.get('utm_source') || '').toLowerCase().trim();
  var source = 'direct';
  function domain(host, base) { return host === base || host.endsWith('.' + base); }
  if (Object.prototype.hasOwnProperty.call(sourceAliases, utmSource)) source = sourceAliases[utmSource];
  else if (domain(refHost, 'chatgpt.com') || domain(refHost, 'chat.openai.com')) source = 'chatgpt';
  else if (domain(refHost, 'gemini.google.com') || domain(refHost, 'bard.google.com')) source = 'gemini';
  else if (domain(refHost, 'copilot.microsoft.com') || domain(refHost, 'copilot.com')) source = 'copilot';
  else if (domain(refHost, 'perplexity.ai')) source = 'perplexity';
  else if (domain(refHost, 'claude.ai')) source = 'claude';
  else if (domain(refHost, 'maps.google.com') || domain(refHost, 'maps.app.goo.gl')) source = 'google_business_profile';
  else if (domain(refHost, 'maps.apple.com')) source = 'apple_maps';
  else if (/(^|\.)google\.[a-z.]+$/.test(refHost)) source = 'google';
  else if (domain(refHost, 'bing.com')) source = 'bing';
  else if (domain(refHost, 'duckduckgo.com')) source = 'duckduckgo';
  else if (domain(refHost, 'yahoo.com')) source = 'yahoo';
  else if (domain(refHost, 'search.brave.com')) source = 'brave';
  else if (domain(refHost, 'instagram.com')) source = 'instagram';
  else if (domain(refHost, 'facebook.com') || domain(refHost, 'fb.com')) source = 'facebook';
  else if (domain(refHost, 'tiktok.com')) source = 'tiktok';
  else if (refHost && refHost !== location.hostname) source = 'other';
  function validService(value) { return services.indexOf(value) >= 0 ? value : 'general'; }
  function pageService() {
    var field = document.getElementById('v-tipo');
    return validService(document.body.dataset.service || params.get('servicio') || (field && field.value));
  }
  try { choice = localStorage.getItem(preferenceKey) || ''; } catch (_) {}

  function queue() {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(arguments);
  }

  function activate() {
    if (choice !== 'accepted') return;
    window[disableKey] = false;
    if (loaded) {
      queue('consent', 'update', { analytics_storage: 'granted' });
      return;
    }
    loaded = true;
    try {
      var remembered = sessionStorage.getItem('birth_traffic_source');
      if (source === 'direct' && ['', location.hostname].indexOf(refHost) >= 0 &&
          knownSources.indexOf(remembered) >= 0) source = remembered;
      sessionStorage.setItem('birth_traffic_source', source);
    } catch (_) {}
    queue('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    queue('consent', 'update', { analytics_storage: 'granted' });
    queue('js', new Date());
    queue('config', measurementId, {
      send_page_view: false,
      page_location: pageLocation,
      page_referrer: pageReferrer,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_prefix: 'birth_public'
    });
    var tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
    document.head.appendChild(tag);
    queue('event', 'page_view', { send_to: measurementId, page_location: pageLocation, page_referrer: pageReferrer, traffic_source: source, service: pageService() });
  }

  window.birthTrack = function (event, service) {
    if (choice !== 'accepted' || !loaded || !Object.prototype.hasOwnProperty.call(events, event)) return;
    queue('event', events[event], {
      send_to: measurementId,
      service: validService(service),
      page_location: pageLocation,
      page_referrer: pageReferrer,
      traffic_source: source
    });
  };

  var panel = document.createElement('aside');
  panel.className = 'birth-analytics';
  panel.setAttribute('aria-labelledby', 'birth-analytics-title');
  panel.hidden = choice === 'accepted' || choice === 'declined';
  var heading = document.createElement('p');
  heading.id = 'birth-analytics-title';
  heading.textContent = 'Estadísticas de la web';
  var notice = document.createElement('p');
  notice.textContent = 'Con tu permiso, usamos Google Analytics para medir visitas y clics de contacto. No enviamos el contenido de los formularios.';
  var actions = document.createElement('div');
  function button(label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    return b;
  }
  var accept = button('Permitir');
  var reject = button('Rechazar');
  var preferences = button('Preferencias de medición');
  preferences.className = 'birth-analytics-options';
  preferences.setAttribute('aria-controls', 'birth-analytics-panel');
  preferences.setAttribute('aria-expanded', String(!panel.hidden));
  panel.id = 'birth-analytics-panel';
  actions.append(accept, reject);
  panel.append(heading, notice, actions);
  document.body.appendChild(panel);
  var footer = document.querySelector('footer');
  if (footer) footer.appendChild(preferences);

  preferences.addEventListener('click', function () {
    panel.hidden = !panel.hidden;
    preferences.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) accept.focus();
  });
  function setChoice(value) {
    choice = value;
    try { localStorage.setItem(preferenceKey, value); } catch (_) {}
    if (value === 'accepted') activate();
    else {
      window[disableKey] = true;
      if (loaded) queue('consent', 'update', { analytics_storage: 'denied' });
    }
    panel.hidden = true;
    preferences.setAttribute('aria-expanded', 'false');
    if (footer && [accept, reject].indexOf(document.activeElement) >= 0) preferences.focus({ preventScroll: true });
  }
  accept.addEventListener('click', function () { setChoice('accepted'); });
  reject.addEventListener('click', function () { setChoice('declined'); });
  if (choice === 'accepted') activate();

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a) return;
    var url;
    try { url = new URL(a.href, location.href); } catch (_) { return; }
    var service = a.dataset.service || url.searchParams.get('servicio') || pageService();
    if (url.hostname === 'wa.me' && url.pathname === '/56977247545') window.birthTrack('whatsapp_click', service);
    else if ((url.origin === location.origin && url.searchParams.get('contacto') === 'correo') || url.protocol === 'mailto:') window.birthTrack('email_quote_click', service);
    else if (url.protocol === 'tel:' && url.pathname.replace(/[^0-9]/g, '') === '56977247545') window.birthTrack('phone_click', service);
    else if ((domain(url.hostname, 'google.com') && url.pathname.startsWith('/maps')) || domain(url.hostname, 'maps.app.goo.gl')) window.birthTrack('directions_click', service);
  });

  var form = document.getElementById('visita-form');
  if (form) {
    var started = false;
    form.addEventListener('focusin', function () {
      if (started || choice !== 'accepted') return;
      started = true;
      var type = document.getElementById('v-tipo');
      window.birthTrack('quote_start', type && type.value);
    });
  }
})();
