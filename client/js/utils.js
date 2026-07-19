/**
 * Shared utilities used across login.js, register.js and chat.js.
 * Kept dependency-free (vanilla JS) as required.
 */

const API_BASE = '/api';
const TOKEN_KEY = 'chatapp_token';
const USER_KEY = 'chatapp_user';

// ---------- Auth storage helpers ----------
const AuthStore = {
  getToken() {
    return localStorage.getItem(TOKEN_KEY);
  },
  setToken(token) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  getUser() {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  },
  setUser(user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
  isLoggedIn() {
    return !!this.getToken();
  }
};

// ---------- Generic fetch wrapper with auth header + JSON handling ----------
async function apiRequest(endpoint, { method = 'GET', body = null, isFormData = false } = {}) {
  const headers = {};
  const token = AuthStore.getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!isFormData) headers['Content-Type'] = 'application/json';

  const options = { method, headers };
  if (body) options.body = isFormData ? body : JSON.stringify(body);

  const response = await fetch(`${API_BASE}${endpoint}`, options);
  let data;
  try {
    data = await response.json();
  } catch (e) {
    data = { success: false, message: 'Unexpected server response' };
  }

  if (!response.ok) {
    const error = new Error(data.message || 'Request failed');
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

// ---------- Toast notifications ----------
function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('hide');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// ---------- Theme (dark mode) ----------
const ThemeManager = {
  key: 'chatapp_theme',
  init() {
    const saved = localStorage.getItem(this.key);
    if (saved === 'dark') document.body.classList.add('dark');
  },
  toggle() {
    document.body.classList.toggle('dark');
    localStorage.setItem(this.key, document.body.classList.contains('dark') ? 'dark' : 'light');
  }
};
ThemeManager.init();

// ---------- Escape user-generated text before inserting into innerHTML ----------
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

// ---------- Generate a deterministic color + initials avatar block ----------
function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const AVATAR_COLORS = [
  'linear-gradient(135deg, #6c5ce7, #a29bfe)',
  'linear-gradient(135deg, #00b894, #55efc4)',
  'linear-gradient(135deg, #0984e3, #74b9ff)',
  'linear-gradient(135deg, #e17055, #fab1a0)',
  'linear-gradient(135deg, #d63031, #ff7675)',
  'linear-gradient(135deg, #fdcb6e, #ffeaa7)',
  'linear-gradient(135deg, #00cec9, #81ecec)'
];

function colorForId(id) {
  if (!id) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

/**
 * Builds an avatar element (image if avatarUrl provided, else colored initials).
 */
function buildAvatarHtml(name, avatarUrl, id, extraClass = '') {
  if (avatarUrl) {
    return `<img class="avatar ${extraClass}" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" />`;
  }
  const bg = colorForId(id || name || '');
  return `<div class="avatar ${extraClass}" style="background:${bg}">${escapeHtml(getInitials(name))}</div>`;
}

// ---------- Time formatting ----------
function formatTime(dateStr) {
  const d = new Date(dateStr);
  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
}

function formatDateDivider(dateStr) {
  const d = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const isSameDay = (a, b) => a.toDateString() === b.toDateString();

  if (isSameDay(d, today)) return 'Today';
  if (isSameDay(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ---------- Simple debounce helper for search inputs / typing indicators ----------
function debounce(fn, delay = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}
