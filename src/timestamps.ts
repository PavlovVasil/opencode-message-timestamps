export type FormatOptions = {
  showDate: boolean;
  showSeconds: boolean;
  locale?: string;
  timeZone?: string;
};

function formatParts(
  ms: number,
  options: FormatOptions,
  fields: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat(options.locale, {
    ...fields,
    timeZone: options.timeZone,
  }).formatToParts(ms);
}

// Valorile de data in ordinea locala, fara separatori
function dateValues(ms: number, options: FormatOptions): string[] {
  const fields: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit" };
  return formatParts(ms, options, fields)
    .filter((part) => part.type === "year" || part.type === "month" || part.type === "day")
    .map((part) => part.value);
}

function formatTime(ms: number, options: FormatOptions): string {
  const fields: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  };
  if (options.showSeconds) {
    fields.second = "2-digit";
  }
  const parts = formatParts(ms, options, fields);
  const pick = (type: "hour" | "minute" | "second"): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const values = [pick("hour"), pick("minute")];
  if (options.showSeconds) {
    values.push(pick("second"));
  }
  return values.join(":");
}

function isSameLocalDay(ms: number, now: number, options: FormatOptions): boolean {
  return dateValues(ms, options).join("-") === dateValues(now, options).join("-");
}

export function formatTimestamp(ms: number, options: FormatOptions, now: number = Date.now()): string {
  const time = formatTime(ms, options);
  if (!options.showDate || isSameLocalDay(ms, now, options)) {
    return time;
  }
  const date = dateValues(ms, options).join(".");
  return `${date} ${time}`;
}

export function formatForWidth(
  ms: number,
  options: FormatOptions & { width: number },
  now: number = Date.now(),
): string {
  if (options.width <= 0) {
    return "";
  }
  const withoutDate: FormatOptions & { width: number } = { ...options, showDate: false };
  const minimal: FormatOptions & { width: number } = { ...withoutDate, showSeconds: false };
  const candidates = [
    formatTimestamp(ms, options, now),
    formatTimestamp(ms, withoutDate, now),
    formatTimestamp(ms, minimal, now),
  ];
  for (const candidate of candidates) {
    if (candidate.length <= options.width) {
      return candidate;
    }
  }
  const shortest = candidates[candidates.length - 1];
  return shortest.length > options.width ? shortest.slice(0, options.width) : shortest;
}

function positiveTimestamp(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function resolveTimestamps(message: {
  time?: { created?: number; completed?: number };
}): { created: number | null; completed: number | null } {
  const time = message.time;
  return {
    created: positiveTimestamp(time?.created),
    completed: positiveTimestamp(time?.completed),
  };
}
