// A small, synchronous, dependency-free, cross-environment stable hash used as
// the `paramsHash` trust anchor. It is NOT cryptographic — it only needs to be
// stable and collision-resistant enough that "same params ⇒ same hash" holds,
// so an audit can confirm two runs used identical settings.

/** Canonical JSON with sorted keys, so object key order never changes the hash. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** FNV-1a (64-bit, via BigInt) hex digest of the canonical string. */
export function stableHash(value: unknown): string {
  const str = stableStringify(value);
  const FNV_OFFSET = 0xcbf29ce484222325n;
  const FNV_PRIME = 0x100000001b3n;
  const MASK = 0xffffffffffffffffn;
  let hash = FNV_OFFSET;
  for (let i = 0; i < str.length; i++) {
    hash ^= BigInt(str.charCodeAt(i));
    hash = (hash * FNV_PRIME) & MASK;
  }
  return hash.toString(16).padStart(16, "0");
}
