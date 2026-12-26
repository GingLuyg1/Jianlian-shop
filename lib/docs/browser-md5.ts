// Pure client-safe RFC 1321 MD5 + ACG-Faka V3.1.2 local signature helper.
// Runs strictly in the browser; never transmits or persists merchant secrets.

function rotateLeft(value: number, shift: number): number {
  return (value << shift) | (value >>> (32 - shift));
}

function addUnsigned(x: number, y: number): number {
  return (x + y) >>> 0;
}

function md5Cycle(state: number[], block: number[]): void {
  let [a, b, c, d] = state;

  const ff = (aa: number, bb: number, cc: number, dd: number, x: number, s: number, t: number) =>
    addUnsigned(rotateLeft(addUnsigned(addUnsigned(aa, (bb & cc) | (~bb & dd)), addUnsigned(x, t)), s), bb);
  const gg = (aa: number, bb: number, cc: number, dd: number, x: number, s: number, t: number) =>
    addUnsigned(rotateLeft(addUnsigned(addUnsigned(aa, (bb & dd) | (cc & ~dd)), addUnsigned(x, t)), s), bb);
  const hh = (aa: number, bb: number, cc: number, dd: number, x: number, s: number, t: number) =>
    addUnsigned(rotateLeft(addUnsigned(addUnsigned(aa, bb ^ cc ^ dd), addUnsigned(x, t)), s), bb);
  const ii = (aa: number, bb: number, cc: number, dd: number, x: number, s: number, t: number) =>
    addUnsigned(rotateLeft(addUnsigned(addUnsigned(aa, cc ^ (bb | ~dd)), addUnsigned(x, t)), s), bb);

  a = ff(a, b, c, d, block[0], 7, 0xd76aa478);
  d = ff(d, a, b, c, block[1], 12, 0xe8c7b756);
  c = ff(c, d, a, b, block[2], 17, 0x242070db);
  b = ff(b, c, d, a, block[3], 22, 0xc1bdceee);
  a = ff(a, b, c, d, block[4], 7, 0xf57c0faf);
  d = ff(d, a, b, c, block[5], 12, 0x4787c62a);
  c = ff(c, d, a, b, block[6], 17, 0xa8304613);
  b = ff(b, c, d, a, block[7], 22, 0xfd469501);
  a = ff(a, b, c, d, block[8], 7, 0x698098d8);
  d = ff(d, a, b, c, block[9], 12, 0x8b44f7af);
  c = ff(c, d, a, b, block[10], 17, 0xffff5bb1);
  b = ff(b, c, d, a, block[11], 22, 0x895cd7be);
  a = ff(a, b, c, d, block[12], 7, 0x6b901122);
  d = ff(d, a, b, c, block[13], 12, 0xfd987193);
  c = ff(c, d, a, b, block[14], 17, 0xa679438e);
  b = ff(b, c, d, a, block[15], 22, 0x49b40821);

  a = gg(a, b, c, d, block[1], 5, 0xf61e2562);
  d = gg(d, a, b, c, block[6], 9, 0xc040b340);
  c = gg(c, d, a, b, block[11], 14, 0x265e5a51);
  b = gg(b, c, d, a, block[0], 20, 0xe9b6c7aa);
  a = gg(a, b, c, d, block[5], 5, 0xd62f105d);
  d = gg(d, a, b, c, block[10], 9, 0x02441453);
  c = gg(c, d, a, b, block[15], 14, 0xd8a1e681);
  b = gg(b, c, d, a, block[4], 20, 0xe7d3fbc8);
  a = gg(a, b, c, d, block[9], 5, 0x21e1cde6);
  d = gg(d, a, b, c, block[14], 9, 0xc33707d6);
  c = gg(c, d, a, b, block[3], 14, 0xf4d50d87);
  b = gg(b, c, d, a, block[8], 20, 0x455a14ed);
  a = gg(a, b, c, d, block[13], 5, 0xa9e3e905);
  d = gg(d, a, b, c, block[2], 9, 0xfcefa3f8);
  c = gg(c, d, a, b, block[7], 14, 0x676f02d9);
  b = gg(b, c, d, a, block[12], 20, 0x8d2a4c8a);

  a = hh(a, b, c, d, block[5], 4, 0xfffa3942);
  d = hh(d, a, b, c, block[8], 11, 0x8771f681);
  c = hh(c, d, a, b, block[11], 16, 0x6d9d6122);
  b = hh(b, c, d, a, block[14], 23, 0xfde5380c);
  a = hh(a, b, c, d, block[1], 4, 0xa4beea44);
  d = hh(d, a, b, c, block[4], 11, 0x4bdecfa9);
  c = hh(c, d, a, b, block[7], 16, 0xf6bb4b60);
  b = hh(b, c, d, a, block[10], 23, 0xbebfbc70);
  a = hh(a, b, c, d, block[13], 4, 0x289b7ec6);
  d = hh(d, a, b, c, block[0], 11, 0xeaa127fa);
  c = hh(c, d, a, b, block[3], 16, 0xd4ef3085);
  b = hh(b, c, d, a, block[6], 23, 0x04881d05);
  a = hh(a, b, c, d, block[9], 4, 0xd9d4d039);
  d = hh(d, a, b, c, block[12], 11, 0xe6db99e5);
  c = hh(c, d, a, b, block[15], 16, 0x1fa27cf8);
  b = hh(b, c, d, a, block[2], 23, 0xc4ac5665);

  a = ii(a, b, c, d, block[0], 6, 0xf4292244);
  d = ii(d, a, b, c, block[7], 10, 0x432aff97);
  c = ii(c, d, a, b, block[14], 15, 0xab9423a7);
  b = ii(b, c, d, a, block[5], 21, 0xfc93a039);
  a = ii(a, b, c, d, block[12], 6, 0x655b59c3);
  d = ii(d, a, b, c, block[3], 10, 0x8f0ccc92);
  c = ii(c, d, a, b, block[10], 15, 0xffeff47d);
  b = ii(b, c, d, a, block[1], 21, 0x85845dd1);
  a = ii(a, b, c, d, block[8], 6, 0x6fa87e4f);
  d = ii(d, a, b, c, block[15], 10, 0xfe2ce6e0);
  c = ii(c, d, a, b, block[6], 15, 0xa3014314);
  b = ii(b, c, d, a, block[13], 21, 0x4e0811a1);
  a = ii(a, b, c, d, block[4], 6, 0xf7537e82);
  d = ii(d, a, b, c, block[11], 10, 0xbd3af235);
  c = ii(c, d, a, b, block[2], 15, 0x2ad7d2bb);
  b = ii(b, c, d, a, block[9], 21, 0xeb86d391);

  state[0] = addUnsigned(state[0], a);
  state[1] = addUnsigned(state[1], b);
  state[2] = addUnsigned(state[2], c);
  state[3] = addUnsigned(state[3], d);
}

