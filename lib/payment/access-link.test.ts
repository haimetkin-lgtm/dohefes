import { describe, expect, it } from "vitest";
import { LINK_ACCESS_BOOTSTRAP, LINK_ACCESS_GLOBAL, openReportWithAccess, takeLinkAccess } from "./access-link";
import { resolveActiveAccess, storeActiveAccess, type StorageLike } from "./payment-storage";
import type { LoadReportResult } from "./report-client";

const REPORT = "11111111-1111-1111-1111-111111111111";
const LINK = "a".repeat(64);
const STORED = "b".repeat(64);
const NOW = new Date("2026-11-28T00:00:00Z");

class FakeStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

const ACTIVE = { kind: "active", inputs: { projectName: "x" } } as unknown as LoadReportResult;

function loader(byToken: Record<string, LoadReportResult>) {
  const used: string[] = [];
  return {
    used,
    load: async (token: string) => {
      used.push(token);
      return byToken[token] ?? ({ kind: "unavailable" } as LoadReportResult);
    },
  };
}

const storedToken = (storage: StorageLike) => resolveActiveAccess(storage, REPORT, "baseReport")?.accessToken ?? null;

/** מריץ את סקריפט ה-head מול location/history מדומים */
function runBootstrap(hash: string) {
  const window: Record<string, unknown> = {};
  const replaced: string[] = [];
  const location = { hash, pathname: "/dohefes/calculator/", search: "?id=abc" };
  const history = { state: null, replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) };
  new Function("window", "location", "history", LINK_ACCESS_BOOTSTRAP)(window, location, history);
  return { window, replaced };
}

describe("סקריפט ה-head", () => {
  it("שומר את המפתח בזיכרון ומנקה אותו מהכתובת, ומשאיר את מזהה הדוח", () => {
    const { window, replaced } = runBootstrap(`#access=${LINK}`);
    expect(window[LINK_ACCESS_GLOBAL]).toBe(LINK);
    expect(replaced).toEqual(["/dohefes/calculator/?id=abc"]);
  });

  it("לא נוגע בכתובת בלי מפתח תקין", () => {
    for (const hash of ["", "#ip", "#access=short", `#access=${LINK}x`, `#access=${LINK.toUpperCase()}`]) {
      const { window, replaced } = runBootstrap(hash);
      expect(window[LINK_ACCESS_GLOBAL]).toBeUndefined();
      expect(replaced).toEqual([]);
    }
  });

  it("takeLinkAccess מחזירה את המפתח פעם אחת בלבד, ודוחה ערך לא תקין", () => {
    const host = { [LINK_ACCESS_GLOBAL]: LINK };
    expect(takeLinkAccess(host)).toBe(LINK);
    expect(takeLinkAccess(host)).toBeNull();
    expect(takeLinkAccess({ [LINK_ACCESS_GLOBAL]: "nope" })).toBeNull();
  });
});

describe("openReportWithAccess", () => {
  it("בלי מפתח בכלל: no_access, בלי קריאה לשרת", async () => {
    const { load, used } = loader({});
    expect(await openReportWithAccess(load, new FakeStorage(), REPORT, null, NOW)).toEqual({ kind: "no_access" });
    expect(used).toEqual([]);
  });

  it("מכשיר חדש עם קישור מהמייל: נטען, והמפתח נשמר לפעם הבאה", async () => {
    const storage = new FakeStorage();
    const { load } = loader({ [LINK]: ACTIVE });
    const result = await openReportWithAccess(load, storage, REPORT, LINK, NOW);
    expect(result.kind).toBe("active");
    expect(result.kind === "active" && result.accessToken).toBe(LINK);
    expect(storedToken(storage)).toBe(LINK);
  });

  it("קישור ישן שנדחה לא דורס מפתח תקף שבמכשיר", async () => {
    const storage = new FakeStorage();
    storeActiveAccess(storage, REPORT, "baseReport", STORED, NOW);
    const { load, used } = loader({ [STORED]: ACTIVE });
    const result = await openReportWithAccess(load, storage, REPORT, LINK, NOW);
    expect(result.kind === "active" && result.accessToken).toBe(STORED);
    expect(used).toEqual([LINK, STORED]);
    expect(storedToken(storage)).toBe(STORED);
  });

  it("קישור שנדחה בלי מפתח במכשיר: unavailable, ושום דבר לא נשמר", async () => {
    const storage = new FakeStorage();
    expect(await openReportWithAccess(loader({}).load, storage, REPORT, LINK, NOW)).toEqual({ kind: "unavailable" });
    expect(storedToken(storage)).toBeNull();
  });

  it("תקלה זמנית עם קישור: המפתח נשמר כדי שרענון ינסה שוב", async () => {
    const storage = new FakeStorage();
    const { load } = loader({ [LINK]: { kind: "retryable" } });
    expect(await openReportWithAccess(load, storage, REPORT, LINK, NOW)).toEqual({ kind: "retryable" });
    expect(storedToken(storage)).toBe(LINK);
  });

  it("בלי קישור, כמו קודם: מפתח שנדחה נמחק, ותקלה זמנית לא מוחקת", async () => {
    const revoked = new FakeStorage();
    storeActiveAccess(revoked, REPORT, "baseReport", STORED, NOW);
    expect(await openReportWithAccess(loader({}).load, revoked, REPORT, null, NOW)).toEqual({ kind: "unavailable" });
    expect(storedToken(revoked)).toBeNull();

    const flaky = new FakeStorage();
    storeActiveAccess(flaky, REPORT, "baseReport", STORED, NOW);
    await openReportWithAccess(loader({ [STORED]: { kind: "retryable" } }).load, flaky, REPORT, null, NOW);
    expect(storedToken(flaky)).toBe(STORED);
  });
});
