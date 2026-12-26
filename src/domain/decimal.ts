import Decimal from "decimal.js";

// Precisión holgada para encadenar multiplicaciones de montos × coeficientes
// sin pérdida; el redondeo final siempre es explícito (toFixed).
Decimal.set({ precision: 40 });

export { Decimal };
