import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAutomations } from '../../context/AutomationContext';
import { CheckCircle2, Info, AlertTriangle, AlertCircle, X } from 'lucide-react';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useAutomations();

  const getIcon = (type: string) => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-[#5BA878]" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-[#D99B43]" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-[#E06D6D]" />;
      case 'info':
      default:
        return <Info className="w-4 h-4 text-[#EAB7A4]" />;
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto bg-[#191716]/95 backdrop-blur-xl border border-[#302A28] hover:border-[#EAB7A4]/40 rounded-xl p-3.5 shadow-modal flex items-start gap-3 transition-colors"
          >
            <div className="mt-0.5 shrink-0">
              {getIcon(toast.type)}
            </div>
            <div className="flex-1 text-xs text-[#F5F0ED] leading-relaxed font-normal">
              {toast.message}
            </div>
            <button
              onClick={() => removeToast(toast.id)}
              className="text-[#A49B97] hover:text-[#F5F0ED] transition-colors p-0.5 -mr-1"
              aria-label="Dismiss toast"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
