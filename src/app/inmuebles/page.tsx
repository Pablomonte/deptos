import { toIso } from "@/domain/fechas";
import { prisma } from "@/lib/db";
import {
  actualizarCuentaAction,
  actualizarInmuebleAction,
  crearInmuebleAction,
  desactivarCuentaAction,
  desactivarInmuebleAction,
  eliminarCuentaAction,
  eliminarInmuebleAction,
} from "../acciones";
import { FormConError } from "../form-con-error";
import { Seccion, btnDanger, btnGhost, btnPrimary, card, input } from "../ui";
import { CuentaCrearForm } from "./cuenta-form";

export const dynamic = "force-dynamic";

export default async function InmueblesPage() {
  const inmuebles = await prisma.inmueble.findMany({
    include: { cuentasServicio: { orderBy: { proveedor: "asc" } } },
    orderBy: [{ activo: "desc" }, { alias: "asc" }],
  });

  return (
    <main>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Inmuebles</h1>

      <Seccion titulo="Nuevo inmueble">
        <form action={crearInmuebleAction} className={`flex flex-wrap items-center gap-2 p-4 ${card}`}>
          <input name="alias" placeholder="alias *" required className={input} />
          <input name="direccion" placeholder="dirección *" required className={input} />
          <input name="localidad" placeholder="localidad" className={input} />
          <select name="tipo" className={input}>
            <option>DEPARTAMENTO</option>
            <option>CASA</option>
            <option>LOCAL</option>
            <option>COCHERA</option>
            <option>OTRO</option>
          </select>
          <input name="partidaInmobiliaria" placeholder="partida ABL" className={input} />
          <button className={btnPrimary}>Crear</button>
        </form>
      </Seccion>

      {inmuebles.map((i) => (
        <Seccion key={i.id} titulo={`${i.alias} — ${i.direccion}${i.activo ? "" : " (inactivo)"}`}>
          <div className={`p-4 ${card} ${i.activo ? "" : "opacity-60"}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-2 py-2 font-semibold">Proveedor</th>
                  <th className="px-2 py-2 font-semibold">Identificador</th>
                  <th className="px-2 py-2 font-semibold">Titular</th>
                  <th className="px-2 py-2 font-semibold">Renovación póliza</th>
                  <th className="px-2 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {i.cuentasServicio.map((c) => (
                  <tr key={c.id} className={`border-b border-slate-100 align-top ${c.activo ? "" : "text-slate-400 line-through"}`}>
                    <td className="px-2 py-2.5 font-medium text-slate-800">
                      {c.proveedor}
                      {c.nombreProveedor ? ` (${c.nombreProveedor})` : ""}
                    </td>
                    <td className="num px-2 py-2.5 text-slate-600">{c.identificador}</td>
                    <td className="px-2 py-2.5 text-slate-600">{c.titular ?? "—"}</td>
                    <td className="num px-2 py-2.5 text-slate-600">
                      {c.fechaRenovacionPoliza ? toIso(c.fechaRenovacionPoliza) : "—"}
                    </td>
                    <td className="px-2 py-2.5">
                      {c.activo && (
                        <details>
                          <summary className="cursor-pointer font-medium text-indigo-600">editar</summary>
                          <FormConError action={actualizarCuentaAction} className="mt-1 flex flex-wrap items-center gap-1">
                            <input type="hidden" name="cuentaId" value={c.id} />
                            <input name="identificador" defaultValue={c.identificador} required className={input} />
                            {(c.proveedor === "SEGURO" || c.proveedor === "OTRO") && (
                              <input
                                name="nombreProveedor"
                                defaultValue={c.nombreProveedor ?? ""}
                                placeholder={c.proveedor === "SEGURO" ? "aseguradora" : "nombre"}
                                className={input}
                              />
                            )}
                            <input name="titular" defaultValue={c.titular ?? ""} placeholder="titular" className={input} />
                            {c.proveedor === "SEGURO" && (
                              <label className="flex items-center gap-1">
                                renov. póliza
                                <input
                                  name="fechaRenovacionPoliza"
                                  type="date"
                                  defaultValue={c.fechaRenovacionPoliza ? toIso(c.fechaRenovacionPoliza) : ""}
                                  className={input}
                                />
                              </label>
                            )}
                            <button className={btnPrimary}>Guardar</button>
                          </FormConError>
                          <div className="mt-1 flex gap-1">
                            <FormConError action={desactivarCuentaAction} confirmar="¿Desactivar la cuenta?">
                              <input type="hidden" name="cuentaId" value={c.id} />
                              <button className={btnGhost}>Desactivar</button>
                            </FormConError>
                            <FormConError
                              action={eliminarCuentaAction}
                              confirmar="¿Borrar la cuenta? Solo procede si no tiene obligaciones."
                            >
                              <input type="hidden" name="cuentaId" value={c.id} />
                              <button className={btnDanger}>Borrar</button>
                            </FormConError>
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <CuentaCrearForm inmuebleId={i.id} />

            <details className="mt-3 border-t pt-2">
              <summary className="cursor-pointer font-medium text-indigo-600">editar inmueble</summary>
              <FormConError action={actualizarInmuebleAction} className="mt-1 flex flex-wrap items-center gap-2">
                <input type="hidden" name="inmuebleId" value={i.id} />
                <input name="alias" defaultValue={i.alias} required className={input} />
                <input name="direccion" defaultValue={i.direccion} required className={input} />
                <input name="localidad" defaultValue={i.localidad ?? ""} placeholder="localidad" className={input} />
                <input name="partidaInmobiliaria" defaultValue={i.partidaInmobiliaria ?? ""} placeholder="partida ABL" className={input} />
                <button className={btnPrimary}>Guardar</button>
              </FormConError>
              <div className="mt-2 flex gap-2">
                {i.activo && (
                  <FormConError action={desactivarInmuebleAction} confirmar="¿Desactivar el inmueble? El historial se conserva.">
                    <input type="hidden" name="inmuebleId" value={i.id} />
                    <button className={btnGhost}>Desactivar</button>
                  </FormConError>
                )}
                <FormConError
                  action={eliminarInmuebleAction}
                  confirmar="¿Borrar el inmueble? Solo procede si no tiene contratos ni cuentas."
                >
                  <input type="hidden" name="inmuebleId" value={i.id} />
                  <button className={btnDanger}>Borrar</button>
                </FormConError>
              </div>
            </details>
          </div>
        </Seccion>
      ))}
    </main>
  );
}
