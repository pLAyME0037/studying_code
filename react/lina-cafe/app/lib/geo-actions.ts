"use server";

// Server half of the province -> district -> commune -> village picker
// (webc_pos js/GeoCascade.js + src/pos/geo.c md_cascade_json /
// serve_geo_villages_options). The client component calls these actions
// instead of loading three 870 KB island scripts into the page: only the
// levels a cashier opens are queried.
import { queryAll } from "./db";

export type GeoRow = [string, string, string];

// geo_cascade_level: one [id, parent_id, name_kh] tuple per live row.
async function level(table: string, parent: string): Promise<GeoRow[]> {
  const rows = queryAll<Record<string, unknown>>(
    `SELECT id, ${parent} AS parent_id, name_kh FROM ${table} ` +
      "WHERE deleted_at IS NULL ORDER BY id ASC;",
  );
  return rows.map((r) => [
    r.id === null || r.id === undefined ? "" : String(r.id),
    r.parent_id === null || r.parent_id === undefined
      ? ""
      : String(r.parent_id),
    r.name_kh === null || r.name_kh === undefined ? "" : String(r.name_kh),
  ]);
}

// The three embedded ancestor arrays, lazily fetched once per page.
export async function geoAncestors(): Promise<{
  p: GeoRow[];
  d: GeoRow[];
  c: GeoRow[];
}> {
  return {
    p: await level("provinces", "''"),
    d: await level("districts", "province_id"),
    c: await level("communes", "district_id"),
  };
}

// serve_geo_villages_options: the leaf list for one chosen commune.
export async function geoVillages(
  communeId: string,
): Promise<{ id: string; label: string }[]> {
  if (communeId.length === 0) return [];
  const rows = queryAll<Record<string, unknown>>(
    "SELECT id, name_kh FROM villages " +
      "WHERE commune_id = ? AND deleted_at IS NULL " +
      "ORDER BY name_kh ASC;",
    communeId,
  );
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    label: String(r.name_kh ?? ""),
  }));
}
