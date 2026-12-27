import type { Metadata } from "next";
import { Hanken_Grotesk } from "next/font/google";
import Link from "next/link";
import { auth, signOut } from "@/auth";
import "./globals.css";

const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Deptos",
  description: "Administración de inmuebles en alquiler",
};

const links = [
  ["/", "Dashboard"],
  ["/vencimientos", "Vencimientos"],
  ["/ingesta", "Ingesta"],
  ["/contratos", "Contratos"],
  ["/inmuebles", "Inmuebles"],
  ["/inquilinos", "Inquilinos"],
  ["/reportes", "Reportes"],
] as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();

  return (
    <html lang="es" className={hanken.variable}>
      <body className="min-h-screen bg-slate-50 text-sm text-slate-900 antialiased">
        {session?.user && (
          <nav className="sticky top-0 z-50 flex items-center gap-6 border-b border-slate-200 bg-white px-6 py-3 shadow-sm">
            <span className="text-base font-bold tracking-tight">Deptos</span>
            <div className="flex items-center gap-5">
              {links.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className="text-slate-600 transition-colors hover:text-indigo-600"
                >
                  {label}
                </Link>
              ))}
            </div>
            <Link
              href="/cuenta"
              title="Mi cuenta: cambiar email o contraseña"
              className="ml-auto text-slate-500 transition-colors hover:text-indigo-600"
            >
              {session.user.email}
            </Link>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/login" });
              }}
            >
              <button className="font-medium text-slate-600 transition-colors hover:text-indigo-600">
                Salir
              </button>
            </form>
          </nav>
        )}
        <div className="mx-auto max-w-6xl p-6">{children}</div>
      </body>
    </html>
  );
}
