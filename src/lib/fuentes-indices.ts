// Fetchers reales de índices (validados 2026-06-03, sin auth):
// - ICL diario: BCRA Estadísticas v4.0, idVariable 40
// - IPC mensual nivel general nacional: datos.gob.ar series API (fuente INDEC)
import type { FuenteIndices, PuntoIndice } from "@/domain/indices";

const BCRA_ICL = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/40";
const DATOS_IPC = "https://apis.datos.gob.ar/series/api/series/";
const IPC_SERIE = "148.3_INIVELNAL_DICI_M_26";

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

export const fuenteRealIndices: FuenteIndices = {
  async icl(desde, hasta): Promise<PuntoIndice[]> {
    const data = (await getJson(`${BCRA_ICL}?desde=${desde}&hasta=${hasta}`)) as {
      results?: { detalle?: { fecha: string; valor: number }[] }[];
    };
    const detalle = data.results?.[0]?.detalle ?? [];
    return detalle.map((p) => ({ fecha: p.fecha, valor: String(p.valor) }));
  },

  async ipc(desde, hasta): Promise<PuntoIndice[]> {
    const url = `${DATOS_IPC}?ids=${IPC_SERIE}&format=json&limit=1000&start_date=${desde}&end_date=${hasta}`;
    const data = (await getJson(url)) as { data?: [string, number][] };
    return (data.data ?? []).map(([fecha, valor]) => ({ fecha, valor: String(valor) }));
  },
};
