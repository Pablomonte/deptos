import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdfjs busca su pdf.worker.mjs en disco: empaquetado no lo encuentra y TODO
  // PDF leído desde la web ("Revisar casilla ahora") terminaba en revisión.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
};

export default nextConfig;
