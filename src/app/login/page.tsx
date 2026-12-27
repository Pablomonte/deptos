import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { MAX_FALLOS_LOGIN } from "@/domain/auth-credenciales";
import { FormConError, type EstadoAccion } from "../form-con-error";
import { btnPrimary, card, input } from "../ui";

async function login(_prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  "use server";
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: "/",
    });
    return { error: null };
  } catch (error) {
    // El login correcto también "lanza" (el redirect de Next): solo se atrapan
    // los errores de Auth.js. El mensaje no revela si el email existe ni si está
    // bloqueado (ver autenticarCredenciales).
    if (!(error instanceof AuthError)) throw error;
    if (error.type !== "CredentialsSignin") {
      console.error("[login]", error);
      return { error: "No se pudo ingresar por un problema del sistema. Probá de nuevo." };
    }
    return {
      error: `Email o contraseña incorrectos. Tras ${MAX_FALLOS_LOGIN} intentos fallidos el ingreso se bloquea 15 minutos o más.`,
    };
  }
}

export default async function LoginPage(props: {
  searchParams: Promise<{ actualizada?: string }>;
}) {
  const { actualizada } = await props.searchParams;
  return (
    <main className={`mx-auto mt-24 max-w-sm p-8 ${card}`}>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">Deptos</h1>
      <p className="mb-6 text-slate-500">Ingresá con tu cuenta</p>
      {actualizada && (
        <p className="mb-3 rounded-lg bg-green-100 px-3 py-2 text-green-800">
          ✓ Datos actualizados. Entrá con tu email y contraseña nuevos.
        </p>
      )}
      <FormConError action={login} className="flex flex-col gap-3">
        <input name="email" type="email" required placeholder="email" className={`${input} py-2`} />
        <input
          name="password"
          type="password"
          required
          placeholder="contraseña"
          className={`${input} py-2`}
        />
        <button className={`${btnPrimary} mt-1 py-2`} type="submit">
          Entrar
        </button>
      </FormConError>
    </main>
  );
}
