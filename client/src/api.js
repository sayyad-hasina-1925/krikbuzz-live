const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuth(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage quota errors
  }
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(
      data?.error || data?.message || `Request failed (${res.status})`
    );
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export function fetchMatches() {
  return apiRequest('/api/matches');
}

export function fetchBalls(matchId, since = 0) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);
}

export function signupUser(payload) {
  return apiRequest('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginUser(payload) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMe() {
  return apiRequest('/api/auth/me');
}

export function submitPrediction(matchId, { innings, over, bucket }) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    body: JSON.stringify({ innings, over, bucket }),
  });
}

export function fetchMyPredictions(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`);
}

export function fetchLeaderboard(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
}

export function fetchChatMessages(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`);
}

export function sendChatMessage(matchId, text) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function askMatchAI(matchId, question) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function simulateNextBall(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
  });
}
