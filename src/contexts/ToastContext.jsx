import { createContext, useContext, useState, useCallback } from 'react';
import { X, CheckCircle, AlertCircle, Info } from 'lucide-react';

const ToastContext = createContext();

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'success', duration = 4000) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none" aria-live="polite">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onClose={() => removeToast(toast.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
};

const TOAST_STYLES = {
  success: {
    bg: 'bg-green-50 border-green-200',
    icon: <CheckCircle size={20} className="text-green-600 flex-shrink-0" aria-hidden="true" />,
    text: 'text-green-800',
  },
  error: {
    bg: 'bg-red-50 border-red-200',
    icon: <AlertCircle size={20} className="text-red-600 flex-shrink-0" aria-hidden="true" />,
    text: 'text-red-800',
  },
  info: {
    bg: 'bg-blue-50 border-blue-200',
    icon: <Info size={20} className="text-blue-600 flex-shrink-0" aria-hidden="true" />,
    text: 'text-blue-800',
  },
};

function ToastItem({ toast, onClose }) {
  const style = TOAST_STYLES[toast.type] || TOAST_STYLES.info;

  return (
    <div
      className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border ${style.bg} toast-slide-in max-w-sm`}
      role="alert"
    >
      {style.icon}
      <p className={`text-sm font-medium flex-grow ${style.text}`}>{toast.message}</p>
      <button
        onClick={onClose}
        className="text-slate-400 hover:text-slate-600 p-0.5 flex-shrink-0"
        aria-label="Fermer la notification"
      >
        <X size={16} />
      </button>
    </div>
  );
}

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    return { addToast: (msg) => window.alert(msg) };
  }
  return context;
};
