import { auth, signOut } from "@/auth";
import { cambiarCredenciales } from "@/domain/auth-credenciales";
import { prisma } from "@/lib/db";
import { FormConError, type EstadoAccion } from "../form-con-error";
import { btnPrimary, card, input } from "../ui";

export const dynamic = "force-dynamic";

async function guardar(_prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  "use server";
  // La cuenta sale de la sesión, nunca del formulario.
  const session = await auth();
  if (!session?.user?.email) return { error: "La sesión venció: volvé a ingresar" };

  const texto = (campo: string) => String(formData.get(campo) ?? "");
  const passwordNueva = texto("passwordNueva");
  if (passwordNueva !== texto("passwordRepetida")) {
    return { error: "La contraseña nueva y su repetición no coinciden" };
  }
  try {
    await cambiarCredenciales(prisma, {
      emailActual: session.user.email,
      passwordActual: texto("passwordActual"),
      emailNuevo: texto("email"),
      passwordNueva: passwordNueva || undefined,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Error inesperado" };
  }
  // La sesión guarda el email: se cierra para que no quede desactualizada.
  // Va fuera del try porque el redirect de Next se propaga como excepción.
  await signOut({ redirectTo: "/login?actualizada=1" });
  return { error: null };
}

export default async function CuentaPage() {
  const session = await auth();
  const campo = `${input} mt-1 w-full py-2`;
  return (
    <main className="mx-auto max-w-md">
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Mi cuenta</h1>
      <div className={`${card} p-6`}>
        <FormConError action={guardar} className="flex flex-col gap-4">
          <label className="text-slate-600">
            Email
            <input
              name="email"
              type="email"
              required
              defaultValue={session?.user?.email ?? ""}
              autoComplete="username"
              className={campo}
            />
          </label>
          <label className="text-slate-600">
            Contraseña nueva <span className="text-slate-400">(vacía: no cambia; mínimo 10 caracteres)</span>
            <input name="passwordNueva" type="password" autoComplete="new-password" className={campo} />
          </label>
          <label className="text-slate-600">
            Repetir contraseña nueva
            <input name="passwordRepetida" type="password" autoComplete="new-password" className={campo} />
          </label>
          <label className="border-t border-slate-200 pt-4 text-slate-600">
            Contraseña actual
            <input
              name="passwordActual"
              type="password"
              required
              autoComplete="current-password"
              className={campo}
            />
          </label>
          <button className={`${btnPrimary} py-2`}>Guardar</button>
          <p className="text-slate-500">Al guardar se cierra la sesión: volvé a entrar con los datos nuevos.</p>
        </FormConError>
      </div>
    </main>
  );
}
