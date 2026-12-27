# Manual de usuario — Deptos

Guía para operar el sistema de administración de inmuebles en alquiler. Pensada para el
propietario: cómo cargar tus datos, registrar pagos y facturas, y entender qué muestra cada
pantalla. No requiere conocimientos técnicos.

> Para instalar o desplegar el sistema, ver el [README](../README.md).

---

## 1. Ingresar

En `http://localhost:3000` (o la dirección de tu instalación) vas a la pantalla **Ingresar**:
escribí tu **email** y **contraseña** y tocá **Entrar**. Si las credenciales son incorrectas,
aparece un aviso. Tras varios intentos fallidos el acceso se bloquea unos minutos.

Arriba siempre tenés el **menú**: Dashboard · Vencimientos · Ingesta · Contratos · Inmuebles ·
Inquilinos · Reportes, con tu email y el botón **Salir**.

**Para cambiar tu email o contraseña**, tocá tu email arriba a la derecha (**Mi cuenta**). Pide la
contraseña actual y, al guardar, hay que volver a ingresar. Si seguís usando la contraseña de ejemplo,
cambiala: es pública.

---

## 2. Orden recomendado para cargar todo

La primera vez conviene cargar en este orden (cada paso usa el anterior):

1. **Inmueble** — la propiedad.
2. **Cuentas de servicio** del inmueble (Edenor, Aysa, ABL, expensas, seguro…).
3. **Inquilino** — la persona o empresa.
4. **Contrato** — vincula un inmueble con un inquilino.
5. **Obligaciones** del contrato — el alquiler y cada servicio recurrente.

A partir de ahí el sistema **genera solo los vencimientos** de cada período (con el botón
*Materializar vencimientos* del Dashboard, o automáticamente cada día). Vos solo registrás
facturas y pagos a medida que ocurren.

---

## 3. Dashboard

Es la pantalla de inicio. Muestra, a la fecha de hoy:

- **📈 Ajustes de alquiler propuestos** — aumentos calculados por índice, esperando tu confirmación.
- **🔴 En mora** — vencimientos pasados sin pagar.
- **🟡 Próximos 15 días** — lo que vence pronto.
- **📄 Facturas faltantes** — servicios variables cuya factura todavía no cargaste.
- **📎 Comprobantes faltantes** — pagos que requieren comprobante y no se presentó.

Para **ordenar** las listas, tocá el encabezado **Inmueble**, **Tipo** o **Vence** (por defecto, por
vencimiento). El orden se aplica a todas las listas a la vez.

Dos botones arriba:

- **Índices + ajustes** — trae los índices ICL/IPC actualizados y recalcula los ajustes propuestos.
- **Materializar vencimientos** — genera los vencimientos pendientes (normalmente no hace falta:
  corre solo a diario y al crear una obligación).

---

## 4. Inmuebles y cuentas de servicio

En **Inmuebles** creás cada propiedad (alias, dirección, localidad, tipo, partida ABL).

Dentro de cada inmueble cargás sus **cuentas de servicio**. Por cada una:

- **Proveedor**: Aysa, Edenor, Edesur, Metrogas, ABL/AGIP, Expensas, Seguro, Internet u Otro.
- **Identificador**: nº de cliente / partida / nº de póliza.
- **Titular** (opcional).
- **Aseguradora** y **Renovación de póliza**: solo aparecen cuando el proveedor es **Seguro**
  (la aseguradora también para *Otro*).

Podés **Editar**, **Desactivar** (la cuenta deja de usarse pero queda el historial) o **Borrar**
(solo si no tiene obligaciones asociadas). Un inmueble se puede borrar solo si no tiene contratos
ni cuentas; si tiene historial, **Desactivalo**.

---

## 5. Inquilinos

En **Inquilinos** cargás personas o empresas (nombre, tipo, DNI, CUIT/CUIL, email, teléfono).
Se pueden editar siempre, y borrar solo si no figuran en ningún contrato.

---

## 6. Contratos

En **Contratos** creás un contrato eligiendo inmueble + inquilino y completando:

- **Vigencia** (inicio y fin), **destino** (vivienda/comercial/temporario).
- **Alquiler inicial** y **moneda** (ARS/USD).
- **Día de vencimiento** del alquiler.
- **Índice pactado** (ICL, IPC, MANUAL o NINGUNO) y cada cuántos meses se ajusta.

Desde el listado entrás al **detalle** de un contrato, donde podés:

- **Editar** los datos del contrato o **Finalizar** el contrato (pasa a finalizado y desactiva
  sus obligaciones: deja de generar vencimientos).
- Administrar las **obligaciones** (ver abajo).
- Ver y aplicar **ajustes de alquiler** (ver §9).

---

## 7. Obligaciones

Una **obligación** es una plantilla de algo que se paga periódicamente: el alquiler o cada
servicio. Define quién la maneja y con qué frecuencia; de ahí el sistema genera los vencimientos.

Campos:

- **Tipo**: ALQUILER, o un servicio (Aysa, Edenor, Metrogas, ABL, Expensas, Seguro, etc.).
- **Cuenta de servicio** asociada (para los servicios).
- **Paga** (pagador operativo): quién paga o presenta el comprobante.
- **A cargo de**: quién soporta económicamente el gasto. *Puede ser distinto de quién paga* — por
  ejemplo el propietario adelanta el ABL pero lo soporta el inquilino.
