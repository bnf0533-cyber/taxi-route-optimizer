export interface ParsedWhatsAppLine {
  rawLine: string;
  query: string;
  passengerName?: string;
  phone?: string;
  note?: string;
}

const ISRAELI_PHONE_REGEX = /(?:\+972[-\s]?|0)(?:5\d|[23489])[-\s]?\d{3}[-\s]?\d{4}\b/;

/**
 * Parses a pasted multi-line WhatsApp message (or plain address list) into clean address queries
 * plus optional passenger name and phone number extracted from each line.
 */
export function parseWhatsAppAddressList(rawText: string): ParsedWhatsAppLine[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const parsed: ParsedWhatsAppLine[] = [];

  for (const rawLine of lines) {
    let working = rawLine;

    // Strip leading WhatsApp timestamps like "[14:32, 12/05/2026] דני:" if someone copied whole chat lines
    working = working.replace(/^\[?\d{1,2}[:.]\d{2}(?:,\s*[\d./-]+)?\]?\s*[^:]{1,25}:\s*/, '');

    // Strip leading numbering, bullets, emojis, arrows
    working = working.replace(/^[\s\d]+[.)\-:]\s*/, '');
    working = working.replace(/^[-•*▪▫►▶➤📍🚕🚖🏠📌✅\u200f\u200e]+\s*/u, '');
    working = working.replace(/[📍🚕🚖🏠📌✅📞☎️]/gu, ' ').trim();

    if (working.length < 3) continue;

    // Skip obvious non-address header lines like "רשימת נסיעות:" or "כתובות:"
    if (/^(?:רשימת\s+)?(?:כתובות|נסיעות|נוסעים|איסופים|פיזור)\s*:?$/u.test(working)) {
      continue;
    }

    // Extract Israeli phone number if present
    let phone: string | undefined;
    const phoneMatch = working.match(ISRAELI_PHONE_REGEX);
    if (phoneMatch) {
      phone = phoneMatch[0].replace(/\s+/g, '');
      working = working.replace(phoneMatch[0], ' ');
    }

    // Extract parenthetical note/name e.g. "(דני)" or "(דירה 4)"
    let passengerName: string | undefined;
    let note: string | undefined;
    const parenMatch = working.match(/\(([^)]+)\)/);
    if (parenMatch) {
      const inside = parenMatch[1].trim();
      working = working.replace(parenMatch[0], ' ').trim();
      if (inside) {
        if (/\d/.test(inside)) {
          note = inside;
        } else {
          passengerName = inside;
        }
      }
    }

    // Clean leftover empty parentheses
    working = working.replace(/\(\s*\)/g, '').trim();

    // Split by " - " or " | " or " – " to separate address from passenger name
    const sepParts = working.split(/\s+[-–—|]\s+/);
    let query = working;

    if (sepParts.length >= 2) {
      const first = sepParts[0].trim();
      const rest = sepParts.slice(1).join(' - ').trim();

      // Heuristic: the part with digits (house number) or city/street keywords is usually the address
      const firstHasDigits = /\d/.test(first);
      const restHasDigits = /\d/.test(rest);

      if (!firstHasDigits && restHasDigits) {
        // Format: "דני כהן - דיזנגוף 100 תל אביב"
        passengerName = passengerName ? `${first} (${passengerName})` : first;
        query = rest;
      } else {
        // Format: "דיזנגוף 100 תל אביב - דני כהן"
        query = first;
        if (rest) {
          passengerName = passengerName ? `${passengerName} - ${rest}` : rest;
        }
      }
    }

    // Clean extra whitespace and trailing punctuation
    query = query.replace(/\s+/g, ' ').replace(/^[,;:\-\s]+|[,;:\-\s]+$/g, '').trim();

    if (query.length < 2) continue;

    parsed.push({
      rawLine,
      query,
      passengerName,
      phone,
      note,
    });
  }

  return parsed;
}
