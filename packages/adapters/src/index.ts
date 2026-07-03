// @bonus-builder/adapters — the data seam.

export type { BonusDataAdapter, FetchInputsOptions, FetchClassesOptions, EngineInputData } from "./adapter.js";
export { monthRange } from "./adapter.js";
export { createKulaMcpAdapter, fetchKulaLocations } from "./adapter-kula-mcp.js";
export type { ExecuteQuery, LocationRow } from "./adapter-kula-mcp.js";
export { createCsvAdapter } from "./adapter-csv.js";
export type { CsvSources } from "./adapter-csv.js";
export { parseCsv } from "./csv.js";
export { classesSql, attendanceSql, returnedSql, locationsSql, sqlLiteral } from "./sql.js";
export type { SqlRange } from "./sql.js";
