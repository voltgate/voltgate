// /api/v1/views: aktive Views für die Shell, mit den Capabilities der Anlage (für `requires`)
import {
  ErrorResponse,
  SITE_WIDE_CAPABILITIES,
  ViewList,
  type DeviceInfo,
  type SiteNode,
} from "@voltgate/sdk/schema";
import { activeViews, viewSettings } from "../../addons/views.js";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const errors = { 401: ErrorResponse, 403: ErrorResponse };

export function viewRoutes(app: App, ctx: CoreContext): void {
  const schema = { tags: ["views"], response: { 200: ViewList, ...errors } };
  app.get("/api/v1/views", { config: { scope: "read" }, schema }, async () => {
    const addons = ctx.addons.store.list();
    const views = activeViews(addons);
    const withViews = new Set(views.map((view) => view.addon));
    const settings = Object.fromEntries(
      addons
        .filter((a) => withViews.has(a.manifest.id))
        .map((a) => [a.manifest.id, viewSettings(a)]),
    );
    const capabilities = siteCapabilities(ctx.site.get().nodes, ctx.devices.list());
    return { views, settings, capabilities };
  });
}

/** Capabilities aller Geräte, die ein Knoten der Anlage bedient, dazu anlagenweite aktiver Geräte */
export function siteCapabilities(
  nodes: readonly Pick<SiteNode, "device">[],
  devices: readonly Pick<DeviceInfo, "id" | "enabled" | "provides">[],
): string[] {
  const used = new Set(nodes.flatMap((node) => (node.device ? [node.device] : [])));
  const provides = devices.filter((device) => used.has(device.id)).flatMap((d) => d.provides);
  const siteWide = devices
    .filter((device) => device.enabled)
    .flatMap((d) => d.provides.filter((id) => SITE_WIDE_CAPABILITIES.includes(id)));
  return [...new Set([...provides, ...siteWide])].sort();
}
