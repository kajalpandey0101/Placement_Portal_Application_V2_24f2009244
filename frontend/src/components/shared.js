(function () {
  const { Components } = window.PPA;

  Components.LoadingBlock = {
    template: `<div class="loading-block" role="status"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>Loading...</span></div>`
  };

  Components.ApiAlert = {
    props: { message: String, type: { type: String, default: 'danger' }, dismissible: { type: Boolean, default: true } },
    emits: ['close'],
    template: `
      <div v-if="message" class="alert fade show" :class="['alert-' + type, { 'alert-dismissible': dismissible }]" role="alert">
        {{ message }}
        <button v-if="dismissible" type="button" class="btn-close" aria-label="Close" @click="$emit('close')"></button>
      </div>`
  };

  Components.StatusBadge = {
    props: { status: String },
    computed: {
      badgeClass() {
        const status = String(this.status || '').toLowerCase();
        if (['approved', 'selected', 'active', 'completed', 'success', 'placed', 'eligible', 'uploaded'].includes(status)) return 'status-positive';
        if (['rejected', 'blacklisted', 'failed', 'inactive'].includes(status)) return 'status-negative';
        if (['pending', 'applied', 'shortlisted', 'processing'].includes(status)) return 'status-pending';
        return 'status-neutral';
      }
    },
    template: `<span class="status-badge" :class="badgeClass">{{ status || 'unknown' }}</span>`
  };

  Components.PageHeader = {
    props: { eyebrow: String, title: String, description: String },
    template: `
      <header class="page-header">
        <div>
          <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
          <h1>{{ title }}</h1>
          <p v-if="description" class="page-description">{{ description }}</p>
        </div>
        <div class="page-actions"><slot></slot></div>
      </header>`
  };

  Components.EmptyState = {
    props: { title: { type: String, default: 'Nothing here yet' }, text: String },
    template: `<div class="empty-state"><h3>{{ title }}</h3><p v-if="text">{{ text }}</p><slot></slot></div>`
  };

  Components.MetricCard = {
    props: { label: String, value: [String, Number], note: String },
    template: `<article class="metric-card"><p>{{ label }}</p><strong>{{ value ?? 0 }}</strong><small v-if="note">{{ note }}</small></article>`
  };
})();
