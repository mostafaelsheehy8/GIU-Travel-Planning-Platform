/**
 * A random temporary password that meets the backend rule (8+ characters,
 * a letter and a digit), made with the browser's secure random generator.
 * The admin can edit it before saving.
 */
export function generateTemporaryPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + digits;
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  const pick = (set: string, n: number) => set[n % set.length];
  const chars = Array.from(bytes, (n) => pick(all, n));
  chars[0] = pick(letters, bytes[0]);
  chars[1] = pick(digits, bytes[1]);
  return chars.join("");
}
