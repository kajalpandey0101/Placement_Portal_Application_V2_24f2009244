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

  function dashboardDrives(data) {
    return Utils.list(data, 'drives').length ? Utils.list(data, 'drives') : Utils.list(data, 'recent_drives');
  }

  Components.CompanyDashboard = {
    components: shared,
    setup() {
      const dashboard = Vue.ref({}); const loading = Vue.ref(true); const error = Vue.ref('');
      const exporting = Vue.ref(false); const exportUrl = Vue.ref(''); const success = Vue.ref(''); let exportTimer;
      const data = Vue.computed(() => Utils.unwrap(dashboard.value) || {});
      const metrics = Vue.computed(() => data.value.counts || data.value);
      const drives = Vue.computed(() => dashboardDrives(data.value));
      const approved = Vue.computed(() => String(data.value.approval_status || (data.value.profile && data.value.profile.approval_status) || '').toLowerCase() === 'approved');
      async function load() { loading.value = true; error.value = ''; try { dashboard.value = await Api.get('/api/company/dashboard') || {}; } catch (err) { error.value = err.message; } finally { loading.value = false; } }
      async function startExport() {
        exporting.value = true; exportUrl.value = ''; error.value = ''; success.value = '';
        try { const response = await Api.post('/api/company/export', {}); localStorage.setItem('ppa_company_export_task_id', response.task_id); success.value = 'Preparing applicant CSV for email delivery.'; scheduleExportPoll(); }
        catch (err) { exporting.value = false; error.value = err.message; }
      }
      function scheduleExportPoll() { clearTimeout(exportTimer); exportTimer = setTimeout(pollExport, 2000); }
      async function pollExport() {
        const taskId = localStorage.getItem('ppa_company_export_task_id');
        if (!taskId) { exporting.value = false; return; }
        try {
          const response = await Api.get(`/api/company/export/${taskId}`); const state = String(response.status || '').toLowerCase();
          if (state === 'success') { exporting.value = false; exportUrl.value = response.download_url; localStorage.removeItem('ppa_company_export_task_id'); success.value = 'Applicant CSV sent to your registered email as an attachment.'; }
          else if (state === 'failure') { exporting.value = false; localStorage.removeItem('ppa_company_export_task_id'); error.value = response.error || 'Applicant export failed.'; }
          else scheduleExportPoll();
        } catch (err) { exporting.value = false; error.value = err.message; }
      }
      async function downloadExport() { try { await Api.download(exportUrl.value, 'company-applicants.csv'); } catch (err) { error.value = err.message; } }
      Vue.onMounted(() => { load(); if (localStorage.getItem('ppa_company_export_task_id')) { exporting.value = true; scheduleExportPoll(); } });
      Vue.onBeforeUnmount(() => clearTimeout(exportTimer));
      return { dashboard, data, metrics, drives, approved, loading, exporting, exportUrl, error, success, load, startExport, downloadExport, Utils };
    },
    template: `
      <section><page-header eyebrow="Company workspace" title="Recruitment overview" description="Manage approved opportunities and keep candidates moving."><button v-if="exportUrl" class="btn btn-outline-primary" @click="downloadExport">Download another copy</button><button class="btn btn-outline-primary" :disabled="exporting" @click="startExport"><span v-if="exporting" class="spinner-border spinner-border-sm me-2"></span>{{ exporting ? 'Preparing email...' : 'Email applicant CSV' }}</button><router-link v-if="approved" class="btn btn-primary" to="/company/drives/new">Create drive</router-link></page-header>
        <api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert><loading-block v-if="loading"></loading-block><template v-else>
          <div v-if="!approved" class="approval-notice"><div><p class="eyebrow">Account review</p><h2>Approval is required before creating a drive</h2><p>Your profile is currently <strong>{{ data.approval_status || (data.profile && data.profile.approval_status) || 'pending' }}</strong><span v-if="data.rejection_reason || (data.profile && data.profile.rejection_reason)">: {{ data.rejection_reason || data.profile.rejection_reason }}</span>.</p></div><router-link class="btn btn-outline-primary" to="/company/profile">Review profile</router-link></div>
          <div class="metric-grid"><metric-card label="Total drives" :value="metrics.drives ?? drives.length"></metric-card><metric-card label="Pending drives" :value="metrics.pending_drives"></metric-card><metric-card label="Applications" :value="metrics.applications"></metric-card><metric-card label="Shortlisted" :value="metrics.shortlisted"></metric-card><metric-card label="Selected" :value="metrics.selections ?? metrics.selected"></metric-card></div>
          <div class="panel mt-4"><div class="panel-heading"><div><p class="eyebrow">Recent activity</p><h2>Your placement drives</h2></div><router-link to="/company/drives">View all</router-link></div><empty-state v-if="!drives.length" title="No drives created" text="Once approved, publish your first opportunity."></empty-state><div v-else class="compact-list"><router-link v-for="drive in drives.slice(0, 5)" :key="drive.id" :to="'/company/drives/' + drive.id + '/applicants'"><div><strong>{{ drive.job_title }}</strong><small>{{ drive.location }} / {{ drive.package_lpa }} LPA</small></div><div><status-badge :status="drive.status"></status-badge><span>View applicants</span></div></router-link></div></div>
        </template></section>`
  };

  Components.CompanyProfile = {
    components: shared,
    setup() {
      const form = Vue.reactive({ company_name: '', hr_contact_name: '', hr_phone: '', website: '', industry: '', description: '', full_name: '', email: '' });
      const meta = Vue.ref({}); const loading = Vue.ref(true); const saving = Vue.ref(false); const error = Vue.ref(''); const success = Vue.ref('');
      async function load() {
        loading.value = true; error.value = '';
        try { const response = await Api.get('/api/company/profile'); const profile = Utils.profile(response, 'company'); Object.keys(form).forEach(key => { form[key] = profile[key] ?? (profile.user && profile.user[key]) ?? ''; }); meta.value = profile; }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      async function save(event) {
        error.value = ''; success.value = ''; if (!Utils.validate(event.currentTarget)) return; saving.value = true;
        try { await Api.put('/api/company/profile', form); success.value = 'Company profile saved.'; await load(); }
        catch (err) { error.value = err.message; } finally { saving.value = false; }
      }
      Vue.onMounted(load);
      return { form, meta, loading, saving, error, success, save };
    },
    template: `
      <section><page-header eyebrow="Company workspace" title="Company profile" description="Keep recruiter and company information accurate."></page-header><api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert><loading-block v-if="loading"></loading-block>
        <div v-else class="form-panel"><div class="profile-status"><span>Approval status</span><status-badge :status="meta.approval_status"></status-badge><p v-if="meta.rejection_reason">{{ meta.rejection_reason }}</p></div><form novalidate @submit.prevent="save"><div class="row g-3">
          <div class="col-md-6"><label class="form-label" for="profile-company">Company name</label><input id="profile-company" v-model.trim="form.company_name" class="form-control" required><div class="invalid-feedback">Company name is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="profile-industry">Industry</label><input id="profile-industry" v-model.trim="form.industry" class="form-control" required><div class="invalid-feedback">Industry is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="profile-hr">HR contact name</label><input id="profile-hr" v-model.trim="form.hr_contact_name" class="form-control" required><div class="invalid-feedback">HR contact is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="profile-phone">HR phone</label><input id="profile-phone" v-model.trim="form.hr_phone" class="form-control" type="tel" pattern="[0-9+() -]{7,20}" required><div class="invalid-feedback">Enter a valid phone number.</div></div>
          <div class="col-md-6"><label class="form-label" for="profile-contact">Account holder</label><input id="profile-contact" v-model.trim="form.full_name" class="form-control" required><div class="invalid-feedback">Account holder is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="profile-email">Email</label><input id="profile-email" v-model.trim="form.email" class="form-control" type="email" required><div class="invalid-feedback">Enter a valid email.</div></div>
          <div class="col-12"><label class="form-label" for="profile-website">Website</label><input id="profile-website" v-model.trim="form.website" class="form-control" type="url" required><div class="invalid-feedback">Enter a complete URL.</div></div>
          <div class="col-12"><label class="form-label" for="profile-description">Description</label><textarea id="profile-description" v-model.trim="form.description" class="form-control" rows="4" minlength="20" required></textarea><div class="invalid-feedback">Enter at least 20 characters.</div></div>
          <div class="col-12 mt-4"><button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Saving...' : 'Save profile' }}</button></div>
        </div></form></div></section>`
  };

  Components.CompanyDrives = {
    components: shared,
    setup() {
      const drives = Vue.ref([]); const loading = Vue.ref(true); const deleting = Vue.ref(null); const error = Vue.ref(''); const success = Vue.ref(''); const approved = Vue.ref(false);
      async function load() {
        loading.value = true; error.value = '';
        try { const response = Utils.unwrap(await Api.get('/api/company/dashboard')) || {}; drives.value = dashboardDrives(response); approved.value = String(response.approval_status || (response.profile && response.profile.approval_status) || '').toLowerCase() === 'approved'; }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      async function remove(drive) {
        if (!window.confirm(`Delete the drive "${drive.job_title}"? This cannot remove placement history.`)) return;
        deleting.value = drive.id; error.value = '';
        try { await Api.delete(`/api/company/drives/${drive.id}`); success.value = 'Drive deleted.'; await load(); }
        catch (err) { error.value = err.message; } finally { deleting.value = null; }
      }
      Vue.onMounted(load);
      return { drives, loading, deleting, error, success, approved, load, remove, Utils };
    },
    template: `
      <section><page-header eyebrow="Company workspace" title="Placement drives" description="Create opportunities and manage their candidate pipelines."><router-link v-if="approved" class="btn btn-primary" to="/company/drives/new">Create drive</router-link></page-header><api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert><loading-block v-if="loading"></loading-block><empty-state v-else-if="!drives.length" title="No drives yet" text="Create your first drive after company approval."><router-link v-if="approved" class="btn btn-primary mt-2" to="/company/drives/new">Create drive</router-link></empty-state>
        <div v-else class="card-list"><article v-for="drive in drives" :key="drive.id" class="drive-card"><div class="drive-main"><div class="drive-title"><div><p class="eyebrow">{{ drive.location }}</p><h2>{{ drive.job_title }}</h2></div><status-badge :status="drive.status"></status-badge></div><p>{{ drive.job_description }}</p><div class="drive-facts"><span>{{ drive.package_lpa }} LPA</span><span>CGPA {{ drive.min_cgpa }}+</span><span>Deadline {{ Utils.date(drive.application_deadline) }}</span></div></div><div class="drive-actions"><router-link class="btn btn-sm btn-primary" :to="'/company/drives/' + drive.id + '/applicants'">Applicants</router-link><router-link class="btn btn-sm btn-outline-secondary" :to="'/company/drives/' + drive.id + '/edit'">Edit</router-link><button class="btn btn-sm btn-outline-danger" :disabled="deleting === drive.id" @click="remove(drive)">Delete</button></div></article></div>
      </section>`
  };

  Components.CompanyDriveForm = {
    components: shared,
    setup() {
      const route = VueRouter.useRoute(); const router = VueRouter.useRouter(); const id = Vue.computed(() => route.params.id);
      const form = Vue.reactive({ job_title: '', job_description: '', location: '', package_lpa: '', min_cgpa: '', eligible_branches: '', eligible_year: '', application_deadline: '', drive_date: '' });
      const loading = Vue.ref(Boolean(id.value)); const saving = Vue.ref(false); const error = Vue.ref('');
      async function load() {
        if (!id.value) return;
        try { const drive = Utils.profile(await Api.get(`/api/company/drives/${id.value}`), 'drive'); Object.keys(form).forEach(key => { let value = drive[key] ?? ''; if (key === 'eligible_branches' && Array.isArray(value)) value = value.join(', '); if (['application_deadline', 'drive_date'].includes(key) && value) value = String(value).slice(0, 10); form[key] = value; }); }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      async function save(event) {
        error.value = ''; const element = event.currentTarget; const deadline = element.querySelector('#drive-deadline'); const date = element.querySelector('#drive-date');
        deadline.setCustomValidity(form.application_deadline < Utils.today() ? 'Deadline cannot be in the past' : '');
        date.setCustomValidity(form.drive_date && form.drive_date < form.application_deadline ? 'Drive date must be on or after the deadline' : '');
        if (!Utils.validate(element)) return;
        saving.value = true;
        const payload = { ...form, package_lpa: Number(form.package_lpa), min_cgpa: Number(form.min_cgpa), eligible_year: Number(form.eligible_year), eligible_branches: form.eligible_branches.split(',').map(item => item.trim()).filter(Boolean), drive_date: form.drive_date || null };
        try { if (id.value) await Api.put(`/api/company/drives/${id.value}`, payload); else await Api.post('/api/company/drives', payload); router.push('/company/drives'); }
        catch (err) { error.value = err.message; } finally { saving.value = false; }
      }
      Vue.onMounted(load);
      return { id, form, loading, saving, error, save, today: Utils.today() };
    },
    template: `
      <section><page-header eyebrow="Company workspace" :title="id ? 'Edit placement drive' : 'Create placement drive'" description="Eligibility is enforced by the portal when students apply."></page-header><api-alert :message="error" @close="error = ''"></api-alert><loading-block v-if="loading"></loading-block>
        <div v-else class="form-panel"><form novalidate @submit.prevent="save"><div class="row g-3">
          <div class="col-md-8"><label class="form-label" for="drive-title">Job title</label><input id="drive-title" v-model.trim="form.job_title" class="form-control" required minlength="2"><div class="invalid-feedback">Job title is required.</div></div>
          <div class="col-md-4"><label class="form-label" for="drive-location">Location</label><input id="drive-location" v-model.trim="form.location" class="form-control" required><div class="invalid-feedback">Location is required.</div></div>
          <div class="col-12"><label class="form-label" for="drive-description">Job description</label><textarea id="drive-description" v-model.trim="form.job_description" class="form-control" rows="5" minlength="20" required></textarea><div class="invalid-feedback">Enter at least 20 characters.</div></div>
          <div class="col-md-4"><label class="form-label" for="drive-package">Package (LPA)</label><input id="drive-package" v-model="form.package_lpa" class="form-control" type="number" min="0.1" max="1000" step="0.1" required><div class="invalid-feedback">Enter a positive package.</div></div>
          <div class="col-md-4"><label class="form-label" for="drive-cgpa">Minimum CGPA</label><input id="drive-cgpa" v-model="form.min_cgpa" class="form-control" type="number" min="0" max="10" step="0.01" required><div class="invalid-feedback">CGPA must be from 0 to 10.</div></div>
          <div class="col-md-4"><label class="form-label" for="drive-year">Eligible graduation year</label><input id="drive-year" v-model="form.eligible_year" class="form-control" type="number" min="2020" max="2100" required><div class="invalid-feedback">Enter a valid year.</div></div>
          <div class="col-12"><label class="form-label" for="drive-branches">Eligible branches</label><input id="drive-branches" v-model.trim="form.eligible_branches" class="form-control" placeholder="CSE, ECE, EE" required><div class="form-text">Separate branch names with commas.</div><div class="invalid-feedback">Enter at least one branch.</div></div>
          <div class="col-md-6"><label class="form-label" for="drive-deadline">Application deadline</label><input id="drive-deadline" v-model="form.application_deadline" class="form-control" type="date" :min="today" required><div class="invalid-feedback">Choose today or a future date.</div></div>
          <div class="col-md-6"><label class="form-label" for="drive-date">Drive date <span class="text-secondary">(optional)</span></label><input id="drive-date" v-model="form.drive_date" class="form-control" type="date" :min="form.application_deadline || today"><div class="invalid-feedback">Drive date must be on or after the deadline.</div></div>
          <div class="col-12 mt-4 d-flex gap-2"><button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Saving...' : (id ? 'Save changes' : 'Submit for approval') }}</button><router-link class="btn btn-light" to="/company/drives">Cancel</router-link></div>
        </div></form></div></section>`
  };

  Components.CompanyApplicants = {
    components: shared,
    setup() {
      const route = VueRouter.useRoute(); const drive = Vue.ref({}); const applications = Vue.ref([]); const selected = Vue.ref(null); const profile = Vue.ref(null);
      const update = Vue.reactive({ status: '', interview_datetime: '', remarks: '' });
      const loading = Vue.ref(true); const saving = Vue.ref(false); const error = Vue.ref(''); const success = Vue.ref('');
      async function load() {
        loading.value = true; error.value = '';
        try { const [driveResponse, applicationsResponse] = await Promise.all([Api.get(`/api/company/drives/${route.params.id}`), Api.get(`/api/company/drives/${route.params.id}/applications`)]); drive.value = driveResponse.drive || {}; applications.value = Utils.list(applicationsResponse, 'applications'); }
        catch (err) { error.value = err.message; } finally { loading.value = false; }
      }
      function edit(application) { selected.value = application; update.status = application.status || 'applied'; update.interview_datetime = application.interview_datetime ? String(application.interview_datetime).slice(0, 16) : ''; update.remarks = application.remarks || ''; }
      function viewProfile(application) { profile.value = application; selected.value = null; }
      async function viewResume(application) { error.value = ''; try { await Api.openFile(`/api/company/applications/${application.id}/resume`); } catch (err) { error.value = err.message; } }
      async function save(event) {
        error.value = ''; success.value = ''; if (!Utils.validate(event.currentTarget)) return; saving.value = true;
        try { await Api.put(`/api/company/applications/${selected.value.id}/status`, { status: update.status, interview_datetime: update.interview_datetime || null, remarks: update.remarks || null }); success.value = 'Applicant status updated.'; selected.value = null; await load(); }
        catch (err) { error.value = err.message; } finally { saving.value = false; }
      }
      Vue.onMounted(load);
      function statusOptions(application) {
        if (!application) return [];
        if (application.status === 'applied') return ['shortlisted', 'rejected'];
        if (application.status === 'shortlisted') return ['shortlisted', 'selected', 'rejected'];
        return [application.status];
      }
      return { drive, applications, selected, profile, update, loading, saving, error, success, load, edit, viewProfile, viewResume, save, statusOptions, Utils };
    },
    template: `
      <section><page-header eyebrow="Candidate pipeline" :title="drive.job_title || 'Drive applicants'" description="Shortlist candidates, record outcomes, and schedule interviews."><router-link class="btn btn-outline-primary" to="/company/drives">Back to drives</router-link></page-header><api-alert :message="error" @close="error = ''"></api-alert><api-alert :message="success" type="success" @close="success = ''"></api-alert>
        <div v-if="profile" class="panel applicant-profile"><div class="panel-heading"><div><p class="eyebrow">Student profile</p><h2>{{ profile.student && profile.student.user && profile.student.user.full_name }}</h2></div><button class="btn btn-sm btn-light" type="button" @click="profile = null">Close</button></div><div class="profile-detail-grid"><div><span>Email</span><strong>{{ profile.student && profile.student.user && profile.student.user.email }}</strong></div><div><span>Roll number</span><strong>{{ profile.student && profile.student.roll_number }}</strong></div><div><span>Branch</span><strong>{{ profile.student && profile.student.branch }}</strong></div><div><span>CGPA</span><strong>{{ profile.student && profile.student.cgpa }}</strong></div><div><span>Graduation year</span><strong>{{ profile.student && profile.student.graduation_year }}</strong></div><div><span>Phone</span><strong>{{ (profile.student && profile.student.phone) || 'Not provided' }}</strong></div><div><span>Placement status</span><status-badge :status="profile.student && profile.student.placement_status"></status-badge></div><div><span>Resume</span><button v-if="profile.student && profile.student.resume_path" class="btn btn-sm btn-outline-primary" type="button" @click="viewResume(profile)">View resume</button><strong v-else>Not uploaded</strong></div></div></div>
        <div v-if="selected" class="panel inline-action"><form novalidate @submit.prevent="save"><div class="panel-heading"><div><p class="eyebrow">Update applicant</p><h2>{{ selected.student_name || (selected.student && (selected.student.full_name || (selected.student.user && selected.student.user.full_name))) || 'Student' }}</h2></div></div><div class="row g-3"><div class="col-md-4"><label class="form-label" for="app-status">Application status</label><select id="app-status" v-model="update.status" class="form-select" required><option v-for="status in statusOptions(selected)" :key="status" :value="status">{{ status }}</option></select><div class="invalid-feedback">Choose a status.</div></div><div class="col-md-8"><label class="form-label" for="interview-time">Interview date and time <span class="text-secondary">(optional)</span></label><input id="interview-time" v-model="update.interview_datetime" class="form-control" type="datetime-local"></div><div class="col-12"><label class="form-label" for="app-remarks">Remarks</label><textarea id="app-remarks" v-model.trim="update.remarks" class="form-control" rows="2" maxlength="500"></textarea></div><div class="col-12 d-flex gap-2"><button class="btn btn-primary" type="submit" :disabled="saving || ['selected', 'rejected'].includes(selected.status)">{{ saving ? 'Saving...' : 'Save update' }}</button><button class="btn btn-light" type="button" @click="selected = null">Cancel</button></div></div></form></div>
        <loading-block v-if="loading"></loading-block><empty-state v-else-if="!applications.length" title="No applicants yet" text="Applications will appear here after students apply."></empty-state><div v-else class="table-responsive data-table"><table class="table align-middle"><thead><tr><th>Student</th><th>Academic profile</th><th>Applied</th><th>Status</th><th>Interview</th><th class="text-end">Actions</th></tr></thead><tbody><tr v-for="application in applications" :key="application.id"><td><strong>{{ application.student_name || (application.student && (application.student.full_name || (application.student.user && application.student.user.full_name))) }}</strong><small>{{ application.roll_number || (application.student && application.student.roll_number) }}</small></td><td>{{ application.branch || (application.student && application.student.branch) }}<small>CGPA {{ application.cgpa ?? (application.student && application.student.cgpa) }}</small></td><td>{{ Utils.date(application.application_date) }}</td><td><status-badge :status="application.status"></status-badge></td><td>{{ Utils.dateTime(application.interview_datetime) }}</td><td><div class="table-actions"><button class="btn btn-sm btn-light" @click="viewProfile(application)">Profile</button><button class="btn btn-sm btn-outline-primary" @click="edit(application)">Review</button></div></td></tr></tbody></table></div>
      </section>`
  };
})();
