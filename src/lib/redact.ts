// Removes secrets from text before it is logged or shown.
//
// Some providers echo part of the key in their error messages (for example
// "Incorrect API key provided: sk-abc***xyz"). We never want even a fragment
// of a key in logs, so every provider error goes through this first.

const KEY_PATTERNS: RegExp[] = [
  /gsk_[A-Za-z0-9*]{8,}/g, // Groq
  /sk-ant-[A-Za-z0-9_*-]{8,}/g, // Anthropic
  /sk-[A-Za-z0-9_*-]{8,}/g, // OpenAI and many OpenAI-compatible providers
  /AIza[0-9A-Za-z_*-]{20,}/g, // Google / Gemini (classic format)
  /\bAQ\.[0-9A-Za-z_*-]{20,}/g, // Google / Gemini (newer "AQ." format)
  /(postgres(?:ql)?:\/\/[^:/\s]+:)[^@\s]+@/g, // password inside a database URL
];

export function redactSecrets(input: string, knownSecrets: (string | undefined)[] = []) {
  let output = input;
  for (const value of knownSecrets) {
    if (value && value.length >= 8) output = output.split(value).join("[redacted]");
  }
  for (const pattern of KEY_PATTERNS) {
    output = output.replace(pattern, (match, dbPrefix?: string) =>
      typeof dbPrefix === "string" && match.startsWith("postgres")
        ? `${dbPrefix}[redacted]@`
        : "[redacted]",
    );
  }
  return output;
}
