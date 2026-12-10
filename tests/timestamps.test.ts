import { describe, expect, test } from "bun:test";
import { formatClock, formatDate, formatTimestamp, resolveTimestamps } from "../src/timestamps.js";
import type { FormatOptions } from "../src/timestamps.js";

const bucharest: FormatOptions = {
  showDate: true,
  showSeconds: true,
  locale: "ro-RO",
  timeZone: "Europe/Bucharest",
};

const base = Date.UTC(2026, 5, 15, 6, 30, 45);
const nextDay = Date.UTC(2026, 5, 16, 6, 0, 0);

describe("formatTimestamp", () => {
  test("afiseaza doar ora pentru aceeasi zi locala", () => {
    expect(formatTimestamp(base, bucharest, base + 3_600_000)).toBe("09:30:45");
    expect(formatTimestamp(base, { ...bucharest, locale: "en-US" }, base)).toBe("09:30:45");
  });

  test("afiseaza data pentru o zi anterioara", () => {
    expect(formatTimestamp(base, bucharest, nextDay)).toBe("15.06.2026 09:30:45");
  });

  test("ordoneaza componentele dupa localizare", () => {
    expect(formatTimestamp(base, { ...bucharest, locale: "en-US" }, nextDay)).toBe("06.15.2026 09:30:45");
  });

  test("trece corect peste granita de an", () => {
    const ms = Date.UTC(2025, 11, 31, 21, 59, 0);
    const now = Date.UTC(2026, 0, 1, 10, 0, 0);
    expect(formatTimestamp(ms, bucharest, now)).toBe("31.12.2025 23:59:00");
    expect(formatTimestamp(ms, { ...bucharest, locale: "en-US" }, now)).toBe("12.31.2025 23:59:00");
  });

  test("respecta showSeconds false", () => {
    expect(formatTimestamp(base, { ...bucharest, showSeconds: false }, nextDay)).toBe("15.06.2026 09:30");
  });

  test("respecta showDate false", () => {
    expect(formatTimestamp(base, { ...bucharest, showDate: false }, nextDay)).toBe("09:30:45");
  });

  test("detecteaza ziua locala dupa fusul orar, nu dupa UTC", () => {
    const lateUtc = Date.UTC(2026, 5, 15, 23, 30, 0);
    const earlyUtc = Date.UTC(2026, 5, 16, 0, 10, 0);
    expect(formatTimestamp(lateUtc, bucharest, earlyUtc)).toBe("02:30:00");
    const beforeMidnight = Date.UTC(2026, 5, 15, 20, 30, 0);
    expect(formatTimestamp(beforeMidnight, bucharest, earlyUtc)).toBe("15.06.2026 23:30:00");
  });

  test("gestioneaza trecerea la ora de vara in Europe/Bucharest", () => {
    const before = Date.UTC(2026, 2, 29, 0, 30, 0);
    const after = Date.UTC(2026, 2, 29, 1, 30, 0);
    expect(formatTimestamp(before, bucharest, before)).toBe("02:30:00");
    expect(formatTimestamp(after, bucharest, after)).toBe("04:30:00");
  });

  test("gestioneaza trecerea la ora de vara in America/New_York", () => {
    const options: FormatOptions = {
      showDate: true,
      showSeconds: true,
      locale: "en-US",
      timeZone: "America/New_York",
    };
    const before = Date.UTC(2026, 2, 8, 6, 30, 0);
    const after = Date.UTC(2026, 2, 8, 7, 30, 0);
    expect(formatTimestamp(before, options, before)).toBe("01:30:00");
    expect(formatTimestamp(after, options, after)).toBe("03:30:00");
  });
});

describe("formatDate", () => {
  test("presets render the same instant in each layout", () => {
    const ms = Date.UTC(2026, 5, 15, 6, 30);
    const base = { datePattern: "DD.MM.YYYY", locale: "ro-RO", timeZone: "Europe/Bucharest" };
    expect(formatDate(ms, { ...base, dateFormat: "dmy" })).toBe("15.06.2026");
    expect(formatDate(ms, { ...base, dateFormat: "mdy" })).toBe("06/15/2026");
    expect(formatDate(ms, { ...base, dateFormat: "ymd" })).toBe("2026-06-15");
  });

  test("a custom pattern substitutes the known tokens and keeps literals", () => {
    const ms = Date.UTC(2026, 5, 15, 6, 30);
    const options = { dateFormat: "custom" as const, datePattern: "DD MMM YYYY [zi]", locale: "ro-RO", timeZone: "Europe/Bucharest" };
    expect(formatDate(ms, options)).toBe("15 iun. 2026 [zi]");
  });

  test("a custom pattern without tokens falls back to the default layout", () => {
    const ms = Date.UTC(2026, 5, 15, 6, 30);
    expect(formatDate(ms, { dateFormat: "custom", datePattern: "hello", locale: "ro-RO", timeZone: "Europe/Bucharest" })).toBe("15.06.2026");
  });
});

describe("formatClock", () => {
  test("hour formats differ and seconds follow showSeconds", () => {
    const ms = Date.UTC(2026, 5, 15, 6, 30, 45);
    const opts = { timeZone: "Europe/Bucharest" };
    expect(formatClock(ms, "24", false, opts)).toBe("09:30");
    expect(formatClock(ms, "24", true, opts)).toBe("09:30:45");
    expect(formatClock(ms, "12", false, { ...opts, locale: "en-US" })).toBe("9:30 AM");
  });
});

describe("formatTimestamp date gating", () => {
  test("keeps early-morning local times on their own local day", () => {
    const ms = Date.UTC(2026, 5, 15, 23, 30, 0);
    expect(formatTimestamp(ms, bucharest, Date.UTC(2026, 5, 16, 0, 10, 0))).toBe("02:30:00");
    expect(formatTimestamp(ms, bucharest, Date.UTC(2026, 5, 18, 10, 0, 0))).toBe("16.06.2026 02:30:00");
  });
});

describe("resolveTimestamps", () => {
  test("intoarce null pentru valori lipsa", () => {
    expect(resolveTimestamps({})).toEqual({ created: null, completed: null });
    expect(resolveTimestamps({ time: {} })).toEqual({ created: null, completed: null });
  });

  test("ignora valorile zero sau nefinite", () => {
    expect(resolveTimestamps({ time: { created: 0, completed: 0 } })).toEqual({
      created: null,
      completed: null,
    });
    expect(resolveTimestamps({ time: { created: Number.NaN, completed: Number.NaN } })).toEqual({
      created: null,
      completed: null,
    });
  });

  test("pastreaza valorile valide, inclusiv cele din viitor", () => {
    const created = 1_750_000_000_000;
    const completed = created + 120_000;
    expect(resolveTimestamps({ time: { created, completed } })).toEqual({ created, completed });
    const future = Date.UTC(2030, 0, 1);
    expect(resolveTimestamps({ time: { created: future, completed: future } })).toEqual({
      created: future,
      completed: future,
    });
  });

  test("nu inventeaza completed cand lipseste", () => {
    expect(resolveTimestamps({ time: { created: 1_750_000_000_000 } }).completed).toBeNull();
  });
});
