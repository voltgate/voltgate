// Typen für serve-release.mjs (E2E-Tests starten den Release-Server im Prozess)
import type { Server } from "node:http";

export function compareSemver(a: string, b: string): number;
export function latestVersion(dir: string): string | null;
export function resolveFile(dir: string, urlPath: string): string | null;
export function createReleaseServer(dir: string, log?: (line: string) => void): Server;
