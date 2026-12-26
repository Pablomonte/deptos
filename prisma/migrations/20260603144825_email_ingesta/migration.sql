-- CreateEnum
CREATE TYPE "EstadoIngesta" AS ENUM ('PROCESADO', 'REVISION', 'DESCARTADO');

-- CreateTable
CREATE TABLE "EmailIngesta" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "remitente" TEXT NOT NULL,
    "asunto" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "estado" "EstadoIngesta" NOT NULL,
    "motivo" TEXT,
    "payload" JSONB,
    "vencimientoId" TEXT,
    "archivoId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailIngesta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailIngesta_messageId_key" ON "EmailIngesta"("messageId");

-- CreateIndex
CREATE INDEX "EmailIngesta_estado_fecha_idx" ON "EmailIngesta"("estado", "fecha");

-- AddForeignKey
ALTER TABLE "EmailIngesta" ADD CONSTRAINT "EmailIngesta_vencimientoId_fkey" FOREIGN KEY ("vencimientoId") REFERENCES "Vencimiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailIngesta" ADD CONSTRAINT "EmailIngesta_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "Archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
