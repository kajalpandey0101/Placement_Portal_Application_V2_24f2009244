(function () {
  const { Api, Utils, Components } = window.PPA;
  const { createApp, reactive, ref, computed, provide, onMounted, onBeforeUnmount } = Vue;
  const { createRouter, createWebHistory } = VueRouter;

  function userFrom(response) {
    if (!response) return null;
    return response.user || (response.data && response.data.user) || response.data || response;
  }

  const session = reactive({
    user: null,
    initialized: false,
    pending: null,
    get authenticated() { return Boolean(this.user && Api.token()); },
    get role() { return this.user && String(this.user.role || (this.user.roles && this.user.roles[0]) || '').toLowerCase(); },
    async load(suppliedUser) {
      if (suppliedUser && suppliedUser.role) {
        this.user = userFrom(suppliedUser);
        this.initialized = true;
        return this.user;
      }
      if (!Api.token()) {
        this.user = null;
        this.initialized = true;
        return null;
      }
      if (this.pending) return this.pending;
      this.pending = Api.get('/api/me')
        .then(response => { this.user = userFrom(response); return this.user; })
        .catch(() => { Api.setToken(null); this.user = null; return null; })
        .finally(() => { this.initialized = true; this.pending = null; });
      return this.pending;
    },
    home() {
      return this.role ? `/${this.role}` : '/login';
    },
    clear() {
      Api.setToken(null);
      this.user = null;
      this.initialized = true;
    }
  });

  const routes = [
    { path: '/', redirect: () => session.authenticated ? session.home() : '/login' },
    { path: '/login', component: Components.LoginPage, meta: { guest: true } },
    { path: '/register/student', component: Components.StudentRegistration, meta: { guest: true } },
    { path: '/register/company', component: Components.CompanyRegistration, meta: { guest: true } },
    { path: '/admin', component: Components.AdminDashboard, meta: { role: 'admin' } },
    { path: '/admin/companies', component: Components.AdminCompanies, meta: { role: 'admin' } },
    { path: '/admin/students', component: Components.AdminStudents, meta: { role: 'admin' } },
    { path: '/admin/drives', component: Components.AdminDrives, meta: { role: 'admin' } },
    { path: '/admin/applications', component: Components.AdminApplications, meta: { role: 'admin' } },
    { path: '/admin/stats', component: Components.AdminStats, meta: { role: 'admin' } },
    { path: '/company', component: Components.CompanyDashboard, meta: { role: 'company' } },
    { path: '/company/profile', component: Components.CompanyProfile, meta: { role: 'company' } },
    { path: '/company/drives', component: Components.CompanyDrives, meta: { role: 'company' } },
    { path: '/company/drives/new', component: Components.CompanyDriveForm, meta: { role: 'company' } },
    { path: '/company/drives/:id/edit', component: Components.CompanyDriveForm, meta: { role: 'company' } },
    { path: '/company/drives/:id/applicants', component: Components.CompanyApplicants, meta: { role: 'company' } },
    { path: '/student', component: Components.StudentDashboard, meta: { role: 'student' } },
    { path: '/student/profile', component: Components.StudentProfile, meta: { role: 'student' } },
    { path: '/student/drives', component: Components.StudentDrives, meta: { role: 'student' } },
    { path: '/student/applications', component: Components.StudentApplications, meta: { role: 'student' } },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ];

  const router = createRouter({
    history: createWebHistory(),
    routes,
    scrollBehavior() { return { top: 0 }; }
  });

  router.beforeEach(async to => {
    if (!session.initialized) await session.load();
    if (to.meta.guest && session.authenticated) return session.home();
    if (to.meta.role && !session.authenticated) return { path: '/login', query: { redirect: to.fullPath } };
    if (to.meta.role && session.role !== to.meta.role) return session.home();
    return true;
  });

  const App = {
    setup() {
      provide('session', session);
      const route = VueRouter.useRoute();
      const sidebarCollapsed = ref(localStorage.getItem('ppa_sidebar_collapsed') === '1');
      const mobileSidebar = ref(false);
      const notificationOpen = ref(false);
      const notifications = ref([]);
      const unreadCount = ref(0);
      let notificationTimer;
      const links = computed(() => {
        if (session.role === 'admin') return [
          ['Overview', '/admin'], ['Companies', '/admin/companies'], ['Students', '/admin/students'], ['Drives', '/admin/drives'], ['Applications', '/admin/applications'], ['Statistics', '/admin/stats']
        ];
        if (session.role === 'company') return [
          ['Overview', '/company'], ['Drives', '/company/drives'], ['Profile', '/company/profile']
        ];
        if (session.role === 'student') return [
          ['Overview', '/student'], ['Find drives', '/student/drives'], ['Applications', '/student/applications'], ['Profile', '/student/profile']
        ];
        return [];
      });
      const displayName = computed(() => session.user && (session.user.full_name || session.user.company_name || session.user.email));
      const publicPage = computed(() => Boolean(route.meta.guest));
      const currentPage = computed(() => {
        const match = links.value.find(link => link[1] === route.path);
        return match ? match[0] : 'Workspace';
      });

      async function logout() {
        try { await Api.post('/api/logout', {}); } catch (_) { /* Local logout must still succeed. */ }
        session.clear();
        router.replace('/login');
      }
      function toggleSidebar() {
        if (window.innerWidth < 992) {
          mobileSidebar.value = !mobileSidebar.value;
          return;
        }
        sidebarCollapsed.value = !sidebarCollapsed.value;
        localStorage.setItem('ppa_sidebar_collapsed', sidebarCollapsed.value ? '1' : '0');
      }
      function closeSidebar() {
        mobileSidebar.value = false;
      }
      async function loadNotifications() {
        if (session.role !== 'student' || !session.authenticated) return;
        try {
          const response = await Api.get('/api/student/notifications');
          notifications.value = Utils.list(response, 'notifications');
          unreadCount.value = Number(response.unread_count || 0);
        } catch (_) { /* Navigation should remain usable if notification polling fails. */ }
      }
      async function toggleNotifications() {
        notificationOpen.value = !notificationOpen.value;
        if (notificationOpen.value) await loadNotifications();
      }
      async function openNotification(notification) {
        if (!notification.is_read) {
          try {
            await Api.put(`/api/student/notifications/${notification.id}/read`, {});
            notification.is_read = true;
            unreadCount.value = Math.max(0, unreadCount.value - 1);
          } catch (_) { /* The application page is still safe to open. */ }
        }
        notificationOpen.value = false;
        router.push('/student/applications');
      }
      async function markAllRead() {
        try {
          await Api.put('/api/student/notifications/read-all', {});
          notifications.value.forEach(notification => { notification.is_read = true; });
          unreadCount.value = 0;
        } catch (_) { /* The next poll will restore server state. */ }
      }
      function unauthorized() {
        session.clear();
        router.replace({ path: '/login', query: { expired: '1' } });
      }
      function handleResize() {
        if (window.innerWidth >= 992) mobileSidebar.value = false;
      }
      Vue.watch(() => route.fullPath, () => { closeSidebar(); notificationOpen.value = false; });
      Vue.watch(() => session.role, role => {
        if (role === 'student') loadNotifications();
        else { notifications.value = []; unreadCount.value = 0; notificationOpen.value = false; }
      });
      onMounted(() => {
        window.addEventListener('ppa:unauthorized', unauthorized);
        window.addEventListener('resize', handleResize);
        loadNotifications();
        notificationTimer = window.setInterval(loadNotifications, 30000);
      });
      onBeforeUnmount(() => {
        window.removeEventListener('ppa:unauthorized', unauthorized);
        window.removeEventListener('resize', handleResize);
        clearInterval(notificationTimer);
      });
      return { session, links, displayName, publicPage, currentPage, sidebarCollapsed, mobileSidebar, notificationOpen, notifications, unreadCount, logout, toggleSidebar, closeSidebar, toggleNotifications, openNotification, markAllRead, Utils };
    },
    template: `
      <div class="site-shell" :class="{ 'public-shell': publicPage }">
        <main v-if="!session.authenticated"><router-view></router-view></main>
        <div v-else class="portal-layout" :class="{ 'sidebar-collapsed': sidebarCollapsed }">
          <button v-if="mobileSidebar" class="sidebar-backdrop" aria-label="Close navigation" @click="closeSidebar"></button>
          <aside class="portal-sidebar" :class="{ 'is-open': mobileSidebar }" aria-label="Main navigation">
            <div class="sidebar-brand-row"><router-link class="sidebar-brand" :to="session.home()" @click="closeSidebar"><span class="brand-mark">PP</span><span class="nav-label">Placement Portal</span></router-link><button class="sidebar-collapse-button" type="button" :title="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'" @click="toggleSidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg></button></div>
            <nav class="sidebar-nav"><router-link v-for="link in links" :key="link[1]" :to="link[1]" :title="link[0]" @click="closeSidebar"><span class="nav-short">{{ link[0].slice(0, 1) }}</span><span class="nav-label">{{ link[0] }}</span></router-link></nav>
            <div class="sidebar-account"><div class="account-avatar">{{ (displayName || 'U').slice(0, 1).toUpperCase() }}</div><div class="account-copy nav-label"><strong>{{ displayName }}</strong><span>{{ session.role }}</span></div><button class="signout-button nav-label" type="button" @click="logout">Sign out</button></div>
          </aside>
          <div class="portal-workspace">
            <header class="portal-topbar"><div class="topbar-title"><button class="mobile-menu-button" type="button" aria-label="Open navigation" @click="toggleSidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg></button><div><span>{{ session.role }} workspace</span><strong>{{ currentPage }}</strong></div></div><div v-if="session.role === 'student'" class="notification-center"><button class="notification-button" type="button" :aria-expanded="notificationOpen" aria-label="Application notifications" @click="toggleNotifications"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"></path></svg><span v-if="unreadCount" class="notification-count">{{ unreadCount > 9 ? '9+' : unreadCount }}</span></button><div v-if="notificationOpen" class="notification-panel"><div class="notification-heading"><div><strong>Application updates</strong><span>{{ unreadCount }} unread</span></div><button v-if="unreadCount" type="button" @click="markAllRead">Mark all read</button></div><div v-if="!notifications.length" class="notification-empty">No application updates yet.</div><button v-for="notification in notifications.slice(0, 6)" :key="notification.id" class="notification-item" :class="{ unread: !notification.is_read }" type="button" @click="openNotification(notification)"><span class="notification-dot"></span><span><strong>{{ notification.title }}</strong><small>{{ notification.message }}</small><time>{{ Utils.dateTime(notification.created_at) }}</time></span></button></div></div></header>
            <main class="app-container page-content"><router-view></router-view></main>
            <footer class="portal-footer"><div class="app-container"><span>Placement Portal Application</span><span>Academic placement coordination</span></div></footer>
          </div>
        </div>
      </div>`
  };

  createApp(App).use(router).mount('#app');
})();
