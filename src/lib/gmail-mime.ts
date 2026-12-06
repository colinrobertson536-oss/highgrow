// Builds the raw RFC 822 message Gmail's send API takes (pure, no network).

function base64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

function base64Url(input: string): string {
  return base64Utf8(input).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Email headers must be ASCII: non-ASCII (em dash, curly quotes) goes as an
 * RFC 2047 encoded-word, or mail clients show mojibake.
 */
export function encodeHeaderWord(value: string): string {
  // eslint-disable-next-line no-control-regex -- ASCII range check by design
  if (/^[\x00-\x7F]*$/.test(value)) return value;
  return `=?UTF-8?B?${base64Utf8(value)}?=`;
}

/** Strip CR/LF so a value can't add extra headers. */
function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildRawEmail(opts: {
  to: string;
  subject: string;
  body: string;
  /** Adds a List-Unsubscribe header (a mailto: or https: link). */
  listUnsubscribe?: string;
}): string {
  const isHtml = /<[a-z][\s\S]*>/i.test(opts.body);
  const contentType = isHtml ? 'text/html; charset="UTF-8"' : 'text/plain; charset="UTF-8"';
  // Base64 body so 8-bit UTF-8 characters travel intact.
  const bodyB64 = base64Utf8(opts.body).replace(/(.{76})/g, "$1\r\n");
  const lines = [`To: ${oneLine(opts.to)}`, `Subject: ${encodeHeaderWord(oneLine(opts.subject))}`];
  if (opts.listUnsubscribe) {
    lines.push(`List-Unsubscribe: <${oneLine(opts.listUnsubscribe)}>`);
    if (!opts.listUnsubscribe.startsWith("mailto:"))
      lines.push("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
  }
  lines.push(
    "MIME-Version: 1.0",
    `Content-Type: ${contentType}`,
    "Content-Transfer-Encoding: base64",
    "",
    bodyB64,
  );
  return base64Url(lines.join("\r\n"));
}
