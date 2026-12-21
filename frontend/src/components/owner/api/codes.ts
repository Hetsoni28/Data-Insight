import type { Tone } from "../ui"

const NAMES: Record<number, string> = {
  200: "OK", 201: "Created", 202: "Accepted", 204: "Done", 400: "Wrong request", 401: "Not signed in", 403: "Not allowed", 404: "Not found",
  409: "Conflict", 413: "Too large", 422: "Wrong input", 429: "Too many requests", 500: "Server error", 502: "Service failed", 503: "Not available",
}

/** "404" says little, so the meaning stands next to it. */
export const codeLabel = (code: number) => (NAMES[code] ? `${code} ${NAMES[code]}` : String(code))
export const codeTone = (code: number): Tone => (code >= 500 ? "bad" : code >= 400 ? "warn" : "good")
