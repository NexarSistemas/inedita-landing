(() => {
  const login = document.querySelector('#login');
  const form = document.querySelector('#login-form');
  const credentials = document.querySelector('#credentials');
  const panel = document.querySelector('#panel');
  const status = document.querySelector('#status');
  const error = document.querySelector('#error');
  const retrySignout = document.querySelector('#retry-signout');
  const heading = document.querySelector('#section-title');
  const sections = new Map([
    ['clientas', ['Clientas', 'Administrá los registros y los permisos de contacto por correo electrónico y WhatsApp.']],
    ['inicio', ['Inicio', 'Consultá el estado de la landing y accedé a las tareas frecuentes.']],
    ['promociones', ['Promociones', 'Gestioná las publicaciones y su vigencia.']],
    ['campanas', ['Campañas y comunicaciones', 'Prepará borradores de correo y comunicaciones individuales por WhatsApp.']],
    ['instagram', ['Instagram', 'Gestioná las publicaciones de Instagram que aparecen en la landing.']],
    ['novedades', ['Novedades', 'Gestioná las novedades y su vigencia.']],
    ['productos', ['Productos destacados', 'Gestioná los productos que aparecen en la landing.']],
    ['portada', ['Portada', 'Gestioná las imágenes del carrusel.']],
    ['contenido', ['Contenido', 'Editá los textos de la landing y el enlace de Google Maps.']],
  ]);

  let client;
  const modules = new Map();
  const resetModules = () => modules.forEach((module) => module.reset());
  let userId;
  let hasSession = false;
  let authAction = false;
  let logoutPending = false;
  let revision = 0;
  let shortcut;
  for (const link of document.querySelectorAll('#dashboard [data-create]')) {
    link.addEventListener('click', (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      shortcut = link;
    });
  }

  function showNotice(element, message = '') {
    element.textContent = message;
    element.hidden = !message;
  }

  function showLogin(message = '') {
    panel.hidden = true;
    resetModules();
    shortcut = undefined;
    retrySignout.textContent = 'Cerrar sesión';
    retrySignout.hidden = !hasSession;
    login.hidden = false;
    credentials.disabled = false;
    showNotice(status);
    showNotice(error, message);
  }

  function renderSection() {
    const hash = window.location.hash.slice(1);
    const section = sections.has(hash) ? hash : 'inicio';
    const [title, detail] = sections.get(section);
    heading.textContent = title;
    let ready;
    modules.forEach((module, key) => {
      const result = module.setVisible(section === key);
      if (section === key) ready = result;
    });
    document.querySelector('#section-detail').textContent = detail;
    for (const link of panel.querySelectorAll('nav a')) {
      if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    return ready;
  }

  async function verifyAccess(focusHeading = false) {
    if (!hasSession || authAction || logoutPending) return;
    const check = ++revision;
    login.hidden = true;
    panel.hidden = true;
    showNotice(error);
    showNotice(status, 'Verificando permisos…');

    let result;
    try {
      result = await client.rpc('landing_admin_authorized')
        .abortSignal(AbortSignal.timeout(12000));
    } catch {
      // Un fallo de conexión nunca habilita el panel.
    }
    if (revision !== check) return;

    if (result?.error || typeof result?.data !== 'boolean') {
      showLogin('No pudimos verificar tus permisos. Volvé a ingresar para reintentar.');
      return;
    }
    if (!result.data) {
      await signOut('Esta cuenta no tiene acceso administrativo activo.');
      return;
    }

    showNotice(status);
    const ready = renderSection();
    const action = shortcut;
    shortcut = undefined;
    panel.hidden = false;
    if (focusHeading) heading.focus();
    if (action) {
      await ready;
      if (revision === check && !panel.hidden && location.hash === action.hash) {
        document.getElementById(action.dataset.create).click();
      }
    }
  }

  async function signOut(message = '') {
    if (authAction) return;
    authAction = true;
    logoutPending = true;
    ++revision;
    resetModules();
    panel.hidden = true;
    login.hidden = true;
    retrySignout.hidden = true;
    showNotice(error);
    showNotice(status, 'Cerrando sesión…');
    try {
      const result = await client.auth.signOut({ scope: 'local' });
      if (result.error) throw result.error;
      hasSession = false;
      userId = undefined;
      logoutPending = false;
      showLogin(message);
      document.querySelector('#email').focus();
    } catch {
      showNotice(status);
      showNotice(error, 'No pudimos confirmar el cierre de sesión. Volvé a intentarlo.');
      retrySignout.textContent = 'Reintentar cierre de sesión';
      retrySignout.hidden = false;
      retrySignout.focus();
    } finally {
      authAction = false;
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (authAction || credentials.disabled) return;
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    form.elements.password.value = '';
    authAction = true;
    ++revision;
    credentials.disabled = true;
    showNotice(error);
    showNotice(status, 'Iniciando sesión…');

    try {
      const { data, error: signInError } = await client.auth.signInWithPassword({ email, password });
      if (signInError || !data.session) {
        const rejected = ['invalid_credentials', 'email_not_confirmed', 'user_banned'].includes(signInError?.code);
        showLogin(rejected
          ? 'No pudimos iniciar sesión con esos datos. Revisá el correo y la contraseña.'
          : 'No pudimos iniciar sesión. Intentá nuevamente en unos minutos.');
        return;
      }
      hasSession = true;
      userId = data.session.user.id;
    } catch {
      showLogin('No pudimos conectar con el servicio de acceso. Intentá nuevamente.');
      return;
    } finally {
      authAction = false;
    }
    await verifyAccess(true);
  });

  document.querySelector('#signout').addEventListener('click', () => void signOut());
  retrySignout.addEventListener('click', () => void signOut());
  window.addEventListener('hashchange', () => {
    if (!panel.hidden) void verifyAccess(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !panel.hidden) void verifyAccess();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && !panel.hidden) void verifyAccess();
  });

  async function start() {
    try {
      const { supabaseUrl, supabasePublishableKey, adminAuthStorageKey } = await import('./config.js');
      client = window.supabase.createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          storageKey: adminAuthStorageKey,
          detectSessionInUrl: false,
        },
      });
      const [{ mountPromotions, mountProducts, mountNews, mountInstagram }, { mountContent }, { mountHero }, { mountCustomers }, { mountCampaigns }, { mountDashboard }] = await Promise.all([
        import('./admin-promotions.js'),
        import('./admin-content.js'),
        import('./admin-hero.js'),
        import('./admin-customers.js'),
        import('./admin-campaigns.js'),
        import('./admin-dashboard.js'),
      ]);
      modules.set('inicio', mountDashboard(client));
      modules.set('campanas', mountCampaigns(client, showNotice));
      modules.set('clientas', mountCustomers(client, showNotice));
      modules.set('promociones', mountPromotions(client, showNotice));
      modules.set('instagram', mountInstagram(client, showNotice));
      modules.set('novedades', mountNews(client, showNotice));
      modules.set('productos', mountProducts(client, showNotice));
      modules.set('portada', mountHero(client, showNotice));
      modules.set('contenido', mountContent(client, showNotice));
      client.auth.onAuthStateChange((event, session) => {
        if (authAction || logoutPending || !['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) return;
        const change = ++revision;
        if (session?.user.id !== userId) resetModules();
        userId = session?.user.id;
        hasSession = Boolean(session);
        panel.hidden = true;
        // Espera a que Auth libere su bloqueo antes de consultar la RPC.
        setTimeout(() => {
          if (change !== revision) return;
          if (hasSession) void verifyAccess();
          else showLogin();
        }, 0);
      });
    } catch {
      login.hidden = true;
      showNotice(status);
      showNotice(error, 'No pudimos cargar el servicio de acceso. Recargá la página para reintentar.');
    }
  }

  void start();
})();

