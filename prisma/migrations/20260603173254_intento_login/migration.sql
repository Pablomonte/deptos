-- CreateTable
CREATE TABLE "IntentoLogin" (
    "clave" TEXT NOT NULL,
    "fallidos" INTEGER NOT NULL DEFAULT 0,
    "bloqueadoHasta" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntentoLogin_pkey" PRIMARY KEY ("clave")
);
