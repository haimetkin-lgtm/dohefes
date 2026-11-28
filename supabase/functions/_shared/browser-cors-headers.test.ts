// supabase.functions.invoke שולח מהדפדפן גם authorization, apikey ו-x-client-info. פונקציה שלא מתירה אותם ב-preflight
// נחסמת בדפדפן לגמרי (קריאה מחוץ לדפדפן עדיין עובדת, ולכן קל לפספס). הבדיקה עוברת על כל פונקציה שמגדירה כותרות
// מותרות, כך שגם פונקציה חדשה לא תישכח.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FUNCTIONS = join(process.cwd(), "supabase/functions");

const browserFunctions = readdirSync(FUNCTIONS)
  .filter((name) => name.startsWith("dohefes-") && existsSync(join(FUNCTIONS, name, "index.ts")))
  .map((name) => ({ name, source: readFileSync(join(FUNCTIONS, name, "index.ts"), "utf-8") }))
  .filter(({ source }) => source.includes("corsPreflightResponse("));

describe("כותרות CORS של פונקציות שהדפדפן קורא להן", () => {
  it("כל שש הפונקציות נמצאות בבדיקה", () => {
    expect(browserFunctions.map((f) => f.name).sort()).toEqual([
      "dohefes-create-payment-order",
      "dohefes-get-product-access",
      "dohefes-get-report-data",
      "dohefes-get-tracking-data",
      "dohefes-save-report-data",
      "dohefes-save-tracking-data",
    ]);
  });

  it.each(browserFunctions)("$name מתירה את כל הכותרות שהדפדפן שולח", ({ source }) => {
    const allowed = source.match(/const ALLOWED_REQUEST_HEADERS = "([^"]+)";/)?.[1].toLowerCase().split(/\s*,\s*/) ?? [];
    for (const header of ["authorization", "apikey", "x-client-info", "content-type"]) {
      expect(allowed).toContain(header);
    }
    if (source.includes('"x-access-token"') || source.includes('"X-Access-Token"')) {
      expect(allowed).toContain("x-access-token");
    }
  });
});
