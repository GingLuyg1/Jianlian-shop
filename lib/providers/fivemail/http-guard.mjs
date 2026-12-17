export const MAX_FIVEMAIL_RESPONSE_BYTES = 512 * 1024;

export function isRedirectStatus(status) {
  return Number.isInteger(status) && status >= 300 && status < 400;
}

/**
 * Reads an HTTP Response body as UTF-8 text while enforcing a strict byte ceiling
 * to protect the server from oversized or malicious upstream responses.
 */
export async function readBoundedResponseText(response, maxBytes = MAX_FIVEMAIL_RESPONSE_BYTES) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : MAX_FIVEMAIL_RESPONSE_BYTES;
  const contentLengthRaw = response?.headers?.get?.("content-length");
  if (contentLengthRaw) {
    const declared = Number(contentLengthRaw);
    if (Number.isFinite(declared) && declared > limit) {
      try {
        await response.body?.cancel?.();
      } catch {
        // Ignore cancel errors
      }
      const err = new Error(`Response content-length ${declared} exceeds limit ${limit}`);
      err.code = "RESPONSE_TOO_LARGE";
      throw err;
    }
  }

  if (response?.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let totalBytes = 0;
    let out = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > limit) {
          try {
            await reader.cancel();
          } catch {
            // Ignore cancel errors
          }
          const err = new Error(`Response body exceeds limit ${limit} bytes`);
          err.code = "RESPONSE_TOO_LARGE";
          throw err;
        }
        out += decoder.decode(value, { stream: true });
      }
      out += decoder.decode();
      return out;
    } finally {
      try {
        reader.releaseLock?.();
      } catch {
        // Ignore lock release errors
      }
    }
  }

  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > limit) {
    const err = new Error(`Response text exceeds limit ${limit} bytes`);
    err.code = "RESPONSE_TOO_LARGE";
    throw err;
  }
  return text;
}
