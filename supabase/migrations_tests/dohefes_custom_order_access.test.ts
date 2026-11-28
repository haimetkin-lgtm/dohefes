// בדיקות טקסטואליות על מיגרציית הגישה לדוח בהתאמה אישית. ההתנהגות עצמה נבדקה מול המסד בטרנזקציה שנגללה לאחור.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261128000100_dohefes_custom_order_access.sql"), "utf-8");
const code = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

describe("dohefes_grant_custom_order_access", () => {
  it("לא משנה טבלאות, אילוצים או policies", () => {
    expect(code).not.toMatch(/alter table|drop |create table|create policy/i);
  });

  it("דורשת תשלום שאושר בקארדקום ודוח קיים", () => {
    for (const condition of [
      "v_order.paid is not true",
      "v_order.report_id is null",
      "v_order.cardcom_deal_number is null",
      "v_order.cardcom_low_profile_code is null",
      "coalesce(v_order.cardcom_expected_agorot, 0) <= 0",
    ]) {
      expect(code).toContain(condition);
    }
  });

  it("רק service_role יכול להריץ, עם search_path קבוע ונעילת שורה", () => {
    expect(code).toContain("security definer");
    expect(code).toContain("set search_path = pg_catalog, public");
    expect(code).toContain("for update");
    expect(code).toContain("revoke execute on function dohefes_grant_custom_order_access(uuid, text) from public, anon, authenticated;");
    expect(code).toContain("grant execute on function dohefes_grant_custom_order_access(uuid, text) to service_role;");
  });

  it("קריאה חוזרת מחליפה רק את ה-hash, ולא מחזירה הרשאה שבוטלה", () => {
    const rotate = code.slice(code.indexOf("if found then"), code.indexOf("'rotated'"));
    expect(rotate).toContain("update dohefes_payment_orders set access_token_hash = p_access_token_hash");
    expect(rotate).not.toContain("entitlement_status");
  });
});
