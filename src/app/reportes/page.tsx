import { deudaPorContrato, resumenPorInmueble } from "@/domain/reportes";
import { addMonths } from "@/domain/periodos";
import { prisma } from "@/lib/db";
import { hoyISO } from "@/lib/hoy";
import { Seccion, Vacio, btnGhost, card, input } from "../ui";

export const dynamic = "force-dynamic";

export default async function ReportesPage(props: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { mes } = await props.searchParams;
  const hoy = hoyISO();
  const mesActual = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : hoy.slice(0, 7);
  const desde = `${mesActual}-01`;
  const hasta = addMonths(desde, 1); // exclusivo: usamos < día 1 del mes siguiente

  const [resumen, deuda] = await Promise.all([
    resumenPorInmueble(prisma, { desde, hasta }),
    deudaPorContrato(prisma, { hoy }),
  ]);

  return (
    <main>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">
          Reportes <span className="num text-base font-normal text-slate-400">{mesActual}</span>
        </h1>
        <form className="flex items-center gap-2">
          <input type="month" name="mes" defaultValue={mesActual} className={input} />
          <button className={btnGhost}>Ver</button>
        </form>
      </div>

      <Seccion titulo="Resumen mensual por inmueble">
        {resumen.length === 0 ? (
          <Vacio texto="Sin vencimientos en este mes." />
        ) : (
          resumen.map((r) => (
            <div key={r.contratoId} className={`mb-4 p-4 ${card}`}>
              <h3 className="mb-3 font-semibold text-slate-800">{r.inmuebleAlias}</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-2 py-2 font-semibold">Tipo</th>
                    <th className="px-2 py-2 font-semibold">Período</th>
                    <th className="px-2 py-2 font-semibold">A cargo de</th>
                    <th className="px-2 py-2 font-semibold">Paga</th>
                    <th className="px-2 py-2 text-right font-semibold">Esperado</th>
                    <th className="px-2 py-2 text-right font-semibold">Pagado</th>
                    <th className="px-2 py-2 text-right font-semibold">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lineas.map((l) => (
                    <tr key={l.vencimientoId} className="border-b border-slate-100 last:border-0 even:bg-slate-100/70">
                      <td className="px-2 py-2.5 text-slate-700">{l.tipo}</td>
                      <td className="px-2 py-2.5 text-slate-600">{l.periodoLabel}</td>
                      <td className="px-2 py-2.5 text-slate-600">{l.aCargoDe}</td>
                      <td className="px-2 py-2.5 text-slate-600">{l.pagadorOperativo}</td>
                      <td className="num px-2 py-2.5 text-right text-slate-800">{l.esperado ?? "—"}</td>
                      <td className="num px-2 py-2.5 text-right text-slate-800">{l.pagado}</td>
                      <td className="num px-2 py-2.5 text-right font-semibold text-slate-800">{l.saldo ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.aLiquidarAlInquilino !== "0.00" && (
                <p className="mt-3 font-medium text-slate-700">
                  A liquidar al inquilino (adelantado por el propietario):{" "}
                  <span className="num">{r.aLiquidarAlInquilino}</span>
                </p>
              )}
            </div>
          ))
        )}
      </Seccion>

      <Seccion titulo="Deuda acumulada por contrato (a hoy)">
        {deuda.length === 0 ? (
          <Vacio texto="Sin deuda. 🎉" />
        ) : (
          <div className={`overflow-hidden ${card}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Inmueble</th>
                <th className="px-4 py-2.5 text-right font-semibold">Deuda</th>
                <th className="px-4 py-2.5 text-right font-semibold">Vencimientos impagos</th>
              </tr>
            </thead>
            <tbody>
              {deuda.map((d) => (
                <tr key={d.contratoId} className="border-b border-slate-100 last:border-0 even:bg-slate-100/70">
                  <td className="px-4 py-3 font-medium text-slate-800">{d.inmuebleAlias}</td>
                  <td className="num px-4 py-3 text-right font-semibold text-slate-800">{d.deuda}</td>
                  <td className="num px-4 py-3 text-right text-slate-600">{d.vencimientosImpagos}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Seccion>
    </main>
  );
}
