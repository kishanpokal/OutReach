import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useAppStore } from "../store/useAppStore";

export function ToastContainer() {
  const { toasts, dismissToast } = useAppStore();
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[340px] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-borderStrong bg-surface px-3.5 py-3 shadow-xl"
        >
          {toast.type === "success" && (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          )}
          {toast.type === "error" && (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          )}
          {toast.type === "info" && (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium text-textPrimary">{toast.title}</div>
            {toast.description && (
              <div className="mt-0.5 text-[11.5px] text-textSecondary">{toast.description}</div>
            )}
          </div>
          <button
            onClick={() => dismissToast(toast.id)}
            className="rounded p-0.5 text-textMuted hover:bg-hover hover:text-textPrimary"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
