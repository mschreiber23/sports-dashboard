import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { hasAuthCallback, readAuthCallback, siteRedirectUrl } from '../utils/emailConfirm';

const AuthContext = createContext(null);
const CALLBACK_ERROR_KEY = 'auth_callback_error';

async function consumeEmailLink(callback) {
  try {
    if (callback.accessToken && callback.refreshToken) {
      const { error } = await supabase.auth.setSession({
        access_token: callback.accessToken,
        refresh_token: callback.refreshToken,
      });
      if (error) throw error;
      return;
    }
    if (callback.tokenHash && callback.type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: callback.tokenHash,
        type: callback.type,
      });
      if (error) throw error;
      return;
    }
    if (callback.code) {
      const { error } = await supabase.auth.exchangeCodeForSession(callback.code);
      if (error) throw error;
      return;
    }
    if (callback.error) {
      try { sessionStorage.setItem(CALLBACK_ERROR_KEY, callback.error); } catch { /* private mode */ }
    }
  } catch (err) {
    const message = err?.message || callback.error || 'That confirmation link did not finish.';
    try { sessionStorage.setItem(CALLBACK_ERROR_KEY, message); } catch { /* private mode */ }
  }
}

function cleanAuthUrl() {
  const url = new URL(window.location.href);
  ['token_hash', 'type', 'code', 'error', 'error_code', 'error_description'].forEach((key) => {
    url.searchParams.delete(key);
  });
  const hash = url.hash.replace(/^#/, '');
  if (!hash || hash === '/' || /access_token|refresh_token|error=|error_description/.test(hash)) {
    url.hash = '#/';
  }
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(undefined); // undefined = still loading
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    // onAuthStateChange fires INITIAL_SESSION synchronously on mount in Supabase JS v2,
    // which includes the persisted/refreshed token from localStorage.
    // It also handles TOKEN_REFRESHED, SIGNED_IN, SIGNED_OUT automatically.
    let linkReady = !hasAuthCallback(readAuthCallback(window.location.href));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mountedRef.current || !linkReady) return;
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const callback = readAuthCallback(window.location.href);
    const finishLink = hasAuthCallback(callback)
      ? consumeEmailLink(callback).finally(() => {
        cleanAuthUrl();
        linkReady = true;
      })
      : Promise.resolve();

    finishLink.then(() => supabase.auth.getSession()).then(({ data: { session } }) => {
      if (!mountedRef.current) return;
      setUser(u => u === undefined ? (session?.user ?? null) : u);
      setLoading(false);
    }).catch(() => {
      if (mountedRef.current) setLoading(false);
    });

    return () => {
      mountedRef.current = false;
      subscription.unsubscribe();
    };
  }, []);

  const signUp = async (email, password) => {
    const redirect = siteRedirectUrl();
    let { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirect },
    });
    if (error && /redirect/i.test(error.message || '')) {
      ({ error } = await supabase.auth.signUp({ email, password }));
    }
    if (error) throw error;
  };

  const signIn = async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
