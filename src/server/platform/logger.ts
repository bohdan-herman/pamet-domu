import "server-only";

/**
 * Structured JSON logs for Workers Logs (architecture § 13). Never log document
 * text, questions, answers, e-mails or tokens (CLAUDE.md rule 10): keys on the
 * denylist are dropped to "[redacted]" and string values are scrubbed of
 * e-mail addresses, bearer tokens, JWTs and credentials in URLs.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

const DENYLIST = new Set([
  "password",
  "passwd",
  "secret",
  "token",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "apikey",
  "authorization",
  "cookie",
  "setcookie",
  "email",
  "phone",
  "address",
  "firstname",
  "lastname",
  "fullname",
  "displayname",
  "text",
  "question",
  "answer",
  "prompt",
  "content",
  "body",
  "quote",
  "pdf",
  "pdfbase64",
  "connectionstring",
  "databaseurl",
]);

const REDACTED = "[redacted]";
const MAX_DEPTH = 5;

const SCRUBBERS: [RegExp, string][] = [
  [/\b(postgres(?:ql)?|https?):\/\/[^\s:/@]+:[^\s@]+@/gi, "$1://[redacted]@"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]"],
  [/\b(password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*[^\s,;&]+/gi, "$1=[redacted]"],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "[jwt]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
];

const normaliseKey = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");

export function scrubString(value: string): string {
  return SCRUBBERS.reduce(
    (out, [pattern, replacement]) => out.replace(pattern, replacement),
    value,
  );
}

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubString(value);
  if (value instanceof Error) return serializeError(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[truncated]";
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      DENYLIST.has(normaliseKey(key)) ? REDACTED : redact(item, depth + 1),
    ]),
  );
}

/** Errors keep their name, code (e.g. a Postgres SQLSTATE) and a scrubbed message. */
export function serializeError(error: Error): LogFields {
  const code = (error as { code?: unknown }).code;
  return {
    name: error.name,
    message: scrubString(error.message),
    ...(typeof code === "string" ? { code } : {}),
  };
}

type Sink = (line: string, level: LogLevel) => void;

const consoleSink: Sink = (line, level) => {
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
};

export function createLogger(base: LogFields = {}, sink: Sink = consoleSink): Logger {
  const write = (level: LogLevel, msg: string, fields: LogFields = {}) => {
    const record = redact({ ...base, ...fields }) as LogFields;
    sink(JSON.stringify({ level, msg, time: new Date().toISOString(), ...record }), level);
  };
  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (fields) => createLogger({ ...base, ...fields }, sink),
  };
}
