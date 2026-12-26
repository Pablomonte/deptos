"use client";
// Alta de cuenta de servicio. Cliente porque los campos dependen del proveedor:
// "aseguradora" (nombre) aplica a SEGURO y OTRO; la renovación de póliza, solo a SEGURO.
import { useState } from "react";
import { crearCuentaServicioAction } from "../acciones";
import { btnGhost, input } from "../ui";

const PROVEEDORES = [
  "AYSA", "EDENOR", "EDESUR", "METROGAS", "ABL_AGIP", "EXPENSAS", "SEGURO", "INTERNET", "OTRO",
];

export function CuentaCrearForm({ inmuebleId }: { inmuebleId: string }) {
  const [proveedor, setProveedor] = useState("AYSA");
  const esSeguro = proveedor === "SEGURO";
  const conNombre = esSeguro || proveedor === "OTRO";

  return (
    <form action={crearCuentaServicioAction} className="mt-2 flex flex-wrap items-center gap-2">
      <input type="hidden" name="inmuebleId" value={inmuebleId} />
      <select name="proveedor" value={proveedor} onChange={(e) => setProveedor(e.target.value)} className={input}>
        {PROVEEDORES.map((p) => (
          <option key={p}>{p}</option>
        ))}
      </select>
      <input name="identificador" placeholder="nº cuenta / partida / póliza *" required className={input} />
      {conNombre && (
        <input name="nombreProveedor" placeholder={esSeguro ? "aseguradora" : "nombre"} className={input} />
      )}
      <input name="titular" placeholder="titular" className={input} />
      {esSeguro && (
        <label className="flex items-center gap-1 text-slate-600">
          renov. póliza <input name="fechaRenovacionPoliza" type="date" className={input} />
        </label>
      )}
      <button className={btnGhost}>+ cuenta</button>
    </form>
  );
}
