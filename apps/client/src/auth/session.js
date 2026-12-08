import { supabase, isSupabaseConfigured } from '../config/supabase.js';
import { api, clearApiCache, setUnauthorizedHandler } from '../api/client.js';

const STORAGE_GROUP_KEY = 'cds_selected_group_id';

export const authState = {
  initialized: false,
  user: null,
  profile: null,
  groups: [],
  selectedGroupId: localStorage.getItem(STORAGE_GROUP_KEY) || null,
  needsPasswordSetup: false,
  authError: null,
  error: null,
};

const listeners = new Set();

export function subscribeAuth(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) {
    listener(authState);
  }
}

export function getSelectedGroup() {
  if (!authState.groups.length) return null;
  const match = authState.groups.find((g) => g.groupId === authState.selectedGroupId);
  return match || authState.groups[0];
}

export function setSelectedGroupId(groupId) {
  authState.selectedGroupId = groupId;
  if (groupId) {
    localStorage.setItem(STORAGE_GROUP_KEY, groupId);
  } else {
    localStorage.removeItem(STORAGE_GROUP_KEY);
  }
  notify();
}

let inflightContextPromise = null;
let loadedForUserId = null;

export async function refreshAdminContext({ force = false } = {}) {
  if (!authState.user) {
    authState.profile = null;
    authState.groups = [];
    loadedForUserId = null;
    inflightContextPromise = null;
    return;
  }

  const targetUserId = authState.user.id;
  if (!force && loadedForUserId === targetUserId && authState.profile) {
    return;
  }

  if (inflightContextPromise) {
    return inflightContextPromise;
  }

  inflightContextPromise = (async () => {
    try {
      const res = await api.getMyGroups();
      authState.profile = res.data.profile;
      authState.groups = res.data.groups || [];
      loadedForUserId = targetUserId;
      if (
        authState.groups.length > 0 &&
        !authState.groups.some((g) => g.groupId === authState.selectedGroupId)
      ) {
        authState.selectedGroupId = authState.groups[0].groupId;
        localStorage.setItem(STORAGE_GROUP_KEY, authState.selectedGroupId);
      }
      authState.error = null;
    } catch (err) {
      authState.error = err.message;
      authState.groups = [];
      loadedForUserId = null;
    } finally {
      inflightContextPromise = null;
    }
  })();

  return inflightContextPromise;
}

export async function initAuth() {
  setUnauthorizedHandler(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    authState.user = null;
    authState.profile = null;
    authState.groups = [];
    loadedForUserId = null;
    inflightContextPromise = null;
    notify();
    if (!window.location.hash.startsWith('#/lookup')) {
      window.location.hash = '#/login';
    }
  });

  if (!isSupabaseConfigured || !supabase) {
    authState.initialized = true;
    notify();
    return;
  }

  const initialHash = window.location.hash || '';
  const initialSearch = window.location.search || '';
  if (
    initialSearch.includes('view=set-password') ||
    initialHash.includes('type=invite') ||
    initialHash.includes('type=recovery')
  ) {
    authState.needsPasswordSetup = true;
  }

  if (initialHash.includes('error=')) {
    const hashParams = new URLSearchParams(initialHash.replace(/^#/, ''));
    const desc = hashParams.get('error_description') || hashParams.get('error');
    if (desc) {
      authState.authError = desc.replace(/\+/g, ' ');
    }
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  authState.user = session?.user ?? null;
  if (authState.user) {
    await refreshAdminContext();
  }
  authState.initialized = true;
  notify();

  supabase.auth.onAuthStateChange((event, nextSession) => {
    if (event === 'PASSWORD_RECOVERY') {
      authState.needsPasswordSetup = true;
    }
    const prevUserId = authState.user?.id || null;
    const nextUserId = nextSession?.user?.id || null;
    authState.user = nextSession?.user ?? null;

    if (nextUserId && nextUserId !== prevUserId) {
      // Defer API call outside the auth callback to avoid Supabase navigator lock contention
      setTimeout(() => {
        void refreshAdminContext().then(notify);
      }, 0);
    } else if (!nextUserId && prevUserId) {
      authState.profile = null;
      authState.groups = [];
      loadedForUserId = null;
      inflightContextPromise = null;
      notify();
    }
  });
}

export async function signIn(email, password) {
  if (!supabase) {
    throw new Error(
      'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/client/.env.'
    );
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  authState.user = data.user;
  await refreshAdminContext({ force: true });
  notify();
  return data;
}

export async function signInWithGoogle() {
  if (!supabase) {
    throw new Error(
      'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/client/.env.'
    );
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (error) throw error;
  return data;
}

export async function sendPasswordSetupEmail(email) {
  const redirectTo = `${window.location.origin}/?view=set-password`;
  await api.requestPasswordReset(String(email || '').trim(), redirectTo);
}

export async function updateOwnPassword(newPassword) {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }
  const { data, error } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (error) throw error;
  authState.needsPasswordSetup = false;
  if (data?.user) {
    authState.user = data.user;
    await refreshAdminContext();
  }
  notify();
  return data;
}

export async function signOut() {
  clearApiCache();
  if (supabase) {
    await supabase.auth.signOut();
  }
  authState.user = null;
  authState.profile = null;
  authState.groups = [];
  loadedForUserId = null;
  inflightContextPromise = null;
  notify();
}
