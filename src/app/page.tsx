import { toIso } from "@/domain/fechas";
import {
  comprobantesFaltantes,
  facturasFaltantes,
  parsearOrden,
  proximosVencimientos,
  vencimientosEnMora,
} from "@/domain/consultas";
import { prisma } from "@/lib/db";
import { hoyISO } from "@/lib/hoy";
import { aplicarAjusteAction, materializarAction, sincronizarIndicesAction } from "./acciones";
import { FormConError } from "./form-con-error";
import { Seccion, TablaVencimientos, Vacio, btnGhost, btnPrimary } from "./ui";

export const dynamic = "force-dynamic";

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ orden?: string | string[] }>;
}) {
  const orden = parsearOrden((await searchParams).orden);
  const hoy = hoyISO();
  const [proximos, mora, facturas, comprobantes, ajustesPropuestos] = await Promise.all([
    proximosVencimientos(prisma, { hoy, dias: 15 }),
    vencimientosEnMora(prisma, { hoy }),
    facturasFaltantes(prisma, { hoy, diasAnticipacion: 10 }),
    comprobantesFaltantes(prisma, { hoy }),
    prisma.ajusteAlquiler.findMany({
      where: { aplicado: false },
      include: { contrato: { include: { inmueble: true } } },
      orderBy: { fechaEfectiva: "asc" },
    }),
  ]);

  return (
    <main>
      <div className="mb-6 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">
          Dashboard <span className="num text-base font-normal text-slate-400">{hoy}</span>
        </h1>
        <div className="flex gap-2">
          <form action={sincronizarIndicesAction}>
            <button className={btnGhost}>Índices + ajustes</button>
          </form>
          <form action={materializarAction}>
            <button className={btnPrimary}>Materializar vencimientos</button>
          </form>
        </div>
      </div>

      {ajustesPropuestos.length > 0 && (
        <Seccion titulo={`📈 Ajustes de alquiler propuestos (${ajustesPropuestos.length})`}>
          <div className="flex flex-col gap-2">
            {ajustesPropuestos.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/40 px-4 py-3"
              >
                <span className="font-semibold text-slate-800">{a.contrato.inmueble.alias}</span>
                <span className="text-slate-600">desde {toIso(a.fechaEfectiva)}</span>
                <span className="num">
                  {Number(a.montoAnterior).toFixed(2)} → <b>{Number(a.montoNuevo).toFixed(2)}</b> {a.moneda}
                </span>
                <span className="text-slate-500">
                  {a.indiceUsado}
                  {a.coeficiente ? ` ×${a.coeficiente}` : ""}
                </span>
                <FormConError
                  action={aplicarAjusteAction}
                  className="ml-auto"
                  confirmar={`¿Aplicar el ajuste a ${Number(a.montoNuevo).toFixed(2)} ${a.moneda}? Actualiza los alquileres futuros impagos.`}
                >
                  <input type="hidden" name="ajusteId" value={a.id} />
                  <button className={btnPrimary}>Aplicar</button>
                </FormConError>
              </div>
            ))}
          </div>
        </Seccion>
      )}
      {ajustesPropuestos.length === 0 && (
        <Seccion titulo="📈 Ajustes de alquiler">
          <Vacio texto="Sin ajustes propuestos. El worker los propone al acercarse cada hito (o usá «Índices + ajustes»)." />
        </Seccion>
      )}

      <Seccion titulo={`🔴 En mora (${mora.length})`}>
        <TablaVencimientos filas={mora} hoy={hoy} orden={orden} />
      </Seccion>
      <Seccion titulo={`🟡 Próximos 15 días (${proximos.length})`}>
        <TablaVencimientos filas={proximos} hoy={hoy} orden={orden} />
      </Seccion>
      <Seccion titulo={`📄 Facturas faltantes (${facturas.length})`}>
        <TablaVencimientos filas={facturas} hoy={hoy} orden={orden} />
      </Seccion>
      <Seccion titulo={`📎 Comprobantes faltantes (${comprobantes.length})`}>
        <TablaVencimientos filas={comprobantes} hoy={hoy} orden={orden} />
      </Seccion>
    </main>
  );
}
