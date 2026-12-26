import { signIn } from "@/auth";
import { btnPrimary, card, input } from "../ui";

export default async function LoginPage(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await props.searchParams;

  async function login(formData: FormData) {
    "use server";
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: "/",
    });
  }

  return (
    <main className={`mx-auto mt-24 max-w-sm p-8 ${card}`}>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">Deptos</h1>
      <p className="mb-6 text-slate-500">Ingresá con tu cuenta</p>
      {error && (
        <p className="mb-3 rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800">
          Credenciales inválidas
        </p>
      )}
      <form action={login} className="flex flex-col gap-3">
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
      </form>
    </main>
  );
}
