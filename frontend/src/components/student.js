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

  Components.StudentDashboard = {
    components: shared,
    setup() {
      const dashboard = Vue.ref({}); const loading = Vue.ref(true); const error = Vue.ref('');
      const data = Vue.computed(() => Utils.unwrap(dashboard.value) || {});
      const metrics = Vue.computed(() => data.value.counts || data.value);
      const interviews = Vue.computed(() => Utils.list(data.value, 'upcoming_interviews'));
      const applications = Vue.computed(() => Utils.list(data.value, 'recent_applications'));
      async function load() { loading.value = true; error.value = ''; try { dashboard.value = await Api.get('/api/student/dashboard') || {}; } catch (err) { error.value = err.message; } finally { loading.value = false; } }
      Vue.onMounted(load);
      return { dashboard, data, metrics, interviews, applications, loading, error, load, Utils };
    },
    template: `
      <section><page-header eyebrow="Student workspace" title="Your placement journey" description="Find eligible opportunities and stay current on every application."><router-link class="btn btn-primary" to="/student/drives">Explore drives</router-link></page-header><api-alert :message="error" @close="error = ''"></api-alert><loading-block v-if="loading"></loading-block><template v-else>
        <div class="profile-strip"><div><span>Placement status</span><status-badge :status="data.placement_status || (data.profile && data.profile.placement_status) || 'unplaced'"></status-badge></div><div><span>Academic profile</span><strong>{{ data.branch || (data.profile && data.profile.branch) || '--' }} / CGPA {{ data.cgpa ?? (data.profile && data.profile.cgpa) ?? '--' }}</strong></div><router-link to="/student/profile">Update profile</router-link></div>
        <div class="metric-grid"><metric-card label="Applications" :value="metrics.applications"></metric-card><metric-card label="Eligible drives" :value="metrics.eligible_drives"></metric-card><metric-card label="Shortlisted" :value="metrics.shortlisted"></metric-card><metric-card label="Selections" :value="metrics.selected ?? metrics.selections"></metric-card></div>
        <div class="content-grid mt-4"><article class="panel"><div class="panel-heading"><div><p class="eyebrow">Schedule</p><h2>Upcoming interviews</h2></div><router-link to="/student/applications">Application details</router-link></div><empty-state v-if="!interviews.length" title="No interviews scheduled" text="Interview details will appear after you are shortlisted."></empty-state><div v-else class="compact-list"><router-link v-for="application in interviews.slice(0, 4)" :key="application.id" to="/student/applications"><div><strong>{{ application.drive && application.drive.job_title }}</strong><small>{{ application.drive && application.drive.company && application.drive.company.company_name }}</small></div><div><strong>{{ Utils.dateTime(application.interview_datetime) }}</strong><span>View details</span></div></router-link></div></article>
        <article class="panel"><div class="panel-heading"><div><p class="eyebrow">Activity</p><h2>Recent applications</h2></div><router-link to="/student/applications">View history</router-link></div><empty-state v-if="!applications.length" title="No applications yet"></empty-state><div v-else class="compact-list"><router-link v-for="application in applications.slice(0, 4)" :key="application.id" to="/student/applications"><div><strong>{{ application.job_title || (application.drive && application.drive.job_title) }}</strong><small>{{ application.company_name || (application.company && application.company.company_name) || (application.drive && application.drive.company && application.drive.company.company_name) }}</small></div><status-badge :status="application.status"></status-badge></router-link></div></article></div>
      </template></section>`
  };

  Components.StudentProfile = {
    components: shared,
    setup() {
      const form = Vue.reactive({ full_name: '', email: '', roll_number: '', branch: '', cgpa: '', graduation_year: '', phone: '' });
      const meta = Vue.ref({}); const loading = Vue.ref(true); const saving = Vue.ref(false); const uploading = Vue.ref(false);
      const error = Vue.ref(''); const success = Vue.ref(''); const resume = Vue.ref(null);
      async function load() {
        loading.value = true; error.value = '';
        try { const profile = Utils.profile(await Api.get('/api/student/profile'), 'student'); Object.keys(form).forEach(key => { form[key] = profile[key] ?? (profile.user && profile.user[key]) ?? ''; }); meta.value = profile; }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      async function save(event) {
        error.value = ''; success.value = ''; if (!Utils.validate(event.currentTarget)) return; saving.value = true;
        try { await Api.put('/api/student/profile', { ...form, cgpa: Number(form.cgpa), graduation_year: Number(form.graduation_year) }); success.value = 'Student profile saved.'; await load(); }
        catch (err) { error.value = err.message; } finally { saving.value = false; }
      }
      function selectResume(event) { resume.value = event.target.files[0] || null; }
      async function upload(event) {
        error.value = ''; success.value = ''; const element = event.currentTarget;
        if (!resume.value) element.querySelector('#resume-file').setCustomValidity('Choose a resume file'); else element.querySelector('#resume-file').setCustomValidity('');
        if (!Utils.validate(element)) return;
        const allowed = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
        if (resume.value.size > 5 * 1024 * 1024) { error.value = 'Resume must be 5 MB or smaller.'; return; }
        if (resume.value.type && !allowed.includes(resume.value.type)) { error.value = 'Resume must be a PDF, DOC, or DOCX file.'; return; }
        uploading.value = true; const body = new FormData(); body.append('resume', resume.value);
        try { await Api.post('/api/student/resume', body); success.value = 'Resume uploaded successfully.'; resume.value = null; element.reset(); await load(); }
        catch (err) { error.value = err.message; } finally { uploading.value = false; }
      }
      Vue.onMounted(load);
      return { form, meta, resume, loading, saving, uploading, error, success, save, selectResume, upload };
    },
    template: `
      <section><page-header eyebrow="Student workspace" title="Academic profile" description="Eligibility checks use these details, so keep them accurate."></page-header><api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert><loading-block v-if="loading"></loading-block><template v-else>
        <div class="form-panel"><div class="profile-status"><span>Placement status</span><status-badge :status="meta.placement_status"></status-badge></div><form novalidate @submit.prevent="save"><div class="row g-3">
          <div class="col-md-6"><label class="form-label" for="student-profile-name">Full name</label><input id="student-profile-name" v-model.trim="form.full_name" class="form-control" required minlength="2"><div class="invalid-feedback">Enter your full name.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-profile-email">Email</label><input id="student-profile-email" v-model.trim="form.email" class="form-control" type="email" required><div class="invalid-feedback">Enter a valid email.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-profile-roll">Roll number</label><input id="student-profile-roll" v-model.trim="form.roll_number" class="form-control" required><div class="invalid-feedback">Roll number is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-profile-branch">Branch</label><input id="student-profile-branch" v-model.trim="form.branch" class="form-control" required><div class="invalid-feedback">Branch is required.</div></div>
          <div class="col-md-4"><label class="form-label" for="student-profile-cgpa">CGPA</label><input id="student-profile-cgpa" v-model="form.cgpa" class="form-control" type="number" min="0" max="10" step="0.01" required><div class="invalid-feedback">CGPA must be from 0 to 10.</div></div>
          <div class="col-md-4"><label class="form-label" for="student-profile-year">Graduation year</label><input id="student-profile-year" v-model="form.graduation_year" class="form-control" type="number" min="2020" max="2100" required><div class="invalid-feedback">Enter a valid year.</div></div>
          <div class="col-md-4"><label class="form-label" for="student-profile-phone">Phone</label><input id="student-profile-phone" v-model.trim="form.phone" class="form-control" type="tel" pattern="[0-9+() -]{7,20}" required><div class="invalid-feedback">Enter a valid phone number.</div></div>
          <div class="col-12 mt-4"><button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Saving...' : 'Save profile' }}</button></div>
        </div></form></div>
        <div class="form-panel mt-4"><div class="panel-heading"><div><p class="eyebrow">Resume</p><h2>Upload your latest resume</h2><p class="mb-0 text-secondary">PDF, DOC, or DOCX. Maximum 5 MB.</p></div><status-badge :status="meta.resume_path ? 'uploaded' : 'not uploaded'"></status-badge></div><form novalidate @submit.prevent="upload"><div class="resume-upload"><div><label class="form-label" for="resume-file">Resume file</label><input id="resume-file" class="form-control" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required @change="selectResume"><div class="invalid-feedback">Choose a supported resume file.</div></div><button class="btn btn-primary" type="submit" :disabled="uploading">{{ uploading ? 'Uploading...' : 'Upload resume' }}</button></div></form></div>
      </template></section>`
  };

  Components.StudentDrives = {
    components: shared,
    setup() {
      const filters = Vue.reactive({ q: '', branch: '', min_package: '', eligible_only: true });
      const drives = Vue.ref([]); const loading = Vue.ref(false); const applying = Vue.ref(null); const error = Vue.ref(''); const success = Vue.ref('');
      async function load(event) {
        if (event && !Utils.validate(event.currentTarget)) return;
        loading.value = true; error.value = '';
        try { drives.value = Utils.list(await Api.get('/api/student/drives' + Utils.query({ ...filters, eligible_only: filters.eligible_only ? 'true' : 'false' })), 'drives'); }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      async function apply(drive) {
        if (!window.confirm(`Apply for ${drive.job_title}? Your current profile will be used for eligibility.`)) return;
        applying.value = drive.id; error.value = ''; success.value = '';
        try { await Api.post(`/api/student/drives/${drive.id}/apply`, {}); success.value = `Application submitted for ${drive.job_title}.`; drive.has_applied = true; drive.applied = true; }
        catch (err) { error.value = err.message; } finally { applying.value = null; }
      }
      Vue.onMounted(load);
      return { filters, drives, loading, applying, error, success, load, apply, Utils };
    },
    template: `
      <section><page-header eyebrow="Student workspace" title="Explore placement drives" description="Search approved opportunities and apply when your profile is eligible."></page-header><api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert>
        <form class="filter-bar" novalidate @submit.prevent="load"><div class="filter-grow"><label for="drive-search">Search</label><input id="drive-search" v-model.trim="filters.q" class="form-control" placeholder="Job, company, or location"></div><div><label for="drive-branch-search">Branch</label><input id="drive-branch-search" v-model.trim="filters.branch" class="form-control" placeholder="Any branch"></div><div><label for="drive-package-search">Minimum package</label><input id="drive-package-search" v-model="filters.min_package" class="form-control" type="number" min="0" step="0.1" placeholder="LPA"><div class="invalid-feedback">Package cannot be negative.</div></div><label class="form-check filter-check"><input v-model="filters.eligible_only" class="form-check-input" type="checkbox"><span class="form-check-label">Eligible only</span></label><button class="btn btn-primary" type="submit">Search</button></form>
        <loading-block v-if="loading"></loading-block><empty-state v-else-if="!drives.length" title="No drives match" text="Try changing your search or eligibility filter."></empty-state><div v-else class="opportunity-grid"><article v-for="drive in drives" :key="drive.id" class="opportunity-card"><div class="drive-title"><div><p class="eyebrow">{{ drive.company_name || (drive.company && drive.company.company_name) }}</p><h2>{{ drive.job_title }}</h2></div><status-badge :status="filters.eligible_only ? 'eligible' : 'approved'"></status-badge></div><p>{{ drive.job_description }}</p><div class="drive-facts"><span>{{ drive.location }}</span><span><strong>{{ drive.package_lpa }} LPA</strong></span><span>CGPA {{ drive.min_cgpa }}+</span><span>Class of {{ drive.eligible_year }}</span></div><p class="eligibility-line">Branches: {{ Array.isArray(drive.eligible_branches) ? drive.eligible_branches.join(', ') : drive.eligible_branches }}</p><div class="opportunity-footer"><span>Apply by <strong>{{ Utils.date(drive.application_deadline) }}</strong></span><button class="btn btn-primary" :disabled="applying === drive.id || drive.has_applied || drive.applied" @click="apply(drive)">{{ drive.has_applied || drive.applied ? 'Applied' : (applying === drive.id ? 'Applying...' : 'Apply now') }}</button></div><p v-if="drive.eligibility_reason || drive.ineligibility_reason" class="form-error mt-2">{{ drive.eligibility_reason || drive.ineligibility_reason }}</p></article></div>
      </section>`
  };

  Components.StudentApplications = {
    components: shared,
    setup() {
      const applications = Vue.ref([]); const loading = Vue.ref(true); const exporting = Vue.ref(false); const task = Vue.ref(null); const downloadUrl = Vue.ref('');
      const error = Vue.ref(''); const success = Vue.ref(''); let pollTimer;
      async function load() { loading.value = true; error.value = ''; try { applications.value = Utils.list(await Api.get('/api/student/applications'), 'applications'); } catch (err) { error.value = err.message; } finally { loading.value = false; } }
      async function startExport() {
        exporting.value = true; error.value = ''; success.value = ''; downloadUrl.value = '';
        try { const response = await Api.post('/api/student/export', {}); task.value = response.task_id || (response.data && response.data.task_id) || response.id; if (!task.value) throw new Error('The export service did not return a task id.'); localStorage.setItem('ppa_export_task_id', task.value); success.value = 'Export started. The CSV will be emailed to your registered address.'; schedulePoll(); }
        catch (err) { exporting.value = false; error.value = err.message; }
      }
      function schedulePoll() { clearTimeout(pollTimer); pollTimer = setTimeout(poll, 2000); }
      async function poll() {
        try {
          const response = await Api.get(`/api/student/export/${task.value}`); const state = String(response.status || response.state || (response.data && response.data.status) || '').toLowerCase();
          if (['success', 'completed', 'complete', 'ready', 'finished'].includes(state)) {
            const result = response.result || response.data || {}; downloadUrl.value = response.download_url || response.download_link || response.url || (typeof result === 'string' ? result : result.download_url || result.download_link || result.url);
            if (!downloadUrl.value) downloadUrl.value = `/api/student/export/${task.value}?download=true`;
            exporting.value = false; localStorage.removeItem('ppa_export_task_id'); success.value = 'Your CSV was sent to your registered email as an attachment.';
          } else if (['failure', 'failed', 'error', 'revoked'].includes(state)) {
            exporting.value = false; localStorage.removeItem('ppa_export_task_id'); error.value = response.error || response.message || 'The export could not be completed.';
          } else schedulePoll();
        } catch (err) { exporting.value = false; error.value = err.message; }
      }
      async function download() { error.value = ''; try { await Api.download(downloadUrl.value, 'application-history.csv'); } catch (err) { error.value = err.message; } }
      Vue.onMounted(() => { load(); const savedTask = localStorage.getItem('ppa_export_task_id'); if (savedTask) { task.value = savedTask; exporting.value = true; success.value = 'Checking your email export status...'; schedulePoll(); } }); Vue.onBeforeUnmount(() => clearTimeout(pollTimer));
      return { applications, loading, exporting, task, downloadUrl, error, success, load, startExport, download, Utils };
    },
    template: `
      <section><page-header eyebrow="Student workspace" title="Application history" description="Track every outcome and receive your permanent history by email."><button v-if="downloadUrl" class="btn btn-outline-primary" @click="download">Download another copy</button><button v-else class="btn btn-outline-primary" :disabled="exporting" @click="startExport"><span v-if="exporting" class="spinner-border spinner-border-sm me-2"></span>{{ exporting ? 'Preparing email...' : 'Email CSV export' }}</button></page-header>
        <api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert><div v-if="exporting" class="export-progress" role="status"><span class="spinner-border spinner-border-sm"></span><div><strong>Preparing your CSV attachment</strong><p>You can leave this page. Export status will resume when you return.</p></div></div><loading-block v-if="loading"></loading-block><empty-state v-else-if="!applications.length" title="No applications yet" text="Explore approved drives to begin your placement journey."><router-link class="btn btn-primary mt-2" to="/student/drives">Explore drives</router-link></empty-state>
        <div v-else class="application-timeline"><article v-for="application in applications" :key="application.id" class="application-card"><div class="application-marker"></div><div class="application-content"><div class="drive-title"><div><p class="eyebrow">{{ application.company_name || (application.company && application.company.company_name) || (application.drive && application.drive.company && application.drive.company.company_name) }}</p><h2>{{ application.job_title || application.drive_title || (application.drive && application.drive.job_title) }}</h2></div><status-badge :status="application.status"></status-badge></div><div class="application-meta"><span>Applied {{ Utils.date(application.application_date) }}</span><span>Updated {{ Utils.date(application.last_updated) }}</span><span v-if="application.interview_datetime">Interview {{ Utils.dateTime(application.interview_datetime) }}</span></div><p v-if="application.remarks" class="remarks"><strong>Recruiter remarks:</strong> {{ application.remarks }}</p></div></article></div>
      </section>`
  };
})();
