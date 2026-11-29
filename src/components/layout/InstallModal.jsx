import { X, Share, MoreVertical, PlusSquare, Download } from 'lucide-react';

export default function InstallModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isAndroid = /android/i.test(navigator.userAgent);

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-[100] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="bg-blue-100 p-2 rounded-lg text-blue-600">
              <Download size={22} />
            </div>
            <h2 className="text-lg font-bold text-slate-800">Installer l&apos;application</h2>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 transition-colors p-1"
            aria-label="Fermer"
          >
            <X size={22} />
          </button>
        </div>

        <div className="p-5 space-y-6 overflow-y-auto max-h-[65vh]">
          <p className="text-sm text-slate-600 bg-blue-50 p-3 rounded-lg border border-blue-100">
            L&apos;installation se fait <strong>depuis votre navigateur</strong>. Suivez les étapes ci-dessous selon votre appareil :
          </p>

          {isIOS ? (
            <>
              <IOSInstructions />
              <details className="group">
                <summary className="text-sm font-medium text-slate-400 cursor-pointer hover:text-slate-600 transition-colors">
                  Vous êtes sur Android ?
                </summary>
                <div className="mt-3">
                  <AndroidInstructions />
                </div>
              </details>
            </>
          ) : isAndroid ? (
            <>
              <AndroidInstructions />
              <details className="group">
                <summary className="text-sm font-medium text-slate-400 cursor-pointer hover:text-slate-600 transition-colors">
                  Vous êtes sur iPhone ?
                </summary>
                <div className="mt-3">
                  <IOSInstructions />
                </div>
              </details>
            </>
          ) : (
            <>
              <PCInstructions />
              <details className="group">
                <summary className="text-sm font-medium text-slate-400 cursor-pointer hover:text-slate-600 transition-colors">
                  Sur téléphone ?
                </summary>
                <div className="mt-3 space-y-4">
                  <AndroidInstructions />
                  <IOSInstructions />
                </div>
              </details>
            </>
          )}

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="text-xs text-amber-800">
              <strong>Astuce :</strong> Si l&apos;option « Installer » n&apos;apparaît pas, essayez d&apos;ouvrir cette page dans un <strong>onglet de navigation privée</strong>, ou effacez le cache de votre navigateur.
            </p>
          </div>
        </div>

        <div className="p-5 bg-slate-50 border-t border-slate-100">
          <button
            onClick={onClose}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-200 transition-all active:scale-95"
          >
            J&apos;ai compris
          </button>
        </div>
      </div>
    </div>
  );
}

function AndroidInstructions() {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
        Android (Chrome)
      </h3>
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
        <ol className="space-y-3 text-sm text-slate-700">
          <Step n={1}>
            Appuyez sur les <Tag><MoreVertical size={13} /> trois points</Tag> en haut à droite du navigateur.
          </Step>
          <Step n={2}>
            Appuyez sur <strong>« Installer l&apos;application »</strong>.
          </Step>
          <Step n={3}>
            Confirmez en appuyant sur <strong>« Installer »</strong>. L&apos;icône apparaîtra dans vos applications.
          </Step>
        </ol>
      </div>
    </div>
  );
}

function IOSInstructions() {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
        iPhone / iPad (Safari)
      </h3>
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
        <ol className="space-y-3 text-sm text-slate-700">
          <Step n={1}>
            Ouvrez cette page dans <strong>Safari</strong> (pas Chrome ni autre).
          </Step>
          <Step n={2}>
            Appuyez sur <Tag><Share size={13} /> Partager</Tag> en bas de l&apos;écran.
          </Step>
          <Step n={3}>
            Faites défiler et appuyez sur <Tag><PlusSquare size={13} /> Sur l&apos;écran d&apos;accueil</Tag>.
          </Step>
          <Step n={4}>
            Appuyez sur <strong>« Ajouter »</strong> en haut à droite.
          </Step>
        </ol>
      </div>
    </div>
  );
}

function PCInstructions() {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
        Ordinateur
      </h3>
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
        <ol className="space-y-3 text-sm text-slate-700">
          <Step n={1}>
            Cherchez l&apos;icône <Tag><Download size={13} /> d&apos;installation</Tag> dans la barre d&apos;adresse (à droite de l&apos;URL).
          </Step>
          <Step n={2}>
            Cliquez dessus puis sur <strong>« Installer »</strong>.
          </Step>
        </ol>
      </div>
    </div>
  );
}

function Step({ n, children }) {
  return (
    <li className="flex gap-3">
      <span className="flex-shrink-0 w-6 h-6 bg-white border border-slate-200 rounded-full flex items-center justify-center text-xs font-bold text-blue-600 shadow-sm">
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}

function Tag({ children }) {
  return (
    <strong className="inline-flex items-center gap-1 bg-white px-1.5 py-0.5 rounded border border-slate-200 text-blue-600 text-xs whitespace-nowrap">
      {children}
    </strong>
  );
}
