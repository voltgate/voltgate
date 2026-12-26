// Abstand der schwebenden Reiter-Leiste vom unteren Bildschirmrand, auch für alles, was darüber liegt
import { css } from "lit";

/**
 * Im Browser 8 px. Als Web-App auf dem Home-Bildschirm meldet iOS unten 34 px Safe Area; eine schwebende
 * Leiste braucht davon nur so viel, dass sie über dem Home-Indikator (unterste 13 px) liegt.
 */
export const navOffset = css`max(var(--voltgate-space-2), min(env(safe-area-inset-bottom, 0px), 22px))`;
