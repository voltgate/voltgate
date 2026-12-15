// Stufen der Berechtigung: admin ⊇ control ⊇ read
import type { Scope } from "@voltgate/sdk/schema";

const RANK: Record<Scope, number> = { read: 1, control: 2, admin: 3 };

/** Erlaubt `granted` den Zugriff mit Stufe `required`? */
export function scopeAllows(granted: Scope | null, required: Scope): boolean {
  return granted !== null && RANK[granted] >= RANK[required];
}
