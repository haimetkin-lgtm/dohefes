// קישור אישי לדוח (נשלח במייל ללקוח של המסלול בהתאמה אישית): ‎/calculator/?id=<דוח>#access=<מפתח>
// המפתח נמצא אחרי ה-# כדי שלא יישלח לשרת. סקריפט קצר ב-<head> מוציא אותו מהכתובת לפני שכלי מדידה כלשהו רץ.
import { resolveActiveAccess, revokeActiveAccess, storeActiveAccess, type StorageLike } from "./payment-storage";
import type { LoadReportResult } from "./report-client";

export const LINK_ACCESS_GLOBAL = "__dohefesLinkAccess";

/** רץ ב-<head> בזמן פענוח העמוד: שומר את המפתח בזיכרון העמוד ומנקה אותו מהכתובת. */
export const LINK_ACCESS_BOOTSTRAP = `(function(){var m=/^#access=([0-9a-f]{64})$/.exec(location.hash);if(m){window.${LINK_ACCESS_GLOBAL}=m[1];history.replaceState(history.state,"",location.pathname+location.search);}})();`;

export interface LinkAccessHost {
  [LINK_ACCESS_GLOBAL]?: unknown;
}

/** קורא את המפתח שהגיע בקישור, פעם אחת. */
export function takeLinkAccess(host: LinkAccessHost): string | null {
  const value = host[LINK_ACCESS_GLOBAL];
  delete host[LINK_ACCESS_GLOBAL];
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export type OpenReportResult =
  | { kind: "active"; accessToken: string; inputs: Extract<LoadReportResult, { kind: "active" }>["inputs"] }
  | { kind: "retryable" }
  | { kind: "unavailable" }
  | { kind: "no_access" };

/**
 * פותח דוח שמור: קודם עם המפתח מהקישור, ואם אין או שנדחה, עם המפתח השמור במכשיר.
 * מפתח מהקישור נשמר רק אחרי שהשרת קיבל אותו (או בתקלה זמנית, כדי שרענון ינסה שוב), כך שקישור ישן
 * לא דורס מפתח תקף. ההרשאה עצמה נבדקת בשרת בלבד.
 */
export async function openReportWithAccess(
  load: (accessToken: string) => Promise<LoadReportResult>,
  storage: StorageLike,
  reportId: string,
  linkToken: string | null,
  now: Date
): Promise<OpenReportResult> {
  const stored = resolveActiveAccess(storage, reportId, "baseReport")?.accessToken ?? null;
  if (!linkToken && !stored) return { kind: "no_access" };

  if (linkToken) {
    const loaded = await load(linkToken);
    if (loaded.kind === "active") {
      storeActiveAccess(storage, reportId, "baseReport", linkToken, now);
      return { kind: "active", accessToken: linkToken, inputs: loaded.inputs };
    }
    if (loaded.kind === "retryable") {
      if (!stored) storeActiveAccess(storage, reportId, "baseReport", linkToken, now);
      return { kind: "retryable" };
    }
    if (!stored || stored === linkToken) {
      if (stored) revokeActiveAccess(storage, reportId, "baseReport");
      return { kind: "unavailable" };
    }
  }

  const loaded = await load(stored as string);
  if (loaded.kind === "active") return { kind: "active", accessToken: stored as string, inputs: loaded.inputs };
  if (loaded.kind === "retryable") return { kind: "retryable" };
  revokeActiveAccess(storage, reportId, "baseReport");
  return { kind: "unavailable" };
}
