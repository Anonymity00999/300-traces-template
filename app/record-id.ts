// Stable IDs carry an offline retry through to the same private record.
export function newRecordId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
}

// A display reference, never a reading pass or a lookup credential.
export function receiptCode(id: string) {
  return id.replace(/-/g, "").slice(-8).toUpperCase();
}
