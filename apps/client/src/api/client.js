import { supabase } from '../config/supabase.js';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const CACHE_TTL_MS = 60 * 1000; // 60s fresh cache window; automatically invalidated on any mutation

const responseCache = new Map(); // key -> { data, timestamp }
const inflightRequests = new Map(); // key -> Promise

let onUnauthorizedCallback = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorizedCallback = handler;
}

export function clearApiCache(prefix = '') {
  if (!prefix) {
    responseCache.clear();
    inflightRequests.clear();
    return;
  }

  for (const key of responseCache.keys()) {
    if (key.includes(prefix)) {
      responseCache.delete(key);
    }
  }
}

function invalidateCacheForPath(path) {
  const groupMatch = path.match(/^\/api\/groups\/([^/]+)/);
  if (groupMatch) {
    clearApiCache(`/api/groups/${groupMatch[1]}`);
  } else {
    clearApiCache();
  }
}

export async function apiRequest(path, { method = 'GET', body, auth = true, fresh = false } = {}) {
  const upperMethod = method.toUpperCase();
  const cacheKey = `${auth ? 'auth' : 'pub'}:${path}`;

  if (upperMethod === 'GET' && !fresh) {
    const cached = responseCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    if (inflightRequests.has(cacheKey)) {
      return inflightRequests.get(cacheKey);
    }
  }

  const execute = async () => {
    const headers = {
      Accept: 'application/json',
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (auth && supabase) {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
    }

    const response = await fetch(`${API_BASE}${path}`, {
      method: upperMethod,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (response.status === 401 && auth && typeof onUnauthorizedCallback === 'function') {
      clearApiCache();
      onUnauthorizedCallback();
    }

    if (!response.ok) {
      const message = payload?.message || `Request failed (${response.status})`;
      const error = new Error(message);
      error.status = response.status;
      error.payload = payload;
      throw error;
    }

    if (upperMethod === 'GET') {
      responseCache.set(cacheKey, {
        data: payload,
        timestamp: Date.now(),
      });
    } else {
      invalidateCacheForPath(path);
    }

    return payload;
  };

  if (upperMethod === 'GET') {
    const promise = execute().finally(() => {
      inflightRequests.delete(cacheKey);
    });
    inflightRequests.set(cacheKey, promise);
    return promise;
  }

  return execute();
}

export const api = {
  // Public
  publicLookup: (body) => apiRequest('/api/members/lookup', { method: 'POST', body, auth: false }),
  getStates: () => apiRequest('/api/geography/states', { auth: false }),
  getLgas: (stateId) => apiRequest(`/api/geography/states/${stateId}/lgas`, { auth: false }),
  getGroupsByLga: (lgaId) => apiRequest(`/api/geography/lgas/${lgaId}/groups`, { auth: false }),

  // Auth context
  getMyGroups: () => apiRequest('/api/auth/groups'),
  requestPasswordReset: (email, redirectTo) =>
    apiRequest('/api/auth/request-password-reset', {
      method: 'POST',
      body: { email, redirectTo },
      auth: false,
    }),

  // Platform Super Admin
  getPlatformGroups: () => apiRequest('/api/platform/groups'),
  getPublicLookupAnalytics: () => apiRequest('/api/platform/analytics/public-lookups'),
  getPlatformAnalytics: () => apiRequest('/api/platform/analytics', { fresh: true }),
  recordActivity: (body) => apiRequest('/api/analytics/activity', { method: 'POST', body }),
  createPlatformGroup: (body) => apiRequest('/api/platform/groups', { method: 'POST', body }),

  // Dashboard & Analytics
  getDashboard: (groupId, month) =>
    apiRequest(
      `/api/groups/${groupId}/analytics/dashboard${month ? `?month=${encodeURIComponent(month)}` : ''}`
    ),
  getMonthlyAnalytics: (groupId, { month, status, page = 1, limit = 20 }) => {
    const params = new URLSearchParams({ month, page: String(page), limit: String(limit) });
    if (status) params.set('status', status);
    return apiRequest(`/api/groups/${groupId}/analytics/monthly-dues?${params.toString()}`);
  },
  getMonthlyDuesPerformance: (groupId) =>
    apiRequest(`/api/groups/${groupId}/analytics/monthly-dues/performance`),
  getMonthlyDefaulters: (groupId, month) =>
    apiRequest(
      `/api/groups/${groupId}/analytics/monthly-defaulters?month=${encodeURIComponent(month)}`
    ),

  // Members
  getMembers: (groupId, { page = 1, limit = 20, status = '', search = '', batch = '' } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) params.set('status', status);
    if (search) params.set('search', search);
    if (batch) params.set('batch', batch);
    return apiRequest(`/api/groups/${groupId}/members?${params.toString()}`);
  },
  getMemberDetails: (groupId, membershipId) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}`),
  getClearanceMembers: (groupId, filter = 'all') =>
    apiRequest(`/api/groups/${groupId}/members/clearance?filter=${encodeURIComponent(filter)}`),
  clearMember: (groupId, membershipId) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}/clear`, { method: 'POST' }),
  waiveMemberObligations: (groupId, membershipId, obligationIds) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}/obligations/waive`, {
      method: 'POST',
      body: { obligationIds },
    }),
  updateObligationStatus: (groupId, membershipId, obligationId, status) =>
    apiRequest(
      `/api/groups/${groupId}/members/${membershipId}/obligations/${obligationId}/status`,
      {
        method: 'PATCH',
        body: { status },
      }
    ),
  registerMember: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/members`, { method: 'POST', body }),
  updateMember: (groupId, membershipId, body) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}`, { method: 'PATCH', body }),
  relocateMember: (groupId, membershipId, relocationDate) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}/relocate`, {
      method: 'PATCH',
      body: { relocationDate },
    }),
  getMemberFinancialSummary: (groupId, stateCode) =>
    apiRequest(`/api/groups/${groupId}/members/${encodeURIComponent(stateCode)}/financial-summary`),
  generateMemberAdvanceMonth: (groupId, stateCode, month) =>
    apiRequest(`/api/groups/${groupId}/members/${encodeURIComponent(stateCode)}/advance-month`, {
      method: 'POST',
      body: { month },
    }),

  // Monthly Dues Config
  getMonthlyDueConfig: (groupId) => apiRequest(`/api/groups/${groupId}/monthly-dues/config`),
  addMonthlyDueRate: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/monthly-dues/rate`, { method: 'POST', body }),
  generateMonthlyObligations: (groupId, month) =>
    apiRequest(`/api/groups/${groupId}/monthly-dues/generate`, {
      method: 'POST',
      body: { month },
    }),

  // Custom Dues
  getCustomDues: (groupId) => apiRequest(`/api/groups/${groupId}/dues`),
  getCustomDueDetails: (groupId, dueId) => apiRequest(`/api/groups/${groupId}/dues/${dueId}`),
  createCustomDue: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/dues`, { method: 'POST', body }),

  // Payments & Allocations
  getPayments: (
    groupId,
    { page = 1, limit = 20, stateCode = '', hasUnappliedCredit = false, search = '', paymentMethod = '' } = {}
  ) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (stateCode) params.set('stateCode', stateCode);
    if (hasUnappliedCredit) params.set('hasUnappliedCredit', 'true');
    if (search) params.set('search', search);
    if (paymentMethod) params.set('paymentMethod', paymentMethod);
    return apiRequest(`/api/groups/${groupId}/payments?${params.toString()}`);
  },
  getPaymentDetails: (groupId, paymentId) =>
    apiRequest(`/api/groups/${groupId}/payments/${paymentId}`),
  recordPayment: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/payments`, { method: 'POST', body }),
  allocatePayment: (groupId, paymentId, body) =>
    apiRequest(`/api/groups/${groupId}/payments/${paymentId}/allocations`, {
      method: 'POST',
      body,
    }),

  // AI Assist
  aiAssistRun: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/ai-assist/run`, { method: 'POST', body }),
  aiAssistChat: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/ai-assist/chat`, { method: 'POST', body }),
  aiAssistReverse: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/ai-assist/reverse`, { method: 'POST', body }),
  aiParseBulkPayments: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/payments/ai-parse`, { method: 'POST', body }),
  aiExecuteBulkPayments: (groupId, items) =>
    apiRequest(`/api/groups/${groupId}/payments/ai-execute`, {
      method: 'POST',
      body: { items },
    }),

  // Leadership, Admins & Audit Logs
  getLeadership: (groupId) => apiRequest(`/api/groups/${groupId}/leadership`),
  assignLeadership: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/leadership`, { method: 'POST', body }),
  endLeadership: (groupId, assignmentId, endsOn) =>
    apiRequest(`/api/groups/${groupId}/leadership/${assignmentId}/end`, {
      method: 'PATCH',
      body: { endsOn },
    }),
  transferLeadership: (groupId, assignmentId, body) =>
    apiRequest(`/api/groups/${groupId}/leadership/${assignmentId}/transfer`, {
      method: 'POST',
      body,
    }),
  getAdmins: (groupId) => apiRequest(`/api/groups/${groupId}/admins`),
  grantAdmin: (groupId, body) =>
    apiRequest(`/api/groups/${groupId}/admins`, { method: 'POST', body }),
  revokeAdmin: (groupId, adminId) =>
    apiRequest(`/api/groups/${groupId}/admins/${adminId}/revoke`, { method: 'PATCH' }),
  transferAdmin: (groupId, adminId, body) =>
    apiRequest(`/api/groups/${groupId}/admins/${adminId}/transfer`, {
      method: 'POST',
      body,
    }),
  getAuditLogs: (groupId, { page = 1, limit = 25 } = {}) =>
    apiRequest(`/api/groups/${groupId}/audit-logs?page=${page}&limit=${limit}`),
  updateMemberLoginEmail: (groupId, membershipId, email) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}/login-email`, {
      method: 'PATCH',
      body: { email },
    }),
  unlinkMemberLogin: (groupId, membershipId) =>
    apiRequest(`/api/groups/${groupId}/members/${membershipId}/login`, {
      method: 'DELETE',
    }),
};
