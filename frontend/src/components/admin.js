(function () {
  const { Api, Utils, Components } = window.PPA;
  const shared = {
    ApiAlert: Components.ApiAlert,
    LoadingBlock: Components.LoadingBlock,
    PageHeader: Components.PageHeader,
    MetricCard: Components.MetricCard,
    StatusBadge: Components.StatusBadge,
    EmptyState: Components.EmptyState
  };

  function counts(data) {
    return (data && (data.counts || data.data || data)) || {};
  }

  function chartPairs(value) {
    if (!value) return { labels: [], values: [] };
    if (Array.isArray(value.labels) && Array.isArray(value.data)) {
      return { labels: value.labels, values: value.data.map(Number) };
    }
    if (Array.isArray(value)) {
      return {
        labels: value.map(item => item.label || item.name || item.branch || item.status || item.month || 'Other'),
        values: value.map(item => Number(item.value ?? item.count ?? item.total ?? item.selections ?? 0))
      };
    }
    return { labels: Object.keys(value), values: Object.values(value).map(Number) };
  }

  Components.AdminDashboard = {
    components: shared,
    setup() {
      const dashboard = Vue.ref({});
      const stats = Vue.ref({});
      const loading = Vue.ref(true);
      const error = Vue.ref('');
      const chartElement = Vue.ref(null);
      let chart;
      const metrics = Vue.computed(() => counts(dashboard.value));

      async function load() {
        loading.value = true;
        error.value = '';
        try {
          const [dashboardResponse, statsResponse] = await Promise.all([
            Api.get('/api/admin/dashboard'), Api.get('/api/admin/stats')
          ]);
          dashboard.value = dashboardResponse || {};
          stats.value = Utils.unwrap(statsResponse) || {};
          loading.value = false;
          await Vue.nextTick();
          renderChart();
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
      }
      function renderChart() {
        if (!chartElement.value || !window.Chart) return;
        if (chart) chart.destroy();
        const source = stats.value.applications_by_status || stats.value.application_status || stats.value.status_counts || {
          applications: metrics.value.applications || 0,
          selections: metrics.value.selections || 0
        };
        const pairs = chartPairs(source);
        chart = new Chart(chartElement.value, {
          type: 'bar',
          data: { labels: pairs.labels, datasets: [{ label: 'Applications', data: pairs.values, backgroundColor: '#0f766e', borderRadius: 4 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } } }
        });
      }
      Vue.onMounted(load);
      Vue.onBeforeUnmount(() => { if (chart) chart.destroy(); });
      return { dashboard, metrics, loading, error, chartElement, load, Utils };
    },
    template: `
      <section>
        <page-header eyebrow="Administration" title="Placement overview" description="Review portal activity and move pending work forward."><button class="btn btn-outline-primary" @click="load">Refresh</button></page-header>
        <api-alert :message="error" @close="error = ''"></api-alert><loading-block v-if="loading"></loading-block>
        <template v-else>
          <div class="metric-grid">
            <metric-card label="Students" :value="metrics.students"></metric-card><metric-card label="Companies" :value="metrics.companies"></metric-card>
            <metric-card label="Placement drives" :value="metrics.drives"></metric-card><metric-card label="Applications" :value="metrics.applications"></metric-card>
            <metric-card label="Selections" :value="metrics.selections" note="Confirmed placements"></metric-card>
          </div>
          <div class="content-grid mt-4">
            <article class="panel chart-panel"><div class="panel-heading"><div><p class="eyebrow">Current pipeline</p><h2>Application outcomes</h2></div><router-link to="/admin/stats">Full statistics</router-link></div><div class="chart-wrap"><canvas ref="chartElement"></canvas></div></article>
            <aside class="panel action-panel"><p class="eyebrow">Review queue</p><h2>Admin tasks</h2><nav class="action-list">
              <router-link to="/admin/companies"><span>Company approvals</span><strong>{{ metrics.pending_companies ?? 'View' }}</strong></router-link>
              <router-link to="/admin/drives"><span>Drive approvals</span><strong>{{ metrics.pending_drives ?? 'View' }}</strong></router-link>
              <router-link to="/admin/applications"><span>All applications</span><strong>{{ metrics.applications ?? 'View' }}</strong></router-link>
            </nav></aside>
          </div>
        </template>
      </section>`
  };

  Components.AdminCompanies = {
    components: shared,
    setup() {
      const filters = Vue.reactive({ q: '', status: '' });
      const companies = Vue.ref([]);
      const loading = Vue.ref(false);
      const actionId = Vue.ref(null);
      const error = Vue.ref('');
      const success = Vue.ref('');
      const rejecting = Vue.ref(null);
      const rejectionReason = Vue.ref('');
      async function load(event) {
        if (event && !Utils.validate(event.currentTarget)) return;
        loading.value = true; error.value = '';
        try { companies.value = Utils.list(await Api.get('/api/admin/companies' + Utils.query(filters)), 'companies'); }
        catch (err) { error.value = err.message; }
        finally { loading.value = false; }
      }
      async function approve(company) {
        actionId.value = company.id; error.value = ''; success.value = '';
        try { await Api.put(`/api/admin/companies/${company.id}/approve`, {}); success.value = `${Utils.field(company, 'company_name')} approved.`; await load(); }
        catch (err) { error.value = err.message; }
        finally { actionId.value = null; }
      }
      function startReject(company) { rejecting.value = company; rejectionReason.value = ''; }
      async function reject(event) {
        if (!Utils.validate(event.currentTarget)) return;
        actionId.value = rejecting.value.id; error.value = ''; success.value = '';
        try {
          await Api.put(`/api/admin/companies/${rejecting.value.id}/reject`, { rejection_reason: rejectionReason.value, reason: rejectionReason.value });
          success.value = `${Utils.field(rejecting.value, 'company_name')} rejected.`; rejecting.value = null; await load();
        } catch (err) { error.value = err.message; }
        finally { actionId.value = null; }
      }
      async function toggle(company) {
        actionId.value = company.id; error.value = '';
        try { await Api.put(`/api/admin/users/${Utils.userId(company)}/toggle-active`, {}); success.value = 'Account access updated.'; await load(); }
        catch (err) { error.value = err.message; }
        finally { actionId.value = null; }
      }
      async function blacklist(company) {
        const currentlyBlacklisted = Utils.field(company, 'is_blacklisted', false);
        if (!window.confirm(`${currentlyBlacklisted ? 'Remove' : 'Add'} ${Utils.field(company, 'company_name')} ${currentlyBlacklisted ? 'from' : 'to'} the blacklist?`)) return;
        actionId.value = company.id; error.value = ''; success.value = '';
        try { await Api.put(`/api/admin/users/${Utils.userId(company)}/blacklist`, {}); success.value = 'Company blacklist status updated.'; await load(); }
        catch (err) { error.value = err.message; }
        finally { actionId.value = null; }
      }
      Vue.onMounted(load);
      return { filters, companies, loading, actionId, error, success, rejecting, rejectionReason, load, approve, startReject, reject, toggle, blacklist, Utils };
    },
    template: `
      <section><page-header eyebrow="Administration" title="Companies" description="Search, approve, reject, and control recruiter access."></page-header>
        <api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert>
        <form class="filter-bar" novalidate @submit.prevent="load"><div class="filter-grow"><label for="company-search">Search companies</label><input id="company-search" v-model.trim="filters.q" class="form-control" placeholder="Name, email, or industry"></div><div><label for="company-status">Approval status</label><select id="company-status" v-model="filters.status" class="form-select"><option value="">All statuses</option><option>pending</option><option>approved</option><option>rejected</option></select></div><button class="btn btn-primary" type="submit">Search</button></form>
        <div v-if="rejecting" class="panel inline-action"><form novalidate @submit.prevent="reject"><h2>Reject {{ Utils.field(rejecting, 'company_name') }}</h2><label class="form-label" for="company-reason">Reason shared with the company</label><textarea id="company-reason" v-model.trim="rejectionReason" class="form-control" minlength="5" rows="2" required></textarea><div class="invalid-feedback">Provide a meaningful reason.</div><div class="d-flex gap-2 mt-3"><button class="btn btn-danger" type="submit">Confirm rejection</button><button class="btn btn-light" type="button" @click="rejecting = null">Cancel</button></div></form></div>
        <loading-block v-if="loading"></loading-block><empty-state v-else-if="!companies.length" title="No companies found" text="Try changing the status or search term."></empty-state>
        <div v-else class="table-responsive data-table"><table class="table align-middle"><thead><tr><th>Company</th><th>Contact</th><th>Industry</th><th>Status</th><th>Access</th><th class="text-end">Actions</th></tr></thead><tbody><tr v-for="company in companies" :key="company.id"><td><strong>{{ Utils.field(company, 'company_name') }}</strong><small>{{ Utils.field(company, 'website') }}</small></td><td>{{ Utils.field(company, 'hr_contact_name') }}<small>{{ Utils.field(company, 'email') }}</small></td><td>{{ Utils.field(company, 'industry') }}</td><td><status-badge :status="company.approval_status"></status-badge><small v-if="company.rejection_reason">{{ company.rejection_reason }}</small></td><td><status-badge v-if="Utils.field(company, 'is_blacklisted', false)" status="blacklisted"></status-badge><status-badge v-else :status="Utils.field(company, 'is_active', true) ? 'active' : 'inactive'"></status-badge></td><td><div class="table-actions"><button v-if="company.approval_status !== 'approved'" class="btn btn-sm btn-primary" :disabled="actionId === company.id" @click="approve(company)">Approve</button><button v-if="company.approval_status !== 'rejected'" class="btn btn-sm btn-outline-danger" @click="startReject(company)">Reject</button><button class="btn btn-sm btn-outline-secondary" :disabled="actionId === company.id" @click="toggle(company)">{{ Utils.field(company, 'is_active', true) ? 'Deactivate' : 'Activate' }}</button><button class="btn btn-sm btn-outline-danger" :disabled="actionId === company.id" @click="blacklist(company)">{{ Utils.field(company, 'is_blacklisted', false) ? 'Unblacklist' : 'Blacklist' }}</button></div></td></tr></tbody></table></div>
      </section>`
  };

  Components.AdminStudents = {
    components: shared,
    setup() {
      const filters = Vue.reactive({ q: '', branch: '', status: '' });
      const students = Vue.ref([]); const loading = Vue.ref(false); const actionId = Vue.ref(null);
      const error = Vue.ref(''); const success = Vue.ref('');
      async function load(event) {
        if (event && !Utils.validate(event.currentTarget)) return;
        loading.value = true; error.value = '';
        try { students.value = Utils.list(await Api.get('/api/admin/students' + Utils.query(filters)), 'students'); }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      async function userAction(student, action) {
        const verb = action === 'blacklist' ? (Utils.field(student, 'is_blacklisted', false) ? 'change blacklist status for' : 'blacklist') : 'change access for';
        if (!window.confirm(`Are you sure you want to ${verb} ${Utils.field(student, 'full_name')}?`)) return;
        actionId.value = student.id; error.value = ''; success.value = '';
        try { await Api.put(`/api/admin/users/${Utils.userId(student)}/${action === 'blacklist' ? 'blacklist' : 'toggle-active'}`, {}); success.value = 'Student account updated.'; await load(); }
        catch (err) { error.value = err.message; } finally { actionId.value = null; }
      }
      Vue.onMounted(load);
      return { filters, students, loading, actionId, error, success, load, userAction, Utils };
    },
    template: `
      <section><page-header eyebrow="Administration" title="Students" description="Find students by academic profile and manage account access."></page-header>
        <api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert>
        <form class="filter-bar" novalidate @submit.prevent="load"><div class="filter-grow"><label for="student-search">Search</label><input id="student-search" v-model.trim="filters.q" class="form-control" placeholder="Name, roll number, or email"></div><div><label for="student-branch-filter">Branch</label><input id="student-branch-filter" v-model.trim="filters.branch" class="form-control" placeholder="All branches"></div><div><label for="placement-filter">Placement</label><select id="placement-filter" v-model="filters.status" class="form-select"><option value="">All</option><option value="unplaced">Unplaced</option><option value="placed">Placed</option></select></div><button class="btn btn-primary" type="submit">Search</button></form>
        <loading-block v-if="loading"></loading-block><empty-state v-else-if="!students.length" title="No students found" text="Try broadening your filters."></empty-state>
        <div v-else class="table-responsive data-table"><table class="table align-middle"><thead><tr><th>Student</th><th>Academic profile</th><th>Placement</th><th>Account</th><th class="text-end">Actions</th></tr></thead><tbody><tr v-for="student in students" :key="student.id"><td><strong>{{ Utils.field(student, 'full_name') }}</strong><small>{{ Utils.field(student, 'roll_number') }} / {{ Utils.field(student, 'email') }}</small></td><td>{{ Utils.field(student, 'branch') }}<small>CGPA {{ Utils.field(student, 'cgpa') }} / {{ Utils.field(student, 'graduation_year') }}</small></td><td><status-badge :status="student.placement_status"></status-badge></td><td><status-badge v-if="Utils.field(student, 'is_blacklisted', false)" status="blacklisted"></status-badge><status-badge v-else :status="Utils.field(student, 'is_active', true) ? 'active' : 'inactive'"></status-badge></td><td><div class="table-actions"><button class="btn btn-sm btn-outline-secondary" :disabled="actionId === student.id" @click="userAction(student, 'toggle')">{{ Utils.field(student, 'is_active', true) ? 'Deactivate' : 'Activate' }}</button><button class="btn btn-sm btn-outline-danger" :disabled="actionId === student.id" @click="userAction(student, 'blacklist')">{{ Utils.field(student, 'is_blacklisted', false) ? 'Unblacklist' : 'Blacklist' }}</button></div></td></tr></tbody></table></div>
      </section>`
  };

  Components.AdminDrives = {
    components: shared,
    setup() {
      const status = Vue.ref(''); const drives = Vue.ref([]); const loading = Vue.ref(false); const actionId = Vue.ref(null);
      const error = Vue.ref(''); const success = Vue.ref(''); const rejecting = Vue.ref(null); const reason = Vue.ref('');
      async function load() { loading.value = true; error.value = ''; try { drives.value = Utils.list(await Api.get('/api/admin/drives' + Utils.query({ status: status.value })), 'drives'); } catch (err) { error.value = err.message; } finally { loading.value = false; } }
      async function approve(drive) { actionId.value = drive.id; error.value = ''; try { await Api.put(`/api/admin/drives/${drive.id}/approve`, {}); success.value = 'Drive approved and now visible to eligible students.'; await load(); } catch (err) { error.value = err.message; } finally { actionId.value = null; } }
      async function reject(event) { if (!Utils.validate(event.currentTarget)) return; actionId.value = rejecting.value.id; try { await Api.put(`/api/admin/drives/${rejecting.value.id}/reject`, { rejection_reason: reason.value, reason: reason.value }); success.value = 'Drive rejected.'; rejecting.value = null; await load(); } catch (err) { error.value = err.message; } finally { actionId.value = null; } }
      function startReject(drive) { rejecting.value = drive; reason.value = ''; }
      Vue.onMounted(load);
      return { status, drives, loading, actionId, error, success, rejecting, reason, load, approve, reject, startReject, Utils };
    },
    template: `
      <section><page-header eyebrow="Administration" title="Placement drives" description="Review every opportunity before it reaches students."></page-header>
        <api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert>
        <form class="filter-bar compact" novalidate @submit.prevent="load"><div><label for="drive-status">Drive status</label><select id="drive-status" v-model="status" class="form-select"><option value="">All statuses</option><option>pending</option><option>approved</option><option>rejected</option><option>closed</option></select></div><button class="btn btn-primary" type="submit">Filter</button></form>
        <div v-if="rejecting" class="panel inline-action"><form novalidate @submit.prevent="reject"><h2>Reject {{ rejecting.job_title }}</h2><label class="form-label" for="drive-reason">Rejection reason</label><textarea id="drive-reason" v-model.trim="reason" class="form-control" minlength="5" rows="2" required></textarea><div class="invalid-feedback">Provide a meaningful reason.</div><div class="d-flex gap-2 mt-3"><button class="btn btn-danger" type="submit">Confirm rejection</button><button class="btn btn-light" type="button" @click="rejecting = null">Cancel</button></div></form></div>
        <loading-block v-if="loading"></loading-block><empty-state v-else-if="!drives.length" title="No drives found"></empty-state>
        <div v-else class="card-list"><article v-for="drive in drives" :key="drive.id" class="drive-card"><div class="drive-main"><div class="drive-title"><div><p class="eyebrow">{{ drive.company_name || (drive.company && drive.company.company_name) || 'Company' }}</p><h2>{{ drive.job_title }}</h2></div><status-badge :status="drive.status"></status-badge></div><p>{{ drive.job_description }}</p><div class="drive-facts"><span>{{ drive.location }}</span><span>{{ drive.package_lpa }} LPA</span><span>CGPA {{ drive.min_cgpa }}+</span><span>Deadline {{ Utils.date(drive.application_deadline) }}</span></div><small>Eligible: {{ Array.isArray(drive.eligible_branches) ? drive.eligible_branches.join(', ') : drive.eligible_branches }} / Class of {{ drive.eligible_year }}</small></div><div class="drive-actions"><button v-if="drive.status !== 'approved'" class="btn btn-sm btn-primary" :disabled="actionId === drive.id" @click="approve(drive)">Approve</button><button v-if="drive.status !== 'rejected' && drive.status !== 'closed'" class="btn btn-sm btn-outline-danger" @click="startReject(drive)">Reject</button></div></article></div>
      </section>`
  };

  Components.AdminApplications = {
    components: shared,
    setup() {
      const applications = Vue.ref([]); const loading = Vue.ref(true); const error = Vue.ref('');
      async function load() { loading.value = true; error.value = ''; try { applications.value = Utils.list(await Api.get('/api/admin/applications'), 'applications'); } catch (err) { error.value = err.message; } finally { loading.value = false; } }
      Vue.onMounted(load);
      return { applications, loading, error, load, Utils };
    },
    template: `
      <section><page-header eyebrow="Administration" title="Applications" description="A portal-wide record of student applications and outcomes."><button class="btn btn-outline-primary" @click="load">Refresh</button></page-header><api-alert :message="error" @close="error = ''"></api-alert><loading-block v-if="loading"></loading-block><empty-state v-else-if="!applications.length" title="No applications yet"></empty-state><div v-else class="table-responsive data-table"><table class="table align-middle"><thead><tr><th>Student</th><th>Opportunity</th><th>Applied</th><th>Status</th><th>Interview</th><th>Remarks</th></tr></thead><tbody><tr v-for="application in applications" :key="application.id"><td><strong>{{ application.student_name || (application.student && (application.student.full_name || application.student.name || (application.student.user && application.student.user.full_name))) || 'Student' }}</strong><small>{{ application.roll_number || (application.student && application.student.roll_number) }}</small></td><td><strong>{{ application.job_title || application.drive_title || (application.drive && application.drive.job_title) }}</strong><small>{{ application.company_name || (application.company && application.company.company_name) || (application.drive && application.drive.company && application.drive.company.company_name) }}</small></td><td>{{ Utils.date(application.application_date) }}</td><td><status-badge :status="application.status"></status-badge></td><td>{{ Utils.dateTime(application.interview_datetime) }}</td><td>{{ application.remarks || '--' }}</td></tr></tbody></table></div></section>`
  };

  Components.AdminStats = {
    components: shared,
    setup() {
      const stats = Vue.ref({}); const loading = Vue.ref(true); const error = Vue.ref('');
      const statusCanvas = Vue.ref(null); const branchCanvas = Vue.ref(null); let charts = [];
      const additionalSections = Vue.computed(() => [
        { title: 'Placement drives', source: stats.value.drive_status },
        { title: 'Company selections', source: stats.value.company_selections },
        { title: 'Monthly applications', source: stats.value.monthly_applications }
      ].map(section => {
        const pairs = chartPairs(section.source);
        return { title: section.title, rows: pairs.labels.map((label, index) => ({ label, value: pairs.values[index] })) };
      }).filter(section => section.rows.length));
      function draw(canvas, source, label, type) {
        if (!canvas || !window.Chart) return;
        const pairs = chartPairs(source);
        charts.push(new Chart(canvas, { type, data: { labels: pairs.labels, datasets: [{ label, data: pairs.values, backgroundColor: type === 'doughnut' ? ['#0f766e', '#5eead4', '#99f6e4', '#64748b', '#cbd5e1'] : '#0f766e', borderWidth: 0, borderRadius: type === 'bar' ? 4 : 0 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: type === 'bar' ? { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } } : {} } }));
      }
      async function load() {
        loading.value = true; error.value = '';
        try { stats.value = Utils.unwrap(await Api.get('/api/admin/stats')) || {}; loading.value = false; await Vue.nextTick(); charts.forEach(chart => chart.destroy()); charts = []; draw(statusCanvas.value, stats.value.applications_by_status || stats.value.application_status || stats.value.status_counts, 'Applications', 'doughnut'); draw(branchCanvas.value, stats.value.branch_wise_placements || stats.value.branch_placements || stats.value.placements_by_branch || stats.value.branch_stats, 'Placements', 'bar'); }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      Vue.onMounted(load); Vue.onBeforeUnmount(() => charts.forEach(chart => chart.destroy()));
      return { stats, loading, error, statusCanvas, branchCanvas, additionalSections, load };
    },
    template: `
      <section><page-header eyebrow="Administration" title="Placement statistics" description="Chart-ready outcomes across applications and academic branches."><button class="btn btn-outline-primary" @click="load">Refresh</button></page-header><api-alert :message="error" @close="error = ''"></api-alert><loading-block v-if="loading"></loading-block><template v-else><div class="stats-grid"><article class="panel chart-panel"><div class="panel-heading"><div><p class="eyebrow">Pipeline</p><h2>Applications by status</h2></div></div><div class="chart-wrap"><canvas ref="statusCanvas"></canvas></div></article><article class="panel chart-panel"><div class="panel-heading"><div><p class="eyebrow">Outcomes</p><h2>Branch-wise placements</h2></div></div><div class="chart-wrap"><canvas ref="branchCanvas"></canvas></div></article></div><section v-if="additionalSections.length" class="mt-4"><div class="section-heading"><div><p class="eyebrow">Additional statistics</p><h2>More placement insights</h2></div></div><div class="summary-grid"><article v-for="section in additionalSections" :key="section.title" class="panel summary-panel"><h3>{{ section.title }}</h3><div class="summary-list"><div v-for="row in section.rows" :key="row.label"><span>{{ row.label }}</span><strong>{{ row.value }}</strong></div></div></article></div></section></template></section>`
  };
})();
