import { toIso } from "@/domain/fechas";
import {
  analizarCandidatos,
  clasificarIngesta,
  ultimaRevisionCasilla,
  type CandidatosIngesta,
  type GrupoIngesta,
  type UltimaRevision,
} from "@/domain/ingesta-admin";
import type { EmailIngesta } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { hoyISO } from "@/lib/hoy";
import {
  descartarIngestaAction,
  descartarIngestasAction,
  eliminarIngestaAction,
  recuperarIngestaAction,
  resolverIngestaAction,
  revisarCasillaAction,
} from "../acciones";
import { FormConError } from "../form-con-error";
import { Badge, Seccion, Vacio, btnDanger, btnGhost, btnPrimary, card, input, linkAccent } from "../ui";

export const dynamic = "force-dynamic";

function EstadoCasilla({ ultima }: { ultima: UltimaRevision | null }) {
  const aviso = "mt-2 rounded-lg bg-amber-100 px-3 py-1.5 text-sm text-amber-900";
  if (!ultima) {
    return <p className={aviso}>⚠ La casilla todavía no se revisó nunca. ¿Está corriendo el worker?</p>;
  }
  const cuando = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    dateStyle: "short",
    timeStyle: "short",
  }).format(ultima.fecha);
  if (ultima.error) {
    return <p className={aviso}>⚠ Falló la última revisión ({cuando}): {ultima.error}</p>;
  }
  const resumen = `Última revisión: ${cuando} · ${ultima.procesados} procesado(s), ${ultima.revision} en revisión, ${ultima.errores} error(es)`;
  return ultima.atrasada || ultima.errores > 0 ? (
    <p className={aviso}>
      ⚠ {resumen}
      {ultima.atrasada && ". Pasó más de un día: ¿está corriendo el worker?"}
    </p>
  ) : (
    <p className="mt-2 text-sm text-slate-500">{resumen}</p>
  );
}

