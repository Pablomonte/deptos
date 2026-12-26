# Dirección visual — Deptos ("Sobrio profesional")

Fecha: 2026-06-07
Estado: aprobado (brainstorming con companion visual)

Rediseño estético de la UI para mejorar **estética, legibilidad y usabilidad**, sin tocar
lógica de dominio ni Server Actions. Aplica la guía `frontend-design` en su vertiente
refinada/utilitaria (precisión en spacing, tipografía y jerarquía, no maximalismo).

## Decisiones de identidad

- **Tema**: claro fijo (sin dark mode, como ya está). Fondo de página `slate-50` (`#f8fafc`),
  texto `slate-900` (`#0f172a`).
- **Acento**: índigo `#4f46e5` (indigo-600). Se usa en botones primarios (relleno, texto blanco),
  links, pestaña activa del menú (texto + subrayado) y focus rings. Es el único color "de marca";
  no se mezcla con los colores de estado.
- **Tipografía**:
  - **Hanken Grotesk** (vía `next/font/google`) para todo el texto e interfaz. Reemplaza Arial.
  - **Arial tabular** para montos e indicadores numéricos: `font-family: Arial, Helvetica, sans-serif`
    + `font-variant-numeric: tabular-nums`. Decisión explícita del usuario: prioriza legibilidad
    familiar "sin lentes" sobre el look monoespaciado; las cifras tabulares mantienen la alineación
    en columna.

## Estructura y ritmo

- **Espaciado 8pt**: padding/margins en múltiplos de 8 (`8 / 16 / 24`). Filas de tabla con aire
  (~12-13px vertical), no apretadas como hoy (`p-1`).
- **Cards**: fondo blanco, borde `slate-200`, `rounded-xl`, sombra sutil (`shadow-sm`). Reemplazan
  las cajas grises planas (`bg-gray-50/200`) actuales.
- **Tablas**:
  - Headers en versalita pequeña gris (`text-xs uppercase tracking-wide text-slate-500`).
  - Montos alineados a la **derecha**, Arial tabular.
  - Valores vacíos ("sin factura", "—") en gris tenue (`slate-400`).

## Color funcional (semántico)

- **Barras de prioridad** a la izquierda de cada fila (borde izq. 3px):
  - **Rojo** (`#dc2626`) = en mora (vencido e impago).
  - **Ámbar** (`#f59e0b`) = por vencer (≤ 15 días).
  - **Sin barra** (transparente) = al día / sin urgencia.
- **Zebra striping marcado**: filas alternas con fondo `slate-100` (`#eef2f7`) sobre blanco.
  Decisión del usuario (contraste fuerte) para facilitar el seguimiento visual de cada línea.
- **Pills de estado** (reemplazan los `Badge` actuales), fondo suave + texto del mismo tono:
  - Ámbar: `parcial`, `pendiente`.
  - Verde: `pagado`, `verificado`.
  - Azul: `presentado`.
  - Gris: `sin pago`, `—`, `anulado`.
  - Rojo: `rechazado`.

## Alcance

Centralizado en piezas compartidas; luego se propaga reusándolas.

1. **`src/app/globals.css`** — tokens de color, fondo, fuente body (Hanken), placeholders,
   clase utilitaria para montos tabulares; clases de pill/zebra/barras si conviene.
2. **`src/app/layout.tsx`** — cargar Hanken Grotesk con `next/font/google`; nav con acento índigo
   (pestaña activa, hover), spacing 8pt.
3. **`src/app/ui.tsx`** — `Seccion`, `Vacio`, `Badge`→pill, `TablaVencimientos` (cards, headers
   versalita, montos Arial tabular a la derecha, zebra marcada, barras de prioridad por fila),
   más helpers reutilizables (`Card`, `Boton`, clase `input`).
4. **Páginas** — Dashboard (`page.tsx`), Vencimientos, Ingesta, Contratos (`/contratos`,
   `/contratos/[id]`), Inmuebles, Inquilinos, Reportes, Login: aplicar las piezas y la escala 8pt.
   Sin cambios de comportamiento.

## Fuera de alcance

- Lógica de dominio, Server Actions, schema, tests de dominio.
- Dark mode.
- Cambios de navegación/IA (information architecture) o de flujos.

## Verificación

- `npx tsc --noEmit`, `npm run lint`, `npm run build` sin errores.
- Revisión visual de cada pantalla con el stack levantado (`./scripts/iniciar.sh`).
