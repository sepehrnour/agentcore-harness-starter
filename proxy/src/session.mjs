// No auth (see README's "No auth (by design)" section): there is no verified
// identity to scope sessions to, so sessions are client-chosen. This regex
// still blocks injection into the runtime session id (colons, slashes, etc.)
// — it is NOT a cross-user isolation guarantee.
const CLIENT_ID_RE = /^[A-Za-z0-9-]{16,64}$/;

export function scopeSessionId(clientSessionId) {
  if (!CLIENT_ID_RE.test(clientSessionId ?? "")) {
    throw new Error("invalid client session id");
  }
  const scoped = `anon:${clientSessionId}`;
  if (scoped.length < 33) {
    // InvokeHarness requires >= 33 chars; "anon:" + a UUID client id is 41
    // chars, comfortably clearing the minimum.
    throw new Error("scoped session id too short");
  }
  if (scoped.length > 128) throw new Error("scoped session id too long");
  return scoped;
}
