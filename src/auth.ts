import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/auth.config";
import { autenticarCredenciales } from "@/domain/auth-credenciales";
import { prisma } from "@/lib/db";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials) {
        // Rate-limit persistente + bcrypt: ver src/domain/auth-credenciales.ts
        const usuario = await autenticarCredenciales(prisma, {
          email: String(credentials?.email ?? ""),
          password: String(credentials?.password ?? ""),
        });
        return usuario ? { id: usuario.id, email: usuario.email, name: usuario.nombre } : null;
      },
    }),
  ],
});