- **Periodicidad**: mensual, bimestral, trimestral, semestral o anual.
- **Día de vencimiento**: solo para el **alquiler**. En los servicios la fecha real llega con la
  factura (por la casilla de email o cargada a mano).
- **Requiere comprobante**: si hay que adjuntar comprobante de pago.

El **monto** se maneja solo: el **alquiler** toma el monto del contrato (con sus ajustes); los
**servicios** quedan sin monto hasta que cargás la factura.

Sobre cada obligación podés:

- **Editar** — los cambios afectan **solo los períodos futuros**; los vencimientos ya generados no
  se tocan.
- **Desactivar** — deja de generar nuevos períodos; los existentes quedan.
- **Eliminar** — borra la obligación y sus vencimientos **solo si no tienen historial** (ni
  facturas, ni pagos, ni comprobantes). Si tiene historial, usá *Desactivar*.

---

## 8. Vencimientos (el día a día)

En **Vencimientos** está cada período concreto a cobrar/pagar. Cada uno tiene tres estados
independientes: **factura**, **pago** y **comprobante**. "En mora" se deduce de la fecha y el pago.

Por cada vencimiento podés:

- **Registrar la factura** (servicios variables): cargás el **monto real** y, si difiere, la
  **fecha de vencimiento** real.
- **Registrar un pago**: monto, fecha, medio (transferencia, efectivo, Mercado Pago, débito
  automático, otro) y quién pagó. **Un mismo pago puede cubrir varios vencimientos** (p. ej.
  alquiler + expensas juntos).
- **Adjuntar el comprobante** (si la obligación lo requiere) y luego **Verificar** o **Rechazar**.
- **Eliminar un pago** registrado por error.
- **Anular** un vencimiento (con un motivo): sale de mora/deuda/reportes. Requiere que no tenga
  pagos aplicados.

---

## 9. Ingesta de facturas por email

Si configuraste una casilla de email dedicada, el sistema **lee las facturas automáticamente**.

- Lo que **coincide** con una cuenta y un vencimiento pendiente se **factura solo**.
- La factura va al período del **mes en que vence**. Si ese período ya tiene otra factura, o no
  existe, pasa a revisión. Los avisos repetidos de una misma factura no se cargan dos veces.
- Lo **dudoso** (no se reconoció la cuenta, faltan datos, hay ambigüedad) va a una **cola de
  revisión** — nunca se descarta en silencio.

En **Ingesta**:

- **Revisar casilla ahora** — fuerza la lectura de la casilla en el momento (sin esperar al ciclo
  automático).
- **Última revisión** — cuándo se leyó la casilla y con qué resultado. Si se pone en amarillo,
  falló o hace más de un día que nadie la lee.
- **En revisión** — por cada email pendiente ves el remitente, el PDF, y los datos extraídos.
  Elegís el **vencimiento destino** y confirmás con **Facturar**, o lo **Descartás**.
  - Si la cuenta coincide, el selector te muestra solo sus vencimientos.
  - Para una **factura vencida** de un período anterior que todavía no tiene vencimiento, el
    selector ofrece esos períodos pasados (desde el inicio del contrato) para crearlo al facturar.
- **Edenor no manda el importe**: el sistema reconoce el inmueble (por cuenta o domicilio), corrige
  la fecha y deja elegido el período; solo falta escribir el **monto** y tocar **Facturar**.
- **Expensas con cupón de pago**: se cargan solas si la cuenta está cargada como
  `edificio-UF` (por ejemplo `123-045`).
- **Grupos plegados** al final de la cola: facturas de domicilios que no están en deptos y mails que
  no parecen facturas. No se borra nada; podés descartarlos todos juntos y recuperarlos después.
- **Últimos procesados / descartados** — historial; una descartada se puede **Recuperar** o
  **Borrar** definitivamente. Las procesadas no se borran (son historial contable).

---

## 10. Ajustes de alquiler

Para contratos con índice pactado (ICL o IPC), el sistema **propone el aumento** en cada hito,
usando los índices oficiales (BCRA / INDEC). La propuesta aparece en el Dashboard y en el detalle
del contrato.

- El aumento **no se aplica solo**: lo revisás y tocás **Aplicar**. Solo afecta los **alquileres
  futuros impagos**.
- También podés **proponer un ajuste manual** (fecha + nuevo monto) desde el detalle del contrato.

---

## 11. Reportes

En **Reportes** elegís un **mes** y ves:

- **Resumen por inmueble**: por cada obligación del mes, lo esperado, lo pagado y el saldo,
  separando **a cargo de** quién está cada gasto. Incluye el total **a liquidar al inquilino**
  cuando el propietario adelantó gastos que soporta el inquilino.
- **Deuda acumulada por contrato** a la fecha, con la cantidad de vencimientos impagos.

---

## 12. Alertas

Si están configurados los canales (email y/o Telegram), el sistema **avisa** por vencimiento
próximo, vencimiento pasado, factura faltante y comprobante faltante. Las alertas se generan y
envían solas mientras el proceso de fondo (*worker*) esté corriendo; si una alerta deja de
corresponder (porque ya pagaste, por ejemplo) se descarta.

---

## 13. Respaldos

Tus datos viven en la base de datos y los archivos en `storage/`. La instalación incluye scripts
de **backup** y **restore** (ver el README); conviene programar el backup en el sistema operativo.
Al desactivar o borrar entidades nunca se pierde el historial contable: lo que tiene movimientos
se **desactiva**, no se elimina.
