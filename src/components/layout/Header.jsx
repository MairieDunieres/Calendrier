import { useState, useEffect, useRef } from 'react';
import { LogOut, Lock, Shield, Users, LogIn, Settings } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useEvents } from '../../hooks/useEvents';
import { useToast } from '../../contexts/ToastContext';

export default function Header({ isAdminMode }) {
  const { isAdmin, isCouncil, isMember, logout, login, loading: authLoading } = useAuth();
  const { events } = useEvents();
  const { addToast } = useToast();

  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginTab, setLoginTab] = useState('council'); // 'council' | 'admin'
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const justLoggedInAdminRef = useRef(false);

  const pendingCount = events?.filter((e) => e.status === 'pending').length || 0;

  useEffect(() => {
    if (isAdmin) {
      justLoggedInAdminRef.current = false;
      return;
    }
    const checkAdminHash = () => {
      if (
        !authLoading &&
        !isAdmin &&
        !justLoggedInAdminRef.current &&
        window.location.hash === '#admin'
      ) {
        setLoginTab('admin');
        setPassword('');
        setLoginError('');
        setShowLoginModal(true);
      }
    };
    checkAdminHash();
    window.addEventListener('hashchange', checkAdminHash);
    return () => window.removeEventListener('hashchange', checkAdminHash);
  }, [authLoading, isAdmin]);

  useEffect(() => {
    if (!showLoginModal || isAdmin) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowLoginModal(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showLoginModal, isAdmin]);

  const openLoginModal = (defaultTab = 'council') => {
    setLoginTab(defaultTab);
    setPassword('');
    setLoginError('');
    setShowLoginModal(true);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!password) {
      setLoginError('Veuillez saisir le mot de passe.');
      return;
    }
    setLoginError('');
    setSubmitting(true);
    try {
      await login(password, loginTab);
      if (loginTab === 'admin') {
        justLoggedInAdminRef.current = true;
      }
      setShowLoginModal(false);
      setPassword('');
      if (loginTab === 'admin') {
        window.location.hash = '#admin';
        addToast('Connecté en tant qu’Administrateur.', 'success');
      } else {
        window.location.hash = '';
        addToast('Connecté en tant que Conseil Municipal.', 'success');
      }
    } catch {
      setLoginError('Mot de passe incorrect.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    justLoggedInAdminRef.current = false;
    setShowLoginModal(false);
    await logout();
    window.location.hash = '';
    addToast('Vous êtes déconnecté.', 'info');
  };

  return (
    <>
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2">
          <div
            className="flex items-center gap-2.5 sm:gap-3 cursor-pointer min-w-0"
            onClick={() => {
              window.location.hash = isAdminMode && isAdmin ? '#public' : '';
            }}
          >
            <img
              src="/Calendrier/logo.png"
              alt="Mairie Dunières"
              className="h-9 sm:h-10 w-auto object-contain flex-shrink-0"
              onError={(e) => {
                e.currentTarget.src = 'logo.png';
              }}
            />
            <div className="min-w-0">
              <h1 className="font-bold text-base sm:text-xl text-slate-800 tracking-tight truncate">
                Calendrier Dunières
              </h1>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                Mairie &amp; Portail Citoyen
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            {isAdmin && (
              <>
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                  <Shield size={13} aria-hidden="true" />
                  Admin
                </span>
                {isAdminMode ? (
                  <button
                    onClick={() => {
                      window.location.hash = '#public';
                    }}
                    className="text-xs sm:text-sm font-medium px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
                  >
                    Vue Publique
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      window.location.hash = '#admin';
                    }}
                    className="relative text-xs sm:text-sm font-medium px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors flex items-center gap-1.5"
                  >
                    <Settings size={15} aria-hidden="true" />
                    <span>Espace Admin</span>
                    {pendingCount > 0 && (
                      <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                        {pendingCount}
                      </span>
                    )}
                  </button>
                )}
              </>
            )}

            {isCouncil && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <Users size={13} aria-hidden="true" />
                <span className="hidden sm:inline">Conseil Municipal</span>
                <span className="sm:hidden">Conseil</span>
              </span>
            )}

            {isMember ? (
              <button
                onClick={handleLogout}
                className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
                title="Déconnexion"
                aria-label="Déconnexion"
              >
                <LogOut size={19} aria-hidden="true" />
              </button>
            ) : (
              <button
                onClick={() => !authLoading && openLoginModal('council')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                title="Connexion Conseil Municipal ou Admin"
              >
                <LogIn size={16} aria-hidden="true" />
                <span>Accès Élus / Admin</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {showLoginModal && !isAdmin && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-title"
          onClick={() => setShowLoginModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6">
              <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 mb-4 mx-auto">
                <Lock size={24} aria-hidden="true" />
              </div>
              <h2 id="login-title" className="text-xl font-bold text-center text-slate-800 mb-4">
                Connexion
              </h2>

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-5" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginTab === 'council'}
                  onClick={() => {
                    setLoginTab('council');
                    setLoginError('');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-1.5 ${
                    loginTab === 'council'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  <Users size={15} aria-hidden="true" />
                  Conseil
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginTab === 'admin'}
                  onClick={() => {
                    setLoginTab('admin');
                    setLoginError('');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-1.5 ${
                    loginTab === 'admin'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  <Shield size={15} aria-hidden="true" />
                  Admin
                </button>
              </div>

              <p className="text-xs text-slate-500 text-center mb-4">
                {loginTab === 'council'
                  ? 'Accès réservé aux élus pour voir les réunions internes, créer des événements et indiquer leur présence.'
                  : 'Accès administrateur complet (validation, modification, suppression et paramètres).'}
              </p>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 mb-1">
                    Mot de passe {loginTab === 'council' ? 'Conseil Municipal' : 'Administrateur'}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                    placeholder="••••••••"
                    autoFocus
                  />
                  {loginError && (
                    <p className="text-red-500 text-sm mt-1.5" role="alert">
                      {loginError}
                    </p>
                  )}
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowLoginModal(false)}
                    className="flex-1 px-4 py-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg font-medium transition-colors"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 px-4 py-2 text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg font-medium transition-colors"
                  >
                    {submitting ? 'Connexion...' : 'Connexion'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
