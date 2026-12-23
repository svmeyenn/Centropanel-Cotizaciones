// El pais del contacto se deduce del prefijo del telefono. Es un dato del lead,
// distinto del mercado que lo administra (id_pais: 1 Chile, 2 Peru).

const PREFIJOS: Record<string, string> = {
  "1": "US", "7": "RU", "20": "EG", "27": "ZA", "30": "GR", "31": "NL", "32": "BE", "33": "FR", "34": "ES", "36": "HU",
  "39": "IT", "40": "RO", "41": "CH", "43": "AT", "44": "GB", "45": "DK", "46": "SE", "47": "NO", "48": "PL", "49": "DE",
  "51": "PE", "52": "MX", "53": "CU", "54": "AR", "55": "BR", "56": "CL", "57": "CO", "58": "VE", "60": "MY", "61": "AU",
  "62": "ID", "63": "PH", "64": "NZ", "65": "SG", "66": "TH", "81": "JP", "82": "KR", "84": "VN", "86": "CN", "90": "TR",
  "91": "IN", "92": "PK", "93": "AF", "94": "LK", "95": "MM", "98": "IR",
  "212": "MA", "213": "DZ", "216": "TN", "234": "NG", "244": "AO", "254": "KE", "351": "PT", "352": "LU", "353": "IE",
  "354": "IS", "358": "FI", "359": "BG", "370": "LT", "371": "LV", "372": "EE", "380": "UA", "381": "RS", "385": "HR",
  "386": "SI", "420": "CZ", "421": "SK", "501": "BZ", "502": "GT", "503": "SV", "504": "HN", "505": "NI", "506": "CR",
  "507": "PA", "509": "HT", "590": "GP", "591": "BO", "592": "GY", "593": "EC", "594": "GF", "595": "PY", "597": "SR",
  "598": "UY", "599": "CW", "966": "SA", "971": "AE", "972": "IL", "974": "QA",
};

// El +1 lo comparten Estados Unidos, Canada y varias islas: decide el codigo de area.
const CANADA = "204 226 236 249 250 263 289 306 343 354 365 367 368 382 387 403 416 418 428 431 437 438 450 468 474 506 514 519 548 579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905".split(" ");
const CARIBE: Record<string, string> = { "787": "PR", "939": "PR", "809": "DO", "829": "DO", "849": "DO", "876": "JM", "658": "JM", "868": "TT", "242": "BS", "246": "BB" };

export interface PaisContactoDato {
  iso: string;
  nombre: string;
  // Sin prefijo internacional: se asume el pais del mercado.
  supuesto: boolean;
}

const nombres = new Intl.DisplayNames(["es"], { type: "region" });
const dato = (iso: string, supuesto = false): PaisContactoDato => ({ iso, nombre: nombres.of(iso) ?? iso, supuesto });

export function paisDeTelefono(telefono: string | null | undefined, idPais?: number | null): PaisContactoDato | null {
  const t = (telefono ?? "").trim();
  const digitos = t.replace(/\D/g, "");
  if (digitos.length < 8) return null;
  if (t.startsWith("+") || t.startsWith("00")) {
    const d = t.startsWith("+") ? digitos : digitos.slice(2);
    if (d.startsWith("1")) {
      const area = d.slice(1, 4);
      return dato(CANADA.includes(area) ? "CA" : (CARIBE[area] ?? "US"));
    }
    for (const largo of [3, 2, 1]) {
      const iso = PREFIJOS[d.slice(0, largo)];
      if (iso) return dato(iso);
    }
    return null;
  }
  if (digitos.length === 11 && digitos.startsWith("56")) return dato("CL");
  if (digitos.length === 11 && digitos.startsWith("51")) return dato("PE");
  if (digitos.length === 9 && digitos.startsWith("9")) return dato(idPais === 2 ? "PE" : "CL", true);
  return null;
}
