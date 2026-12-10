export type DateFormat = "locale" | "dmy" | "mdy" | "ymd" | "custom";
export type HourFormat = "locale" | "24" | "12";

export const DATE_FORMATS: readonly DateFormat[] = ["locale", "dmy", "mdy", "ymd", "custom"];
export const HOUR_FORMATS: readonly HourFormat[] = ["locale", "24", "12"];

export type FormatOptions = {
  showDate: boolean;
  showSeconds: boolean;
  dateFormat?: DateFormat;
  datePattern?: string;
  hourFormat?: HourFormat;
  locale?: string;
  timeZone?: string;
};

export type ZoneOptions = {
  locale?: string;
  timeZone?: string;
};

const DEFAULT_DATE_PATTERN = "DD.MM.YYYY";
const DATE_TOKEN_VALUES = ["YYYY", "YY", "MMM", "MM", "DD"] as const;

type DateValues = { year: string; month: string; day: string };

function formatParts(ms: number, options: ZoneOptions, fields: Intl.DateTimeFormatOptions): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat(options.locale, {
    ...fields,
    timeZone: options.timeZone,
  }).formatToParts(ms);
}

function dateValues(ms: number, options: ZoneOptions): DateValues {
  const fields: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit" };
  const parts = formatParts(ms, options, fields);
  const pick = (type: "year" | "month" | "day"): string => parts.find((part) => part.type === type)?.value ?? "";
  return { year: pick("year"), month: pick("month"), day: pick("day") };
}

function isSameLocalDay(ms: number, now: number, options: ZoneOptions): boolean {
  const a = dateValues(ms, options);
  const b = dateValues(now, options);
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

function localeDate(ms: number, options: ZoneOptions): string {
  const fields: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit" };
  return formatParts(ms, options, fields)
    .filter((part) => part.type === "year" || part.type === "month" || part.type === "day")
    .map((part) => part.value)
    .join(".");
}

function shortMonth(ms: number, options: ZoneOptions): string {
  return formatParts(ms, options, { month: "short" }).find((part) => part.type === "month")?.value ?? "";
}

function customDate(ms: number, pattern: string, values: DateValues, options: ZoneOptions): string {
  let month = "";
  let matched = false;
  const resolve = (token: (typeof DATE_TOKEN_VALUES)[number]): string => {
    switch (token) {
      case "YYYY":
        return values.year;
      case "YY":
        return values.year.slice(-2);
      case "MMM":
        month = month || shortMonth(ms, options);
        return month;
      case "MM":
        return values.month;
      case "DD":
        return values.day;
    }
  };
  let output = "";
  let index = 0;
  while (index < pattern.length) {
    const token = DATE_TOKEN_VALUES.find((candidate) => pattern.startsWith(candidate, index));
    if (token === undefined) {
      output += pattern[index];
      index += 1;
      continue;
    }
    matched = true;
    output += resolve(token);
    index += token.length;
  }
  return matched ? output : `${values.day}.${values.month}.${values.year}`;
}

export function formatDate(
  ms: number,
  options: { dateFormat: DateFormat; datePattern: string; locale?: string; timeZone?: string },
): string {
  const zone: ZoneOptions = { locale: options.locale, timeZone: options.timeZone };
  const values = dateValues(ms, zone);
  switch (options.dateFormat) {
    case "dmy":
      return `${values.day}.${values.month}.${values.year}`;
    case "mdy":
      return `${values.month}/${values.day}/${values.year}`;
    case "ymd":
      return `${values.year}-${values.month}-${values.day}`;
    case "custom":
      return customDate(ms, options.datePattern || DEFAULT_DATE_PATTERN, values, zone);
    default:
      return localeDate(ms, zone);
  }
}

export function formatClock(
  ms: number,
  hourFormat: HourFormat,
  showSeconds: boolean,
  options: ZoneOptions = {},
): string {
  if (hourFormat === "12") {
    const fields: Intl.DateTimeFormatOptions = {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    };
    if (showSeconds) {
      fields.second = "2-digit";
    }
    const parts = formatParts(ms, options, fields);
    const pick = (type: "hour" | "minute" | "second" | "dayPeriod"): string =>
      parts.find((part) => part.type === type)?.value ?? "";
    const values = [pick("hour"), pick("minute")];
    if (showSeconds) {
      values.push(pick("second"));
    }
    return `${values.join(":")} ${pick("dayPeriod")}`;
  }
  const fields: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  };
  if (showSeconds) {
    fields.second = "2-digit";
  }
  const parts = formatParts(ms, options, fields);
  const pick = (type: "hour" | "minute" | "second"): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const values = [pick("hour"), pick("minute")];
  if (showSeconds) {
    values.push(pick("second"));
  }
  return values.join(":");
}

export function formatTimestamp(ms: number, options: FormatOptions, now: number = Date.now()): string {
  const time = formatClock(ms, options.hourFormat ?? "locale", options.showSeconds, options);
  if (!options.showDate || isSameLocalDay(ms, now, options)) {
    return time;
  }
  const date = formatDate(ms, {
    dateFormat: options.dateFormat ?? "locale",
    datePattern: options.datePattern ?? DEFAULT_DATE_PATTERN,
    locale: options.locale,
    timeZone: options.timeZone,
  });
  return `${date} ${time}`;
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
