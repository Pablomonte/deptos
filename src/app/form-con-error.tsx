"use client";
// Patrón Next 16 para errores esperados: la action retorna { error } (no throw)
// y useActionState lo muestra junto al formulario (doc local: error-handling).
import { useActionState } from "react";

export interface EstadoAccion {
  error: string | null;
  /** Mensaje de éxito opcional (p. ej. resultado de una acción manual). */
  mensaje?: string | null;
}

export function FormConError({
  action,
  children,
  className,
  confirmar,
}: {
  action: (prev: EstadoAccion, formData: FormData) => Promise<EstadoAccion>;
  children: React.ReactNode;
  className?: string;
  /** Texto de confirmación previa (para acciones destructivas). */
  confirmar?: string;
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });

  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirmar && !window.confirm(confirmar)) e.preventDefault();
      }}
    >
      {children}
      {pending && <span className="text-slate-500">…</span>}
      {state.error && (
        <p className="w-full rounded-lg bg-red-100 px-3 py-1.5 text-sm text-red-800">⚠ {state.error}</p>
      )}
      {!state.error && state.mensaje && (
        <p className="w-full rounded-lg bg-green-100 px-3 py-1.5 text-sm text-green-800">✓ {state.mensaje}</p>
      )}
    </form>
  );
}