function toHexLittleEndian(value: number): string {
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    out += ((value >>> (i * 8)) & 0xff).toString(16).padStart(2, "0");
  }
  return out;
}

export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(String(input ?? ""));
  const len = bytes.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[len] = 0x80;

  const bitLen = len * 8;
  const lowBits = bitLen >>> 0;
  const highBits = Math.floor(bitLen / 0x100000000) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, lowBits, true);
  view.setUint32(paddedLen - 4, highBits, true);

  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const block = new Array<number>(16);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      block[i] = view.getUint32(offset + i * 4, true);
    }
    md5Cycle(state, block);
  }

  return (
    toHexLittleEndian(state[0]) +
    toHexLittleEndian(state[1]) +
    toHexLittleEndian(state[2]) +
    toHexLittleEndian(state[3])
  );
}

/**
 * Computes ACG-Faka V3.1.2 signature strictly matching server `generateAcgFakaSignature`:
 *   1. Drop `sign`
 *   2. Drop strictly empty string values `""` (keep `"0"`)
 *   3. Sort keys in ASCII ascending order
 *   4. Join `k=v` with `&`, append `&key=${appKey}`
 *   5. Lowercase 32-char UTF-8 MD5
 */
export function computeAcgSignatureClient(
  params: Record<string, string>,
  appKey: string
): { signBase: string; sign: string } {
  const segments = Object.entries(params)
    .filter(([k, v]) => k !== "sign" && typeof v === "string" && v !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`);

  const signBase = `${segments.join("&")}&key=${String(appKey ?? "")}`;
  return {
    signBase,
    sign: md5Hex(signBase),
  };
}
