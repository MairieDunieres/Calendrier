import { createContext, useContext, useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';

const AuthContext = createContext();

const STORED_CREDENTIALS_KEY = 'dunieres_auth_credentials';
const LEGACY_CREDENTIALS_KEY = 'dunieres_admin_credentials';

export const ADMIN_EMAIL = 'admin@admin.fr';
export const COUNCIL_EMAIL = 'conseil@dunieres.fr';

function deriveRole(session) {
  const email = session?.user?.email?.toLowerCase() || '';
  if (email === ADMIN_EMAIL) return 'admin';
  if (email === COUNCIL_EMAIL) return 'council';
  return 'public';
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const autoLoginAttempted = useRef(false);

  const silentReLogin = async () => {
    try {
      const stored =
        localStorage.getItem(STORED_CREDENTIALS_KEY) ||
        localStorage.getItem(LEGACY_CREDENTIALS_KEY);
      if (!stored) return null;

      const { email, password } = JSON.parse(stored);
      if (!email || !password) return null;

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        localStorage.removeItem(STORED_CREDENTIALS_KEY);
        localStorage.removeItem(LEGACY_CREDENTIALS_KEY);
        return null;
      }

      // Migrate legacy key if needed
      localStorage.setItem(STORED_CREDENTIALS_KEY, JSON.stringify({ email, password }));
      return data.session;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      const {
        data: { session: existingSession },
      } = await supabase.auth.getSession();

      if (existingSession) {
        setSession(existingSession);
        setLoading(false);
        return;
      }

      if (!autoLoginAttempted.current) {
        autoLoginAttempted.current = true;
        const restoredSession = await silentReLogin();
        if (restoredSession) {
          setSession(restoredSession);
          setLoading(false);
          return;
        }
      }

      setSession(null);
      setLoading(false);
    };

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  const login = async (password, targetRole = 'council') => {
    const email = targetRole === 'admin' ? ADMIN_EMAIL : COUNCIL_EMAIL;
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;

    localStorage.setItem(
      STORED_CREDENTIALS_KEY,
      JSON.stringify({ email, password })
    );
    return data;
  };

  const logout = async () => {
    localStorage.removeItem(STORED_CREDENTIALS_KEY);
    localStorage.removeItem(LEGACY_CREDENTIALS_KEY);
    await supabase.auth.signOut();
  };

  const role = deriveRole(session);
  const isAdmin = role === 'admin';
  const isCouncil = role === 'council';
  const isMember = isAdmin || isCouncil;

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user || null,
        role,
        isAdmin,
        isCouncil,
        isMember,
        loading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