function TarjetaRevision({
  ingesta: i,
  candidatos,
}: {
  ingesta: EmailIngesta;
  candidatos: CandidatosIngesta;
}) {
  const p = (i.payload ?? {}) as Record<string, unknown>;
  // Período ya reconocido al ingresar; si dejó de estar pendiente, se elige a mano.
  const sugerido = candidatos.vencimientos.find((v) => v.id === p.vencimientoSugeridoId)?.id ?? "";
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50/40 p-4 shadow-sm">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <b className="text-slate-800">{i.asunto || "(sin asunto)"}</b>
        <span className="text-slate-500">de {i.remitente}</span>
        <span className="num text-slate-500">{toIso(i.fecha)}</span>
        {typeof p.storagePath === "string" && (
          <a href={`/api/ingesta/${i.id}/pdf`} className={linkAccent}>
            ver PDF
          </a>
        )}
      </div>
      <p className="mb-1 text-amber-800">⚠ {i.motivo}</p>
      <p className="mb-1 text-slate-600">
        Extraído: {String(p.proveedor ?? "?")} · cuenta {String(p.identificador ?? "?")} · $
        {String(p.monto ?? "?")} · vence {String(p.fechaVencimiento ?? "?")}
        {typeof p.domicilio === "string" && ` · ${p.domicilio}`}
      </p>
      {candidatos.cuenta && candidatos.obligaciones.length > 0 ? (
        <p className="mb-2 text-green-800">
          ✓ La cuenta matchea: <b>{candidatos.cuenta.inmuebleAlias}</b> ·{" "}
          {candidatos.cuenta.proveedor} {candidatos.cuenta.identificador} →{" "}
          {candidatos.obligaciones.map((o) => o.tipo).join(" / ")} — el selector muestra
          solo sus vencimientos
        </p>
      ) : candidatos.cuenta ? (
        <p className="mb-2 text-orange-700">
          La cuenta matchea (<b>{candidatos.cuenta.inmuebleAlias}</b> ·{" "}
          {candidatos.cuenta.proveedor} {candidatos.cuenta.identificador}) pero no tiene
          obligaciones activas: creá la obligación en el contrato para que las próximas se
          procesen solas, o asigná manualmente (selector completo).
        </p>
      ) : (
        <p className="mb-2 text-slate-600">
          Sin cuenta que matchee: el selector muestra todos los pendientes de factura.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <FormConError action={resolverIngestaAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="ingestaId" value={i.id} />
          <select name="destino" required defaultValue={sugerido} className={input}>
            <option value="">asignar a vencimiento…</option>
            {candidatos.vencimientos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
            {candidatos.periodosPasados.length > 0 && (
              <optgroup label="Cargar factura vencida (período anterior)">
                {candidatos.periodosPasados.map((p) => (
                  <option
                    key={`${p.obligacionId}:${p.periodoDesde}`}
                    value={`periodo:${p.obligacionId}:${p.periodoDesde}`}
                  >
                    {p.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <input
            name="monto"
            defaultValue={typeof p.monto === "string" ? p.monto : ""}
            placeholder="monto *"
            required
            className={input}
          />
          <input
            name="fechaVencimiento"
            type="date"
            defaultValue={typeof p.fechaVencimiento === "string" ? p.fechaVencimiento : ""}
            className={input}
          />
          <button className={btnPrimary}>Facturar</button>
        </FormConError>
        <form action={descartarIngestaAction}>
          <input type="hidden" name="ingestaId" value={i.id} />
          <button className={btnGhost}>Descartar</button>
        </form>
      </div>
    </div>
  );
}

/** Mails que no requieren acción: plegados, con descarte en bloque (recuperable). */
function GrupoPlegado({
  titulo,
  ingestas,
  candidatos,
}: {
  titulo: string;
  ingestas: EmailIngesta[];
  candidatos: Map<string, CandidatosIngesta>;
}) {
  if (ingestas.length === 0) return null;
  return (
    <details className={`mt-3 ${card} px-4 py-3`}>
      <summary className="cursor-pointer text-sm font-medium text-slate-600">
        {titulo} ({ingestas.length})
      </summary>
      <FormConError
        action={descartarIngestasAction}
        className="my-3"
        confirmar={`¿Descartar los ${ingestas.length} mails de este grupo? Se pueden recuperar.`}
      >
        {ingestas.map((i) => (
          <input key={i.id} type="hidden" name="ingestaId" value={i.id} />
        ))}
        <button className={btnGhost}>Descartar todos</button>
      </FormConError>
      <div className="flex flex-col gap-3">
        {ingestas.map((i) => (
          <TarjetaRevision key={i.id} ingesta={i} candidatos={candidatos.get(i.id)!} />
        ))}
      </div>
    </details>
  );
}

export default async function IngestaPage() {
  const [pendientes, recientes, ultima] = await Promise.all([
    prisma.emailIngesta.findMany({
      where: { estado: "REVISION" },
      orderBy: { fecha: "asc" },
    }),
    prisma.emailIngesta.findMany({
      where: { estado: { in: ["PROCESADO", "DESCARTADO"] } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: {
        vencimiento: { include: { contrato: { include: { inmueble: true } }, obligacion: true } },
      },
    }),
    ultimaRevisionCasilla(prisma, { ahora: new Date() }),
  ]);

  // Candidatos por ingesta: filtrados por la cuenta si el identificador matchea
  const hoy = hoyISO();
  const candidatosPorIngesta = new Map(
    await Promise.all(
      pendientes.map(async (i) => {
        const payload = (i.payload ?? {}) as Record<string, unknown>;
        return [i.id, await analizarCandidatos(prisma, payload, { hoy })] as const;
      }),
    ),
  );

  const grupos: Record<GrupoIngesta, EmailIngesta[]> = { revisar: [], ajena: [], no_factura: [] };
  for (const i of pendientes) {
    grupos[
      clasificarIngesta({
        asunto: i.asunto,
        payload: (i.payload ?? {}) as Record<string, unknown>,
        tieneCuenta: candidatosPorIngesta.get(i.id)!.cuenta !== null,
      })
    ].push(i);
  }

  return (
    <main>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Ingesta de facturas</h1>
        <FormConError action={revisarCasillaAction} className="mt-3 flex flex-wrap items-center gap-2">
          <button className={btnGhost}>Revisar casilla ahora</button>
        </FormConError>
        <EstadoCasilla ultima={ultima} />
      </div>

      <Seccion titulo={`🔍 En revisión (${grupos.revisar.length})`}>
        {grupos.revisar.length === 0 ? (
          <Vacio texto="Nada en revisión. Lo que llega a la casilla y matchea solo, se procesa solo." />
        ) : (
          <div className="flex flex-col gap-3">
            {grupos.revisar.map((i) => (
              <TarjetaRevision key={i.id} ingesta={i} candidatos={candidatosPorIngesta.get(i.id)!} />
            ))}
          </div>
        )}
        <GrupoPlegado
          titulo="De cuentas o domicilios que no están en deptos"
          ingestas={grupos.ajena}
          candidatos={candidatosPorIngesta}
        />
        <GrupoPlegado
          titulo="No parecen facturas"
          ingestas={grupos.no_factura}
          candidatos={candidatosPorIngesta}
        />
      </Seccion>

      <Seccion titulo="Últimos procesados / descartados">
        {recientes.length === 0 ? (
          <Vacio texto="Todavía no se procesó ningún email." />
        ) : (
          <div className={`overflow-hidden ${card}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Fecha</th>
                <th className="px-4 py-2.5 font-semibold">Asunto</th>
                <th className="px-4 py-2.5 font-semibold">Remitente</th>
                <th className="px-4 py-2.5 font-semibold">Resultado</th>
                <th className="px-4 py-2.5 font-semibold">Vencimiento</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {recientes.map((i) => (
                <tr key={i.id} className="border-b border-slate-100 last:border-0 even:bg-slate-100/70">
                  <td className="num px-4 py-3 text-slate-600">{toIso(i.fecha)}</td>
                  <td className="px-4 py-3 text-slate-700">{i.asunto}</td>
                  <td className="px-4 py-3 text-slate-600">{i.remitente}</td>
                  <td className="px-4 py-3">
                    <Badge valor={i.estado} />
                    {i.estado === "PROCESADO" && i.motivo && (
                      <p className="mt-1 text-xs text-slate-500">{i.motivo}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {i.vencimiento
                      ? `${i.vencimiento.contrato.inmueble.alias} · ${i.vencimiento.obligacion.tipo} · ${i.vencimiento.periodoLabel}`
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {i.estado === "DESCARTADO" && (
                      <div className="flex gap-1">
                        <FormConError action={recuperarIngestaAction}>
                          <input type="hidden" name="ingestaId" value={i.id} />
                          <button className={btnGhost}>Recuperar</button>
                        </FormConError>
                        <FormConError
                          action={eliminarIngestaAction}
                          confirmar="¿Borrar definitivamente esta ingesta descartada?"
                        >
                          <input type="hidden" name="ingestaId" value={i.id} />
                          <button className={btnDanger}>Borrar</button>
                        </FormConError>
                      </div>
                    )}
                  </td>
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
