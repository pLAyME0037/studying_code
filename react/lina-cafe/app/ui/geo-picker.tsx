"use client";

// Province -> district -> commune -> village picker, the React port of
// webc_pos js/GeoCascade.js (province/district/commune are UI-only
// navigation; only the village select carries the form field). The three
// ancestor lists arrive from a server action once per page instead of an
// 870 KB inline island, and the leaf list is fetched only for the commune
// the cashier actually opens.
import { useEffect, useRef, useState } from "react";
import { geoAncestors, geoVillages } from "@/app/lib/geo-actions";

type GeoRow = [string, string, string];
type Ancestors = { p: GeoRow[]; d: GeoRow[]; c: GeoRow[] };
type VillageOption = { id: string; label: string };
type Chain = { province: string; district: string; commune: string };

// One request per page, shared by every picker (create form + each row).
let ancestorsPromise: Promise<Ancestors> | null = null;

function loadAncestors(): Promise<Ancestors> {
  if (ancestorsPromise === null) ancestorsPromise = geoAncestors();
  return ancestorsPromise;
}

function rowsFor(rows: GeoRow[], parent: string): GeoRow[] {
  return rows.filter((r) => r[1] === parent);
}

export function GeoPicker({
  name,
  formId,
  required,
  defaultValue,
  defaultLabel,
  defaultChain,
  className,
}: {
  name: string;
  formId?: string;
  required?: boolean;
  defaultValue?: string;
  defaultLabel?: string;
  defaultChain?: Chain | null;
  className: string;
}) {
  const create = formId === undefined;
  const [data, setData] = useState<Ancestors | null>(null);
  const [province, setProvince] = useState("");
  const [district, setDistrict] = useState("");
  const [commune, setCommune] = useState("");
  const [village, setVillage] = useState(defaultValue ?? "");
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const villageRequest = useRef(0);

  useEffect(() => {
    let live = true;
    loadAncestors().then((a) => {
      if (!live) return;
      setData(a);
      if (!defaultValue || defaultChain === null || defaultChain === undefined) {
        return;
      }
      setProvince(defaultChain.province);
      setDistrict(defaultChain.district);
      setCommune(defaultChain.commune);
      geoVillages(defaultChain.commune).then((opts) => {
        if (live) setVillages(opts);
      });
    });
    return () => {
      live = false;
    };
  }, [defaultValue, defaultChain]);

  function onProvince(next: string) {
    setProvince(next);
    setDistrict("");
    setCommune("");
    setVillage("");
    setVillages([]);
  }

  function onDistrict(next: string) {
    setDistrict(next);
    setCommune("");
    setVillage("");
    setVillages([]);
  }

  function onCommune(next: string) {
    setCommune(next);
    setVillage("");
    const request = villageRequest.current + 1;
    villageRequest.current = request;
    if (next === "") {
      setVillages([]);
      return;
    }
    geoVillages(next).then((opts) => {
      if (villageRequest.current === request) setVillages(opts);
    });
  }

  const provinces = data === null ? [] : data.p;
  const districts = data === null ? [] : rowsFor(data.d, province);
  const communes = data === null ? [] : rowsFor(data.c, district);
  const hasStored = defaultLabel !== undefined && defaultLabel !== "";
  const storedOutside =
    hasStored && !villages.some((o) => o.id === defaultValue);

  return (
    <div data-geo-cascade="" className="w-full">
      <select
        data-geo="province"
        form={formId}
        disabled={data === null}
        value={province}
        onChange={(e) => onProvince(e.target.value)}
        aria-label={create ? "Select Province" : "Province"}
        className={className}
      >
        <option value="">{create ? "Select Province" : "Province"}</option>
        {provinces.map((r) => (
          <option key={r[0]} value={r[0]}>
            {r[2]}
          </option>
        ))}
      </select>
      <select
        data-geo="district"
        form={formId}
        disabled={province === ""}
        value={district}
        onChange={(e) => onDistrict(e.target.value)}
        aria-label={create ? "Select District" : "District"}
        className={className}
      >
        <option value="">{create ? "Select District" : "District"}</option>
        {districts.map((r) => (
          <option key={r[0]} value={r[0]}>
            {r[2]}
          </option>
        ))}
      </select>
      <select
        data-geo="commune"
        form={formId}
        disabled={district === ""}
        value={commune}
        onChange={(e) => onCommune(e.target.value)}
        aria-label={create ? "Select Commune" : "Commune"}
        className={className}
      >
        <option value="">{create ? "Select Commune" : "Commune"}</option>
        {communes.map((r) => (
          <option key={r[0]} value={r[0]}>
            {r[2]}
          </option>
        ))}
      </select>
      <select
        name={name}
        data-geo="village"
        form={formId}
        required={required}
        value={village}
        onChange={(e) => setVillage(e.target.value)}
        aria-label="Village"
        className={className}
      >
        <option value="">{data === null ? "None" : "Select Village"}</option>
        {villages.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
        {storedOutside && <option value={defaultValue}>{defaultLabel}</option>}
      </select>
    </div>
  );
}
