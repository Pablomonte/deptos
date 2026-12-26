"use client";
// Alta de obligación. Cliente porque los campos dependen del tipo elegido:
// el día de vencimiento solo aplica a ALQUILER (en servicios la fecha llega
// con la factura). El monto fijo/variable se deriva del tipo en la acción.
import { useState } from "react";
import { crearObligacionAction } from "../../acciones";
import { btnPrimary, card, input } from "../../ui";

const TIPOS = [
  "ALQUILER", "AYSA", "EDENOR", "EDESUR", "METROGAS", "GAS", "ABL",
  "IMPUESTO_INMOBILIARIO", "EXPENSAS", "SEGURO_CAUCION", "SEGURO_INCENDIO", "INTERNET", "OTRO",
];

export function ObligacionCrearForm({
  contratoId,
  cuentas,
}: {
  contratoId: string;
  cuentas: { id: string; proveedor: string; identificador: string }[];
}) {
  const [tipo, setTipo] = useState("ALQUILER");
  const esAlquiler = tipo === "ALQUILER";

  return (
    <form action={crearObligacionAction} className={`mt-3 flex flex-wrap items-center gap-2 p-4 ${card}`}>
      <input type="hidden" name="contratoId" value={contratoId} />
      <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={input}>
        {TIPOS.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      <select name="cuentaServicioId" className={input}>
        <option value="">(sin cuenta)</option>
        {cuentas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.proveedor} {c.identificador}
          </option>
        ))}
      </select>
      <label>
        paga
        <select name="pagadorOperativo" className={input}>
          <option>INQUILINO</option>
          <option>PROPIETARIO</option>
        </select>
      </label>
      <label>
        a cargo de
        <select name="aCargoDe" className={input}>
          <option>INQUILINO</option>
          <option>PROPIETARIO</option>
        </select>
      </label>
      <select name="periodicidad" className={input}>
        <option>MENSUAL</option>
        <option>BIMESTRAL</option>
        <option>TRIMESTRAL</option>
        <option>SEMESTRAL</option>
        <option>ANUAL</option>
      </select>
      {esAlquiler && (
        <label>
          día <input name="diaVencimiento" type="number" min={1} max={31} className={`${input} w-16`} />
        </label>
      )}
      <label className="flex items-center gap-1">
        <input type="checkbox" name="requiereComprobante" /> comprobante
      </label>
      <input name="descripcion" placeholder="descripción" className={input} />
      <button className={btnPrimary}>+ obligación</button>
    </form>
  );
}
