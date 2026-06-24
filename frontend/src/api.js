(function () {
  const TOKEN_KEY = 'ppa_auth_token';

  function errorMessage(data, fallback) {
    if (!data) return fallback;
    if (typeof data === 'string') return data;
    if (data.message) return data.message;
    if (data.error) return typeof data.error === 'string' ? data.error : errorMessage(data.error, fallback);
    if (data.detail) return data.detail;
    const errors = data.errors;
    if (errors && typeof errors === 'object') {
      return Object.entries(errors)
        .map(([field, value]) => `${field}: ${Array.isArray(value) ? value.join(', ') : value}`)
        .join(' ');
    }
    return fallback;
  }

  async function parseResponse(response) {
    if (response.status === 204) return null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) return response.json();
    const text = await response.text();
    return text ? { message: text } : null;
  }

  const Api = {
    token() {
      return localStorage.getItem(TOKEN_KEY);
    },
    setToken(token) {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    },
    async request(path, options = {}) {
      const headers = new Headers(options.headers || {});
      const token = this.token();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (options.body && !(options.body instanceof FormData) && typeof options.body !== 'string') {
        headers.set('Content-Type', 'application/json');
        options.body = JSON.stringify(options.body);
      }
      const response = await fetch(path, { ...options, headers });
      const data = await parseResponse(response);
      if (!response.ok) {
        if (response.status === 401 && token) {
          this.setToken(null);
          window.dispatchEvent(new CustomEvent('ppa:unauthorized'));
        }
        const error = new Error(errorMessage(data, `Request failed (${response.status})`));
        error.status = response.status;
        error.data = data;
        throw error;
      }
      return data;
    },
    get(path) { return this.request(path); },
    post(path, body) { return this.request(path, { method: 'POST', body }); },
    put(path, body) { return this.request(path, { method: 'PUT', body }); },
    delete(path) { return this.request(path, { method: 'DELETE' }); },
    async download(path, fallbackName = 'download.csv') {
      const headers = new Headers();
      const token = this.token();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const response = await fetch(path, { headers });
      if (!response.ok) {
        const data = await parseResponse(response);
        throw new Error(errorMessage(data, `Download failed (${response.status})`));
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') || '';
      const match = disposition.match(/filename\*?=(?:UTF-8''|["']?)([^"';]+)/i);
      const name = match ? decodeURIComponent(match[1].replace(/["']/g, '')) : fallbackName;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
    async openFile(path) {
      const popup = window.open('', '_blank');
      try {
        const headers = new Headers();
        const token = this.token();
        if (token) headers.set('Authorization', `Bearer ${token}`);
        const response = await fetch(path, { headers });
        if (!response.ok) {
          const data = await parseResponse(response);
          throw new Error(errorMessage(data, `File could not be opened (${response.status})`));
        }
        const url = URL.createObjectURL(await response.blob());
        if (popup) popup.location.href = url;
        else window.open(url, '_blank');
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (error) {
        if (popup) popup.close();
        throw error;
      }
    }
  };

  const Utils = {
    unwrap(data, key) {
      if (data == null) return data;
      if (key && data[key] !== undefined) return data[key];
      if (data.data !== undefined) return data.data;
      return data;
    },
    list(data, key) {
      if (Array.isArray(data)) return data;
      const value = this.unwrap(data, key);
      if (Array.isArray(value)) return value;
      if (value && Array.isArray(value.items)) return value.items;
      return [];
    },
    profile(data, key = 'profile') {
      const value = this.unwrap(data, key);
      return value && !Array.isArray(value) ? value : {};
    },
    validate(form) {
      form.classList.add('was-validated');
      return form.checkValidity();
    },
    today() {
      return new Date().toISOString().slice(0, 10);
    },
    date(value) {
      if (!value) return 'Not set';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
    },
    dateTime(value) {
      if (!value) return 'Not scheduled';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
    },
    number(value, digits = 0) {
      const number = Number(value);
      return Number.isFinite(number) ? number.toLocaleString(undefined, { maximumFractionDigits: digits }) : '0';
    },
    userId(item) {
      return item.user_id || (item.user && item.user.id) || item.id;
    },
    field(item, name, fallback = '--') {
      if (!item) return fallback;
      if (item[name] !== undefined && item[name] !== null && item[name] !== '') return item[name];
      if (item.user && item.user[name] !== undefined && item.user[name] !== null && item.user[name] !== '') return item.user[name];
      return fallback;
    },
    query(params) {
      const search = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== '' && value !== null && value !== undefined) search.set(key, value);
      });
      const value = search.toString();
      return value ? `?${value}` : '';
    },
    status(value) {
      return String(value || 'unknown').toLowerCase();
    }
  };

  window.PPA = { Api, Utils, Components: {} };
})();
