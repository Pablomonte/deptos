// Piezas de UI compartidas, sin estado: clases reutilizables, tablas y pills.
import Link from "next/link";
import { ordenarFilas, type FilaVencimiento, type OrdenFilas } from "@/domain/consultas";

// --- Clases reutilizables (dirección visual "sobrio profesional") ---
export const input =
  "rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 " +
  "outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30";
export const btnPrimary =
  "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-indigo-700";
export const btnGhost =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50";
export const btnDanger =
  "rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50";
export const card = "rounded-xl border border-slate-200 bg-white shadow-sm";
export const linkAccent = "font-medium text-indigo-600 transition hover:text-indigo-700";

export function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-base font-semibold text-slate-800">{titulo}</h2>
      {children}
    </section>
  );
}

export function Vacio({ texto }: { texto: string }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-slate-500">
      {texto}
    </p>
  );
}

const ESTILO_ESTADO: Record<string, string> = {
  // pagos
  SIN_PAGOS: "bg-slate-100 text-slate-600",
  PARCIAL: "bg-amber-100 text-amber-800",
  PAGADO: "bg-green-100 text-green-800",
  ANULADO: "bg-slate-100 text-slate-500 line-through",
  // comprobantes
  PENDIENTE: "bg-amber-100 text-amber-800",
  PRESENTADO: "bg-blue-100 text-blue-800",
  VERIFICADO: "bg-green-100 text-green-800",
  RECHAZADO: "bg-red-100 text-red-800",
  // contratos
  VIGENTE: "bg-green-100 text-green-800",
  FINALIZADO: "bg-slate-100 text-slate-600",
  RESCINDIDO: "bg-red-100 text-red-800",
  // ingesta
  PROCESADO: "bg-green-100 text-green-800",
  DESCARTADO: "bg-slate-100 text-slate-500",
  REVISION: "bg-amber-100 text-amber-800",
};

export function Badge({ valor }: { valor: string }) {
  return (
    <span
      className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${ESTILO_ESTADO[valor] ?? "bg-slate-100 text-slate-600"}`}
    >
      {valor}
    </span>
  );
}

// Barra de prioridad a la izquierda de cada fila, derivada de la fecha y el pago.
function barraPrioridad(fila: FilaVencimiento, hoy?: string): string {
  if (!hoy) return "border-l-2 border-l-transparent";
  const pagadoOAnulado = fila.estadoPago === "PAGADO" || fila.estadoPago === "ANULADO";
  if (pagadoOAnulado) return "border-l-2 border-l-transparent";
  if (fila.fechaVencimiento < hoy) return "border-l-2 border-l-red-500"; // en mora
  // por vencer dentro de 15 días → ámbar
  const limite = new Date(`${hoy}T00:00:00`);
  limite.setDate(limite.getDate() + 15);
  if (fila.fechaVencimiento <= limite.toISOString().slice(0, 10))
    return "border-l-2 border-l-amber-400";
  return "border-l-2 border-l-transparent";
}

/** Encabezado que ordena las listas del dashboard vía ?orden= (sin JS de cliente). */
function ThOrden({ titulo, valor, actual }: { titulo: string; valor: OrdenFilas; actual: OrdenFilas }) {
  const activo = valor === actual;
  return (
    <th className="px-4 py-2.5 font-semibold" aria-sort={activo ? "ascending" : undefined}>
      <Link
        href={`/?orden=${valor}`}
        scroll={false}
        title={`Ordenar por ${titulo.toLowerCase()}`}
        className={`transition hover:text-indigo-700 ${activo ? "text-indigo-600" : ""}`}
      >
        {titulo} <span aria-hidden>{activo ? "▲" : "↕"}</span>
      </Link>
    </th>
  );
}

export function TablaVencimientos({
  filas,
  hoy,
  orden,
}: {
  filas: FilaVencimiento[];
  hoy?: string;
  orden: OrdenFilas;
}) {
  if (filas.length === 0) return <Vacio texto="Nada por acá." />;
  return (
    <div className={`overflow-hidden ${card}`}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <ThOrden titulo="Inmueble" valor="inmueble" actual={orden} />
            <ThOrden titulo="Tipo" valor="tipo" actual={orden} />
            <th className="px-4 py-2.5 font-semibold">Período</th>
            <ThOrden titulo="Vence" valor="fecha" actual={orden} />
            <th className="px-4 py-2.5 text-right font-semibold">Monto</th>
            <th className="px-4 py-2.5 text-right font-semibold">Pago</th>
            <th className="px-4 py-2.5 text-right font-semibold">Comprobante</th>
          </tr>
        </thead>
        <tbody>
          {ordenarFilas(filas, orden).map((f) => {
            const monto = f.montoFacturado ?? f.montoEsperado;
            return (
              <tr
                key={f.id}
                className={`border-b border-slate-100 last:border-0 even:bg-slate-100/70 ${barraPrioridad(f, hoy)}`}
              >
                <td className="px-4 py-3 font-medium text-slate-800">{f.inmuebleAlias}</td>
                <td className="px-4 py-3 text-slate-600">{f.tipo}</td>
                <td className="px-4 py-3 text-slate-600">{f.periodoLabel}</td>
                <td className="num px-4 py-3 text-slate-600">{f.fechaVencimiento}</td>
                <td className="num px-4 py-3 text-right font-semibold text-slate-800">
                  {monto ? (
                    `${monto} ${f.moneda}`
                  ) : (
                    <span className="font-sans font-normal text-slate-400">sin factura</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <Badge valor={f.estadoPago} />
                </td>
                <td className="px-4 py-3 text-right">
                  {f.comprobanteEstado === "NO_REQUIERE" ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <Badge valor={f.comprobanteEstado} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
