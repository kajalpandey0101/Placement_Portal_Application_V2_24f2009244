(function () {
  const { Api, Utils, Components } = window.PPA;
  const common = { ApiAlert: Components.ApiAlert };

  Components.LoginPage = {
    components: common,
    setup() {
      const session = Vue.inject('session');
      const router = VueRouter.useRouter();
      const route = VueRouter.useRoute();
      const form = Vue.reactive({ email: '', password: '' });
      const error = Vue.ref('');
      const loading = Vue.ref(false);
      const notice = Vue.computed(() => {
        if (route.query.registered === 'company') return 'Company registered successfully. Your account is pending admin approval. You will be able to sign in once the admin approves your registration.';
        if (route.query.registered === 'student') return 'Student account created. Sign in to complete your profile.';
        return '';
      });
      const expired = Vue.computed(() => route.query.expired ? 'Your session expired. Please sign in again.' : '');

      async function submit(event) {
        error.value = '';
        if (!Utils.validate(event.currentTarget)) return;
        loading.value = true;
        try {
          const response = await Api.post('/api/login', form);
          const token = response.access_token || response.token || (response.data && (response.data.access_token || response.data.token));
          if (!token) throw new Error('The server did not return an authentication token.');
          Api.setToken(token);
          const suppliedUser = response.user || (response.data && response.data.user);
          await session.load(suppliedUser);
          router.replace(session.home());
        } catch (err) {
          Api.setToken(null);
          error.value = err.message;
        } finally {
          loading.value = false;
        }
      }
      return { form, error, loading, notice, expired, submit };
    },
    template: `
      <main class="auth-page">
        <section class="auth-intro">
          <p class="eyebrow">Placement Portal</p>
          <h1>Build the next chapter of your career.</h1>
          <p>A focused workspace for students, recruiting companies, and the placement office.</p>
          <div class="auth-points" aria-label="Portal features">
            <span>Verified opportunities</span><span>Clear application tracking</span><span>One shared process</span>
          </div>
        </section>
        <section class="auth-card">
          <div class="mb-4"><p class="eyebrow">Welcome back</p><h2>Sign in</h2><p class="text-secondary mb-0">Use your registered portal account.</p></div>
          <api-alert :message="notice" type="success" :dismissible="false"></api-alert>
          <api-alert :message="expired" :dismissible="false"></api-alert>
          <api-alert :message="error" @close="error = ''"></api-alert>
          <form novalidate @submit.prevent="submit">
            <div class="mb-3">
              <label class="form-label" for="login-email">Email address</label>
              <input id="login-email" v-model.trim="form.email" class="form-control" type="email" autocomplete="email" placeholder="name@example.com" required>
              <div class="invalid-feedback">Enter a valid email address.</div>
            </div>
            <div class="mb-4">
              <label class="form-label" for="login-password">Password</label>
              <input id="login-password" v-model="form.password" class="form-control" type="password" autocomplete="current-password" minlength="8" required>
              <div class="invalid-feedback">Password must be at least 8 characters.</div>
            </div>
            <button class="btn btn-primary w-100" type="submit" :disabled="loading">
              <span v-if="loading" class="spinner-border spinner-border-sm me-2"></span>{{ loading ? 'Signing in...' : 'Sign in' }}
            </button>
          </form>
          <div class="auth-links"><span>New to the portal?</span><router-link to="/register/student">Student registration</router-link><router-link to="/register/company">Company registration</router-link></div>
        </section>
      </main>`
  };

  Components.StudentRegistration = {
    components: common,
    setup() {
      const router = VueRouter.useRouter();
      const form = Vue.reactive({ email: '', password: '', confirm_password: '', full_name: '', roll_number: '', branch: '', cgpa: '', graduation_year: '', phone: '' });
      const error = Vue.ref('');
      const loading = Vue.ref(false);
      async function submit(event) {
        error.value = '';
        const element = event.currentTarget;
        const confirm = element.querySelector('#student-confirm-password');
        confirm.setCustomValidity(form.password === form.confirm_password ? '' : 'Passwords do not match');
        if (!Utils.validate(element)) return;
        loading.value = true;
        try {
          const payload = { ...form, cgpa: Number(form.cgpa), graduation_year: Number(form.graduation_year) };
          delete payload.confirm_password;
          await Api.post('/api/register/student', payload);
          router.push({ path: '/login', query: { registered: 'student' } });
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
      }
      return { form, error, loading, submit };
    },
    template: `
      <main class="registration-page"><section class="registration-card">
        <router-link class="back-link" to="/login">&larr; Back to sign in</router-link>
        <div class="mb-4"><p class="eyebrow">Student registration</p><h1>Create your profile</h1><p class="text-secondary">Use accurate academic details. They determine drive eligibility.</p></div>
        <api-alert :message="error" @close="error = ''"></api-alert>
        <form novalidate @submit.prevent="submit"><div class="row g-3">
          <div class="col-md-6"><label class="form-label" for="student-name">Full name</label><input id="student-name" v-model.trim="form.full_name" class="form-control" required minlength="2"><div class="invalid-feedback">Enter your full name.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-email">Email</label><input id="student-email" v-model.trim="form.email" class="form-control" type="email" required><div class="invalid-feedback">Enter a valid email.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-roll">Roll number</label><input id="student-roll" v-model.trim="form.roll_number" class="form-control" required><div class="invalid-feedback">Roll number is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-branch">Branch</label><input id="student-branch" v-model.trim="form.branch" class="form-control" placeholder="CSE" required><div class="invalid-feedback">Branch is required.</div></div>
          <div class="col-md-4"><label class="form-label" for="student-cgpa">CGPA</label><input id="student-cgpa" v-model="form.cgpa" class="form-control" type="number" min="0" max="10" step="0.01" required><div class="invalid-feedback">Enter a CGPA from 0 to 10.</div></div>
          <div class="col-md-4"><label class="form-label" for="student-year">Graduation year</label><input id="student-year" v-model="form.graduation_year" class="form-control" type="number" min="2020" max="2100" required><div class="invalid-feedback">Enter a valid graduation year.</div></div>
          <div class="col-md-4"><label class="form-label" for="student-phone">Phone</label><input id="student-phone" v-model.trim="form.phone" class="form-control" type="tel" pattern="[0-9+() -]{7,20}" required><div class="invalid-feedback">Enter a valid phone number.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-password">Password</label><input id="student-password" v-model="form.password" class="form-control" type="password" minlength="8" required><div class="invalid-feedback">Use at least 8 characters.</div></div>
          <div class="col-md-6"><label class="form-label" for="student-confirm-password">Confirm password</label><input id="student-confirm-password" v-model="form.confirm_password" class="form-control" type="password" minlength="8" required><div class="invalid-feedback">Passwords must match.</div></div>
          <div class="col-12 mt-4"><button class="btn btn-primary" type="submit" :disabled="loading">{{ loading ? 'Creating account...' : 'Create student account' }}</button></div>
        </div></form>
      </section></main>`
  };

  Components.CompanyRegistration = {
    components: common,
    setup() {
      const router = VueRouter.useRouter();
      const form = Vue.reactive({ email: '', password: '', confirm_password: '', full_name: '', company_name: '', hr_contact_name: '', hr_phone: '', website: '', industry: '', description: '' });
      const error = Vue.ref('');
      const loading = Vue.ref(false);
      async function submit(event) {
        error.value = '';
        const element = event.currentTarget;
        element.querySelector('#company-confirm-password').setCustomValidity(form.password === form.confirm_password ? '' : 'Passwords do not match');
        if (!Utils.validate(element)) return;
        loading.value = true;
        try {
          const payload = { ...form };
          delete payload.confirm_password;
          await Api.post('/api/register/company', payload);
          router.push({ path: '/login', query: { registered: 'company' } });
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
      }
      return { form, error, loading, submit };
    },
    template: `
      <main class="registration-page"><section class="registration-card">
        <router-link class="back-link" to="/login">&larr; Back to sign in</router-link>
        <div class="mb-4"><p class="eyebrow">Company registration</p><h1>Join the recruiting network</h1><p class="text-secondary">The placement office will review your account before drives can be created.</p></div>
        <api-alert :message="error" @close="error = ''"></api-alert>
        <form novalidate @submit.prevent="submit"><div class="row g-3">
          <div class="col-md-6"><label class="form-label" for="company-name">Company name</label><input id="company-name" v-model.trim="form.company_name" class="form-control" required><div class="invalid-feedback">Company name is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-industry">Industry</label><input id="company-industry" v-model.trim="form.industry" class="form-control" required><div class="invalid-feedback">Industry is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-hr">HR contact name</label><input id="company-hr" v-model.trim="form.hr_contact_name" class="form-control" required><div class="invalid-feedback">HR contact name is required.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-phone">HR phone</label><input id="company-phone" v-model.trim="form.hr_phone" class="form-control" type="tel" pattern="[0-9+() -]{7,20}" required><div class="invalid-feedback">Enter a valid phone number.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-full-name">Account holder name</label><input id="company-full-name" v-model.trim="form.full_name" class="form-control" required><div class="invalid-feedback">Enter the account holder name.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-email">Work email</label><input id="company-email" v-model.trim="form.email" class="form-control" type="email" required><div class="invalid-feedback">Enter a valid work email.</div></div>
          <div class="col-12"><label class="form-label" for="company-website">Website</label><input id="company-website" v-model.trim="form.website" class="form-control" type="url" placeholder="https://example.com" required><div class="invalid-feedback">Enter a complete website URL.</div></div>
          <div class="col-12"><label class="form-label" for="company-description">Company description</label><textarea id="company-description" v-model.trim="form.description" class="form-control" rows="3" minlength="20" required></textarea><div class="invalid-feedback">Enter at least 20 characters.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-password">Password</label><input id="company-password" v-model="form.password" class="form-control" type="password" minlength="8" required><div class="invalid-feedback">Use at least 8 characters.</div></div>
          <div class="col-md-6"><label class="form-label" for="company-confirm-password">Confirm password</label><input id="company-confirm-password" v-model="form.confirm_password" class="form-control" type="password" minlength="8" required><div class="invalid-feedback">Passwords must match.</div></div>
          <div class="col-12 mt-4"><button class="btn btn-primary" type="submit" :disabled="loading">{{ loading ? 'Submitting...' : 'Submit company registration' }}</button></div>
        </div></form>
      </section></main>`
  };
})();
