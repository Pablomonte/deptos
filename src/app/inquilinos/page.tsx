import { prisma } from "@/lib/db";
import { actualizarInquilinoAction, crearInquilinoAction, eliminarInquilinoAction } from "../acciones";
import { FormConError } from "../form-con-error";
import { Seccion, btnDanger, btnPrimary, card, input } from "../ui";

export const dynamic = "force-dynamic";

export default async function InquilinosPage() {
  const inquilinos = await prisma.inquilino.findMany({
    include: { contratos: { include: { contrato: { include: { inmueble: true } } } } },
    orderBy: { nombre: "asc" },
  });

  return (
    <main>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Inquilinos</h1>

      <Seccion titulo="Nuevo inquilino">
        <form action={crearInquilinoAction} className={`flex flex-wrap items-center gap-2 p-4 ${card}`}>
          <input name="nombre" placeholder="nombre / razón social *" required className={input} />
          <select name="tipo" className={input}>
            <option>PERSONA</option>
            <option>EMPRESA</option>
          </select>
          <input name="dni" placeholder="DNI" className={input} />
          <input name="cuitCuil" placeholder="CUIT/CUIL" className={input} />
          <input name="email" type="email" placeholder="email" className={input} />
          <input name="telefono" placeholder="teléfono" className={input} />
          <button className={btnPrimary}>Crear</button>
        </form>
      </Seccion>

      <div className={`overflow-hidden ${card}`}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-4 py-2.5 font-semibold">Nombre</th>
            <th className="px-4 py-2.5 font-semibold">DNI / CUIT</th>
            <th className="px-4 py-2.5 font-semibold">Contacto</th>
            <th className="px-4 py-2.5 font-semibold">Contratos</th>
            <th className="px-4 py-2.5"></th>
          </tr>
        </thead>
        <tbody>
          {inquilinos.map((i) => (
            <tr key={i.id} className="border-b border-slate-100 align-top last:border-0 even:bg-slate-100/70">
              <td className="px-4 py-3 font-medium text-slate-800">{i.nombre}</td>
              <td className="num px-4 py-3 text-slate-600">{i.dni ?? i.cuitCuil ?? "—"}</td>
              <td className="px-4 py-3 text-slate-600">
                {[i.email, i.telefono].filter(Boolean).join(" · ") || "—"}
              </td>
              <td className="px-4 py-3 text-slate-600">
                {i.contratos.map((c) => c.contrato.inmueble.alias).join(", ") || "—"}
              </td>
              <td className="px-4 py-3">
                <details>
                  <summary className="cursor-pointer font-medium text-indigo-600">editar</summary>
                  <FormConError action={actualizarInquilinoAction} className="mt-1 flex flex-wrap items-center gap-1">
                    <input type="hidden" name="inquilinoId" value={i.id} />
                    <input name="nombre" defaultValue={i.nombre} required className={input} />
                    <input name="dni" defaultValue={i.dni ?? ""} placeholder="DNI" className={input} />
                    <input name="cuitCuil" defaultValue={i.cuitCuil ?? ""} placeholder="CUIT" className={input} />
                    <input name="email" type="email" defaultValue={i.email ?? ""} placeholder="email" className={input} />
                    <input name="telefono" defaultValue={i.telefono ?? ""} placeholder="teléfono" className={input} />
                    <button className={btnPrimary}>Guardar</button>
                  </FormConError>
                  <FormConError
                    action={eliminarInquilinoAction}
                    className="mt-1"
                    confirmar="¿Borrar inquilino? Solo procede si no figura en contratos."
                  >
                    <input type="hidden" name="inquilinoId" value={i.id} />
                    <button className={btnDanger}>Borrar</button>
                  </FormConError>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </main>
  );
}
