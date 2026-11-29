import { useState, useEffect, useRef } from 'react';
import PublicView from './components/PublicView';
import AdminView from './components/admin/AdminView';
import Header from './components/layout/Header';
import InstallModal from './components/layout/InstallModal';
import { useAuth } from './contexts/AuthContext';

function App() {
  const { isAdmin, loading: authLoading } = useAuth();
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isInstalled, setIsInstalled] = useState(
    () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean(window.navigator.standalone)
  );
  const deferredPromptRef = useRef(null);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash === '#admin') {
        setIsAdminMode(isAdmin);
      } else if (hash === '#public') {
        setIsAdminMode(false);
      } else {
        setIsAdminMode(isAdmin);
      }
    };

    if (!authLoading) {
      handleHashChange();
    }

    window.addEventListener('hashchange', handleHashChange);

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      deferredPromptRef.current = e;
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    const handleAppInstalled = () => {
      setIsInstalled(true);
      deferredPromptRef.current = null;
    };
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [isAdmin, authLoading]);

  const handleInstall = async () => {
    if (deferredPromptRef.current) {
      try {
        deferredPromptRef.current.prompt();
        const { outcome } = await deferredPromptRef.current.userChoice;
        if (outcome === 'accepted') {
          deferredPromptRef.current = null;
        }
      } catch {
        deferredPromptRef.current = null;
        setIsInstallModalOpen(true);
      }
    } else {
      setIsInstallModalOpen(true);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Header isAdminMode={isAdminMode} />
      <main className="flex-grow w-full max-w-7xl mx-auto px-3 sm:px-4 py-2 sm:py-5">
        {isAdminMode && isAdmin ? <AdminView /> : <PublicView />}
      </main>
      <footer className="py-3 text-center space-y-1.5">
        <div className="text-[10px] text-slate-400 select-none opacity-60">
          v2.0.0 — Dernière compilation le {__BUILD_DATE__}
        </div>
        {!isInstalled && (
          <button
            onClick={handleInstall}
            className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline transition-colors"
          >
            Installer l&apos;application sur mon téléphone
          </button>
        )}
      </footer>

      <InstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
      />
    </div>
  );
}

export default App;
