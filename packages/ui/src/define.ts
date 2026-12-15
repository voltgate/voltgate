// Registriert ein Custom Element nur einmal (Shell und Addons laden dieselben Module)
export function defineElement(name: string, element: CustomElementConstructor): void {
  if (!customElements.get(name)) customElements.define(name, element);
}
