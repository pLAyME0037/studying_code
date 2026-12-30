// Deployment flag (webc_pos src/http/serve.c webc_dev_mode): any non-empty
// WEBC_DEV value except "0" turns on dev-only routes (GRN receiving).
export function devMode(): boolean {
  const v = process.env.WEBC_DEV;
  return typeof v === "string" && v.length > 0 && v !== "0";
}
