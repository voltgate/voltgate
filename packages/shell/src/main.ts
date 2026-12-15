// Einstieg der Shell: Theme-Tokens, UI-Komponenten, Darstellung, App-Rahmen
import "@voltgate/ui/tokens.css";
import "@voltgate/ui";
import { applyTheme } from "./preferences.js";
import "./app-root.js";

applyTheme();
document.body.style.margin = "0";
