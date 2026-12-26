// Protege toda la app salvo login y los endpoints de auth.
// Corre en edge: usa authConfig (sin Prisma); la sesión es JWT.
// Next 16: la convención se llama "proxy" (ex middleware).
import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

const { auth } = NextAuth(authConfig);

export default auth;

export const config = {
  matcher: ["/((?!login|api/auth|_next/static|_next/image|favicon.ico).*)"],
};
