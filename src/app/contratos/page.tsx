import Link from "next/link";
import { toIso } from "@/domain/fechas";
import { prisma } from "@/lib/db";
import { crearContratoAction } from "../acciones";
import { Badge, Seccion, btnPrimary, card, input, linkAccent } from "../ui";

export const dynamic = "force-dynamic";

export default async function ContratosPage() {
  const [contratos, inmuebles, inquilinos] = await Promise.all([
    prisma.contrato.findMany({
      include: {
        inmueble: true,
        inquilinos: { include: { inquilino: true } },
        obligaciones: true,
      },
      orderBy: { fechaInicio: "desc" },
    }),
    prisma.inmueble.findMany({ where: { activo: true }, orderBy: { alias: "asc" } }),
    prisma.inquilino.findMany({ orderBy: { nombre: "asc" } }),
  ]);

  return (
    <main>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Contratos</h1>

      <Seccion titulo="Nuevo contrato">
        <form action={crearContratoAction} className={`flex flex-wrap items-center gap-2 p-4 ${card}`}>
          <select name="inmuebleId" required className={input}>
            {inmuebles.map((i) => (
              <option key={i.id} value={i.id}>
                {i.alias}
              </option>
            ))}
          </select>
          <select name="inquilinoId" required className={input}>
            {inquilinos.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nombre}
              </option>
            ))}
          </select>
          <label>
            inicio <input name="fechaInicio" type="date" required className={input} />
          </label>
          <label>
            fin <input name="fechaFin" type="date" required className={input} />
          </label>
          <select name="destino" className={input}>
            <option>VIVIENDA</option>
            <option>COMERCIAL</option>
            <option>TEMPORARIO</option>
          </select>
          <select name="monedaAlquiler" className={input}>
            <option>ARS</option>
            <option>USD</option>
          </select>
          <input name="montoAlquilerInicial" placeholder="monto ej. 150.000 *" required className={input} />
          <label>
            día venc. <input name="diaVencimientoAlquiler" type="number" min={1} max={31} defaultValue={10} className={`${input} w-16`} />
          </label>
          <select name="indicePactado" defaultValue="IPC" className={input}>
            <option>ICL</option>
            <option>IPC</option>
            <option>MANUAL</option>
            <option>NINGUNO</option>
          </select>
          <label>
            ajuste c/ <input name="periodicidadAjusteMeses" type="number" min={1} placeholder="meses" className={`${input} w-16`} />
          </label>
          <button className={btnPrimary}>Crear</button>
        </form>
      </Seccion>

      <div className={`overflow-hidden ${card}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-4 py-2.5 font-semibold">Inmueble</th>
              <th className="px-4 py-2.5 font-semibold">Inquilino/s</th>
              <th className="px-4 py-2.5 font-semibold">Vigencia</th>
              <th className="px-4 py-2.5 text-right font-semibold">Alquiler</th>
              <th className="px-4 py-2.5 font-semibold">Ajuste</th>
              <th className="px-4 py-2.5 text-right font-semibold">Obligaciones</th>
              <th className="px-4 py-2.5 font-semibold">Estado</th>
              <th className="px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody>
            {contratos.map((c) => (
              <tr key={c.id} className="border-b border-slate-100 last:border-0 even:bg-slate-100/70">
                <td className="px-4 py-3 font-medium text-slate-800">{c.inmueble.alias}</td>
                <td className="px-4 py-3 text-slate-600">{c.inquilinos.map((i) => i.inquilino.nombre).join(", ")}</td>
                <td className="num px-4 py-3 text-slate-600">
                  {toIso(c.fechaInicio)} → {toIso(c.fechaFin)}
                </td>
                <td className="num px-4 py-3 text-right font-semibold text-slate-800">
                  {Number(c.montoAlquilerInicial).toFixed(2)} {c.monedaAlquiler}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {c.indicePactado}
                  {c.periodicidadAjusteMeses ? ` c/${c.periodicidadAjusteMeses}m` : ""}
                </td>
                <td className="num px-4 py-3 text-right text-slate-600">{c.obligaciones.length}</td>
                <td className="px-4 py-3">
                  <Badge valor={c.estado} />
                </td>
                <td className="px-4 py-3">
                  <Link href={`/contratos/${c.id}`} className={linkAccent}>
                    detalle →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
