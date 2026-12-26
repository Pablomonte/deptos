import { prisma } from "@/lib/db";
import { hoyISO } from "@/lib/hoy";
import { toIso } from "@/domain/fechas";
import {
  anularVencimientoAction,
  eliminarPagoAction,
  registrarFacturaAction,
  registrarPagoAction,
  revisarComprobanteAction,
} from "../acciones";
import { FormConError } from "../form-con-error";
import { Badge, Vacio, btnDanger, btnGhost, btnPrimary, card, input, linkAccent } from "../ui";

export const dynamic = "force-dynamic";

export default async function VencimientosPage() {
  const hoy = hoyISO();
  const vencimientos = await prisma.vencimiento.findMany({
    orderBy: { fechaVencimiento: "asc" },
    include: {
      obligacion: true,
      contrato: { include: { inmueble: true } },
      aplicaciones: { include: { pago: { include: { archivos: true } } } },
    },
  });

  if (vencimientos.length === 0) {
    return (
      <main>
        <h1 className="mb-6 text-2xl font-bold tracking-tight">Vencimientos</h1>
        <Vacio texto="No hay vencimientos. Materializá desde el Dashboard." />
      </main>
    );
  }

  // Límite para "por vencer" (≤ 15 días): barra ámbar.
  const limiteProximo = new Date(`${hoy}T00:00:00`);
  limiteProximo.setDate(limiteProximo.getDate() + 15);
  const limiteProximoIso = limiteProximo.toISOString().slice(0, 10);

  return (
    <main>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Vencimientos</h1>
      <div className="flex flex-col gap-2">
        {vencimientos.map((v) => {
          const objetivo = v.montoFacturado ?? v.montoEsperado;
          const pagado = v.aplicaciones.reduce((acc, a) => acc + Number(a.monto), 0);
          const fechaIso = toIso(v.fechaVencimiento);
          const activo = v.estadoPago !== "PAGADO" && v.estadoPago !== "ANULADO";
          const vencido = fechaIso < hoy && activo;
          const proximo = !vencido && activo && fechaIso <= limiteProximoIso;
          const barra = vencido
            ? "border-l-4 border-l-red-500"
            : proximo
              ? "border-l-4 border-l-amber-400"
              : "border-l-4 border-l-transparent";
          return (
            <details key={v.id} className={`p-3 ${card} ${barra}`}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-3">
                <span className="font-semibold text-slate-800">{v.contrato.inmueble.alias}</span>
                <span className="text-slate-600">{v.obligacion.tipo}</span>
                <span className="text-slate-500">{v.periodoLabel}</span>
                <span className={vencido ? "font-semibold text-red-600" : "text-slate-600"}>
                  vence <span className="num">{fechaIso}</span>
                </span>
                <span className="num text-slate-800">
                  {objetivo ? `${objetivo.toFixed(2)} ${v.moneda}` : <span className="font-sans text-slate-400">sin factura</span>}
                  {pagado > 0 && ` · pagado ${pagado.toFixed(2)}`}
                </span>
                <Badge valor={v.estadoPago} />
                {v.comprobanteEstado !== "NO_REQUIERE" && <Badge valor={v.comprobanteEstado} />}
                {v.estadoPago === "ANULADO" && v.anulacionMotivo && (
                  <span className="text-slate-500">({v.anulacionMotivo})</span>
                )}
              </summary>

              <div className="mt-3 flex flex-col gap-3 border-t border-slate-100 pt-3">
                {/* Registrar pago */}
                {v.estadoPago !== "PAGADO" && v.estadoPago !== "ANULADO" && (
                  <FormConError action={registrarPagoAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="vencimientoId" value={v.id} />
                    <input type="hidden" name="moneda" value={v.moneda} />
                    <span className="w-28 font-medium">Registrar pago</span>
                    <input name="monto" placeholder="monto" required className={input} />
                    <input name="fecha" type="date" defaultValue={hoy} required className={input} />
                    <select name="medio" className={input}>
                      <option>TRANSFERENCIA</option>
                      <option>EFECTIVO</option>
                      <option>MERCADO_PAGO</option>
                      <option>DEBITO_AUTOMATICO</option>
                      <option>OTRO</option>
                    </select>
                    <select name="pagadoPor" defaultValue={v.pagadorOperativo} className={input}>
                      <option>INQUILINO</option>
                      <option>PROPIETARIO</option>
                    </select>
                    <button className={btnPrimary}>Guardar</button>
                  </FormConError>
                )}

                {/* Registrar factura (variables sin factura) */}
                {v.estadoFactura === "FACTURA_PENDIENTE" && v.estadoPago !== "ANULADO" && (
                  <FormConError action={registrarFacturaAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="vencimientoId" value={v.id} />
                    <span className="w-28 font-medium">Llegó factura</span>
                    <input name="monto" placeholder="monto real" required className={input} />
                    <input name="fechaVencimiento" type="date" className={input} title="solo si difiere" />
                    <button className={btnPrimary}>Guardar</button>
                  </FormConError>
                )}

                {/* Pagos y comprobantes */}
                {v.aplicaciones.length > 0 && (
                  <div>
                    <span className="font-medium">Pagos</span>
                    <ul className="mt-1 flex flex-col gap-1">
                      {v.aplicaciones.map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-2">
                          <span>
                            {toIso(a.pago.fecha)} · {Number(a.monto).toFixed(2)} {a.moneda} · {a.pago.medio} ·{" "}
                            {a.pago.pagadoPor}
                          </span>
                          {a.pago.archivos.map((arch) => (
                            <a
                              key={arch.id}
                              href={`/api/archivos/${arch.id}`}
                              className={linkAccent}
                            >
                              {arch.nombreOriginal}
                            </a>
                          ))}
                          {v.requiereComprobante && (
                            <form
                              action="/api/archivos/upload"
                              method="post"
                              encType="multipart/form-data"
                              className="flex items-center gap-1"
                            >
                              <input type="hidden" name="pagoId" value={a.pagoId} />
                              <input type="file" name="archivo" required className="text-xs" />
                              <button className={btnGhost}>Adjuntar comprobante</button>
                            </form>
                          )}
                          <FormConError
                            action={eliminarPagoAction}
                            confirmar={`¿Eliminar el pago de ${Number(a.pago.montoTotal).toFixed(2)} del ${toIso(a.pago.fecha)}? Se recalculan los estados.`}
                          >
                            <input type="hidden" name="pagoId" value={a.pagoId} />
                            <button className={btnDanger}>
                              Eliminar pago
                            </button>
                          </FormConError>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Revisión del comprobante */}
                {v.comprobanteEstado === "PRESENTADO" && (
                  <div className="flex items-center gap-2">
                    <span className="font-medium">Revisar comprobante:</span>
                    {(["VERIFICADO", "RECHAZADO"] as const).map((r) => (
                      <FormConError key={r} action={revisarComprobanteAction}>
                        <input type="hidden" name="vencimientoId" value={v.id} />
                        <input type="hidden" name="resultado" value={r} />
                        <button className={btnGhost}>{r}</button>
                      </FormConError>
                    ))}
                  </div>
                )}

                {/* Anular (solo sin pagos aplicados; el dominio lo valida) */}
                {v.estadoPago !== "ANULADO" && v.estadoPago !== "PAGADO" && (
                  <FormConError
                    action={anularVencimientoAction}
                    className="flex flex-wrap items-center gap-2"
                    confirmar="¿Anular este vencimiento? Sale de mora, deuda y reportes."
                  >
                    <input type="hidden" name="vencimientoId" value={v.id} />
                    <span className="w-28 text-slate-600">Anular</span>
                    <input name="motivo" placeholder="motivo *" required className={input} />
                    <button className={btnDanger}>
                      Anular vencimiento
                    </button>
                  </FormConError>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </main>
  );
}
