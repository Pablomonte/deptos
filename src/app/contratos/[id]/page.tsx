import { notFound } from "next/navigation";
import { toIso } from "@/domain/fechas";
import { prisma } from "@/lib/db";
import {
  actualizarContratoAction,
  actualizarObligacionAction,
  aplicarAjusteAction,
  crearAjusteManualAction,
  desactivarObligacionAction,
  eliminarAjusteAction,
  eliminarObligacionAction,
  finalizarContratoAction,
} from "../../acciones";
import { FormConError } from "../../form-con-error";
import { Badge, Seccion, btnDanger, btnGhost, btnPrimary, card, input } from "../../ui";
import { ObligacionCrearForm } from "./obligacion-form";

export const dynamic = "force-dynamic";

export default async function ContratoDetalle(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const contrato = await prisma.contrato.findUnique({
    where: { id },
    include: {
      inmueble: { include: { cuentasServicio: true } },
      inquilinos: { include: { inquilino: true } },
      obligaciones: { include: { cuentaServicio: true } },
      ajustes: { orderBy: { fechaEfectiva: "asc" } },
    },
  });
  if (!contrato) notFound();

  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">
        {contrato.inmueble.alias} — {contrato.inquilinos.map((i) => i.inquilino.nombre).join(", ")}
      </h1>
      <p className="mb-4 text-slate-500">
        {toIso(contrato.fechaInicio)} → {toIso(contrato.fechaFin)} · alquiler inicial{" "}
        {Number(contrato.montoAlquilerInicial).toFixed(2)} {contrato.monedaAlquiler} · ajuste{" "}
        {contrato.indicePactado}
        {contrato.periodicidadAjusteMeses ? ` cada ${contrato.periodicidadAjusteMeses} meses` : ""} ·{" "}
        <Badge valor={contrato.estado} />
      </p>

      <details className="mb-4">
        <summary className="cursor-pointer font-medium text-indigo-600">editar contrato</summary>
        <FormConError action={actualizarContratoAction} className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <input type="hidden" name="contratoId" value={contrato.id} />
          <label>
            inicio <input name="fechaInicio" type="date" defaultValue={toIso(contrato.fechaInicio)} required className={input} />
          </label>
          <label>
            fin <input name="fechaFin" type="date" defaultValue={toIso(contrato.fechaFin)} required className={input} />
          </label>
          <select name="destino" defaultValue={contrato.destino} className={input}>
            <option>VIVIENDA</option>
            <option>COMERCIAL</option>
            <option>TEMPORARIO</option>
          </select>
          <select name="monedaAlquiler" defaultValue={contrato.monedaAlquiler} className={input}>
            <option>ARS</option>
            <option>USD</option>
          </select>
          <label>
            monto inicial{" "}
            <input
              name="montoAlquilerInicial"
              defaultValue={Number(contrato.montoAlquilerInicial).toFixed(2)}
              required
              className={`${input} w-28`}
            />
          </label>
          <label>
            día venc.{" "}
            <input
              name="diaVencimientoAlquiler"
              type="number"
              min={1}
              max={31}
              defaultValue={contrato.diaVencimientoAlquiler}
              className={`${input} w-16`}
            />
          </label>
          <select name="indicePactado" defaultValue={contrato.indicePactado} className={input}>
            <option>ICL</option>
            <option>IPC</option>
            <option>MANUAL</option>
            <option>NINGUNO</option>
          </select>
          <label>
            ajuste c/{" "}
            <input
              name="periodicidadAjusteMeses"
              type="number"
              min={1}
              defaultValue={contrato.periodicidadAjusteMeses ?? ""}
              placeholder="meses"
              className={`${input} w-16`}
            />
          </label>
          <button className={btnPrimary}>Guardar</button>
          <span className="w-full text-xs text-slate-500">
            Corregir el monto inicial recalcula las propuestas de ajuste desde el nuevo valor: las
            aplicadas siguen aplicadas y reescriben sus alquileres futuros impagos. Los alquileres ya
            materializados anteriores al primer ajuste conservan su monto.
          </span>
        </FormConError>
        {contrato.estado === "VIGENTE" && (
          <FormConError
            action={finalizarContratoAction}
            className="mt-2"
            confirmar="¿Finalizar el contrato? Desactiva sus obligaciones y deja de materializar."
          >
            <input type="hidden" name="contratoId" value={contrato.id} />
            <button className={btnDanger}>
              Finalizar contrato
            </button>
          </FormConError>
        )}
      </details>

      <Seccion titulo="Obligaciones">
        <div className={`overflow-hidden ${card}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2.5 font-semibold">Tipo</th>
              <th className="px-3 py-2.5 font-semibold">Cuenta</th>
              <th className="px-3 py-2.5 font-semibold">Paga</th>
              <th className="px-3 py-2.5 font-semibold">A cargo de</th>
              <th className="px-3 py-2.5 font-semibold">Monto</th>
              <th className="px-3 py-2.5 font-semibold">Periodicidad</th>
              <th className="px-3 py-2.5 font-semibold">Día venc.</th>
              <th className="px-3 py-2.5 font-semibold">Comprobante</th>
              <th className="px-3 py-2.5"></th>
            </tr>
          </thead>
          <tbody>
            {contrato.obligaciones.map((o) => (
              <tr key={o.id} className={`border-b border-slate-100 last:border-0 even:bg-slate-100/70 ${o.activa ? "" : "text-slate-400 line-through"}`}>
                <td className="px-3 py-2.5">
                  {o.tipo}
                  {o.descripcion ? ` — ${o.descripcion}` : ""}
                </td>
                <td className="px-3 py-2.5">{o.cuentaServicio?.identificador ?? "—"}</td>
                <td className="px-3 py-2.5">{o.pagadorOperativo}</td>
                <td className="px-3 py-2.5">{o.aCargoDe}</td>
                <td className="px-3 py-2.5">
                  {o.montoTipo}
                  {o.montoEstimado ? ` (~${Number(o.montoEstimado).toFixed(2)})` : ""}
                </td>
                <td className="px-3 py-2.5">{o.periodicidad}</td>
                <td className="px-3 py-2.5">{o.diaVencimiento ?? "—"}</td>
                <td className="px-3 py-2.5">{o.requiereComprobante ? "requiere" : "—"}</td>
                <td className="px-3 py-2.5">
                  {o.activa ? (
                    <details>
                      <summary className="cursor-pointer font-medium text-indigo-600">editar</summary>
                      <FormConError action={actualizarObligacionAction} className="mt-1 flex flex-wrap items-center gap-1">
                        <input type="hidden" name="obligacionId" value={o.id} />
                        <label>
                          paga
                          <select name="pagadorOperativo" defaultValue={o.pagadorOperativo} className={input}>
                            <option>INQUILINO</option>
                            <option>PROPIETARIO</option>
                          </select>
                        </label>
                        <label>
                          a cargo
                          <select name="aCargoDe" defaultValue={o.aCargoDe} className={input}>
                            <option>INQUILINO</option>
                            <option>PROPIETARIO</option>
                          </select>
                        </label>
                        {o.tipo === "ALQUILER" && (
                          <label>
                            día{" "}
                            <input name="diaVencimiento" type="number" min={1} max={31} defaultValue={o.diaVencimiento ?? ""} className={`${input} w-14`} />
                          </label>
                        )}
                        <label>
                          alerta{" "}
                          <input name="diasAlertaPrevia" type="number" min={0} max={60} defaultValue={o.diasAlertaPrevia} className={`${input} w-14`} />
                        </label>
                        <label className="flex items-center gap-1">
                          <input type="checkbox" name="requiereComprobante" defaultChecked={o.requiereComprobante} /> comprobante
                        </label>
                        <button className={btnPrimary}>Guardar</button>
                        <span className="w-full text-xs text-slate-500">
                          Los cambios afectan solo períodos futuros; los vencimientos existentes no se tocan.
                        </span>
                      </FormConError>
                      <div className="mt-1 flex gap-1">
                        <FormConError
                          action={desactivarObligacionAction}
                          confirmar="¿Desactivar? No materializa más períodos; los vencimientos existentes quedan."
                        >
                          <input type="hidden" name="obligacionId" value={o.id} />
                          <button className={btnGhost}>Desactivar</button>
                        </FormConError>
                        <FormConError
                          action={eliminarObligacionAction}
                          confirmar="¿Borrar la obligación y sus vencimientos sin facturar? Solo procede si no tiene facturas, pagos ni comprobantes; si tiene historial, desactivala."
                        >
                          <input type="hidden" name="obligacionId" value={o.id} />
                          <button className={btnDanger}>
                            Eliminar
                          </button>
                        </FormConError>
                      </div>
                    </details>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span>inactiva</span>
                      <FormConError
                        action={eliminarObligacionAction}
                        confirmar="¿Borrar la obligación y sus vencimientos sin facturar? Solo procede si no tiene facturas, pagos ni comprobantes."
                      >
                        <input type="hidden" name="obligacionId" value={o.id} />
                        <button className={btnDanger}>
                          Eliminar
                        </button>
                      </FormConError>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        <ObligacionCrearForm
          contratoId={contrato.id}
          cuentas={contrato.inmueble.cuentasServicio.map((c) => ({
            id: c.id,
            proveedor: c.proveedor,
            identificador: c.identificador,
          }))}
        />
      </Seccion>

      <Seccion titulo="Ajustes de alquiler">
        {contrato.ajustes.length === 0 ? (
          <p className="mb-2 text-slate-500">Sin ajustes todavía.</p>
        ) : (
          <div className={`mb-3 overflow-hidden ${card}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Efectivo desde</th>
                <th className="px-4 py-2.5 font-semibold">Índice</th>
                <th className="px-4 py-2.5 font-semibold">Coeficiente</th>
                <th className="px-4 py-2.5 font-semibold">Anterior → Nuevo</th>
                <th className="px-4 py-2.5 font-semibold">Estado</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {contrato.ajustes.map((a) => (
                <tr key={a.id} className="border-b border-slate-100 last:border-0 even:bg-slate-100/70">
                  <td className="num px-3 py-2.5">{toIso(a.fechaEfectiva)}</td>
                  <td className="px-3 py-2.5">{a.indiceUsado}</td>
                  <td className="num px-3 py-2.5">{a.coeficiente?.toString() ?? "—"}</td>
                  <td className="num px-3 py-2.5">
                    {Number(a.montoAnterior).toFixed(2)} → {Number(a.montoNuevo).toFixed(2)} {a.moneda}
                  </td>
                  <td className="px-3 py-2.5">
                    {a.aplicado ? (
                      "✓ aplicado"
                    ) : (
                      <FormConError
                        action={aplicarAjusteAction}
                        confirmar="¿Aplicar el ajuste? Actualiza los alquileres futuros impagos."
                      >
                        <input type="hidden" name="ajusteId" value={a.id} />
                        <button className={btnPrimary}>Aplicar</button>
                      </FormConError>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <FormConError
                      action={eliminarAjusteAction}
                      confirmar={
                        a.aplicado
                          ? "¿Eliminar este ajuste aplicado? Los alquileres impagos vuelven al monto sin él (los pagados quedan)."
                          : "¿Eliminar esta propuesta de ajuste?"
                      }
                    >
                      <input type="hidden" name="ajusteId" value={a.id} />
                      <button className={btnDanger}>Eliminar</button>
                    </FormConError>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}

        <FormConError
          action={crearAjusteManualAction}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <input type="hidden" name="contratoId" value={contrato.id} />
          <span className="font-medium">Ajuste manual</span>
          <label>
            desde <input name="fechaEfectiva" type="date" required className={input} />
          </label>
          <input name="montoNuevo" placeholder="nuevo monto *" required className={input} />
          <input name="notas" placeholder="notas" className={input} />
          <button className={btnPrimary}>Proponer</button>
        </FormConError>
      </Seccion>
    </main>
  );
}
