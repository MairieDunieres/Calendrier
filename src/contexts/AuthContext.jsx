import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

const AuthContext = createContext();

const LEGACY_KEYS = ['dunieres_auth_credentials', 'dunieres_admin_credentials'];

export const ADMIN_EMAIL = 'admin@admin.fr';
export const COUNCIL_EMAIL = 'conseil@dunieres.fr';

function deriveRole(session) {
  const email = session?.user?.email?.toLowerCase() || '';
  if (email === ADMIN_EMAIL) return 'admin';
  if (email === COUNCIL_EMAIL) return 'council';
  return 'public';
}

function purgeLegacyCredentials() {
  try {
    LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignore storage errors (e.g. restricted private browsing)
  }
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Supprime définitivement tout ancien mot de passe éventuellement stocké en clair
    purgeLegacyCredentials();

    const initAuth = async () => {
      const {
        data: { session: existingSession },
      } = await supabase.auth.getSession();

      setSession(existingSession || null);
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
    if (data?.session) {
      setSession(data.session);
    }
    purgeLegacyCredentials();
    return data;
  };

  const logout = async () => {
    purgeLegacyCredentials();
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
