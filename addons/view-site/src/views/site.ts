// Seite „Anlage“: Baum-Editor (Knoten anlegen, bearbeiten, verschieben, sortieren, löschen),
// Speichern als Ganzes mit Version; Fehler des Cores erscheinen am jeweiligen Knoten
import type {
  CapabilityList,
  DeviceInfo,
  DeviceList,
  Site,
  SiteIssue,
  SiteNode,
} from "@voltgate/sdk/schema";
import { apiErrorText, type ViewApiError, type ViewContext } from "@voltgate/sdk/view";
import type { ReorderDetail, VoltgateForm } from "@voltgate/ui";
import "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import {
  applyValues,
  deviceOptions,
  isContainer,
  nodeForm,
  nodeId,
  type NodeForm,
  removeNode,
  reorder,
  upsert,
} from "../model.js";
import { siteStyles } from "./styles.js";

interface Editing extends NodeForm {
  draft: SiteNode;
  isNew: boolean;
}

export class SitePage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    site: { state: true },
    nodes: { state: true },
    editing: { state: true },
    issues: { state: true },
    message: { state: true },
    error: { state: true },
    conflict: { state: true },
  };
  static override styles = [siteStyles, css``];
  declare ctx: ViewContext;
  declare site: Site | undefined;
  declare nodes: SiteNode[];
  declare editing: Editing | undefined;
  declare issues: SiteIssue[];
  declare message: string;
  declare error: string;
  declare conflict: boolean;
  private devices: DeviceInfo[] = [];
  private capabilityNames = new Map<string, string>();

  constructor() {
    super();
    this.site = undefined;
    this.nodes = [];
    this.editing = undefined;
    this.issues = [];
    this.message = "";
    this.error = "";
    this.conflict = false;
  }

  private offEnv: (() => void) | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.offEnv = this.ctx.onEnvChange(() => this.requestUpdate());
    void this.load();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offEnv?.();
  }

  override render() {
    const t = this.ctx.t;
    return html`<voltgate-page-header
        heading=${t("view-site.nav")}
        theme=${this.ctx.theme()}
      ></voltgate-page-header>
      <voltgate-card heading=${t("view-site.title")}>
        <div class="stack">
          ${this.site ? this.renderTree() : html`<p class="hint">${t("view-site.loading")}</p>`}
          ${this.renderActions()} ${this.renderMessages()}
        </div>
      </voltgate-card>`;
  }

  private renderTree() {
    const grid = this.nodes.find((node) => node.type === "grid");
    if (grid) return this.renderNode(grid);
    if (this.editing?.draft.type === "grid") return this.renderEditor(this.editing);
    return html`<p class="hint" data-testid="empty">${this.ctx.t("view-site.empty")}</p>
      <voltgate-button variant="primary" @click=${() => this.startNew(null)}
        >${this.ctx.t("view-site.createGrid")}</voltgate-button
      >`;
  }

  private renderNode(node: SiteNode): unknown {
    const editing = this.editing;
    const editingThis = editing && !editing.isNew && editing.draft.id === node.id;
    return html`<div class="node" data-node=${node.id}>
      ${this.renderRow(node)} ${this.renderIssues(node)}
      ${editingThis ? this.renderEditor(editing) : nothing} ${this.renderStorageActions(node)}
      ${isContainer(node) ? this.renderChildren(node) : nothing}
    </div>`;
  }

  /** Slot `storage.actions` (z. B. Strategie Batterie), nur für gespeicherte Speicher-Knoten */
  private renderStorageActions(node: SiteNode) {
    const saved = this.site?.nodes.find((each) => each.id === node.id);
    if (node.type !== "storage" || saved?.type !== "storage") return nothing;
    return html`<voltgate-slot
      name="storage.actions"
      .props=${{ storage: saved }}
    ></voltgate-slot>`;
  }

  private renderRow(node: SiteNode) {
    const t = this.ctx.t;
    const locked = node.type === "grid" && this.nodes.some((each) => each.parent === node.id);
    return html`<div class="row">
      <strong>${node.name}</strong>
      <voltgate-badge>${t(`view-site.type.${node.type}`)}</voltgate-badge>
      <span class="hint">${this.bindingText(node)}</span>
      <span class="spacer"></span>
      <voltgate-button @click=${() => this.startEdit(node)}>${t("view-site.edit")}</voltgate-button>
      <voltgate-button variant="danger" ?disabled=${locked} @click=${() => this.deleteNode(node)}
        >${t("view-site.remove")}</voltgate-button
      >
    </div>`;
  }

  private renderIssues(node: SiteNode) {
    return this.issues
      .filter((issue) => issue.node === node.id)
      .map(
        (issue) =>
          html`<p class="error" data-issue=${issue.code}>
            ${this.ctx.t(`view-site.issue.${issue.code}`)}
          </p>`,
      );
  }

  private renderChildren(node: SiteNode) {
    const children = this.nodes.filter((each) => each.parent === node.id);
    const adding = this.editing?.isNew && this.editing.draft.parent === node.id;
    return html`<div class="children">
      ${children.length > 0 ? this.renderSortable(children) : nothing}
      ${adding && this.editing ? this.renderEditor(this.editing) : nothing}
      <voltgate-button @click=${() => this.startNew(node)} data-add=${node.id}
        >${this.ctx.t("view-site.add")}</voltgate-button
      >
    </div>`;
  }

  /** Geschwister per Drag-and-Drop sortieren */
  private renderSortable(children: SiteNode[]) {
    const onReorder = (event: CustomEvent<ReorderDetail>) => {
      event.stopPropagation();
      this.changeNodes(reorder(this.nodes, event.detail.order));
    };
    return html`<voltgate-sortable-list
      handle-label=${this.ctx.t("view-site.move")}
      .items=${children}
      .keyOf=${(node: SiteNode) => node.id}
      .renderItem=${(node: SiteNode) => this.renderNode(node)}
      @voltgate-reorder=${onReorder}
    ></voltgate-sortable-list>`;
  }

  private renderEditor(editing: Editing) {
    const t = this.ctx.t;
    return html`<div class="editor" data-testid="node-editor">
      <voltgate-form
        .schema=${editing.schema}
        .values=${editing.values}
        .devices=${deviceOptions(this.devices)}
        .t=${t}
        @voltgate-change=${this.onFormChange}
      ></voltgate-form>
      <div class="actions">
        <voltgate-button variant="primary" @click=${this.applyDraft}
          >${t("view-site.apply")}</voltgate-button
        >
        <voltgate-button @click=${() => (this.editing = undefined)}
          >${t("view-site.cancel")}</voltgate-button
        >
      </div>
    </div>`;
  }

  private renderActions() {
    const t = this.ctx.t;
    const dirty =
      this.site !== undefined && JSON.stringify(this.nodes) !== JSON.stringify(this.site.nodes);
    return html`<div class="actions">
      <voltgate-button variant="primary" ?disabled=${!dirty} @click=${this.save}
        >${t("view-site.save")}</voltgate-button
      >
      <voltgate-button ?disabled=${!dirty && !this.conflict} @click=${() => void this.load()}
        >${t(this.conflict ? "view-site.reload" : "view-site.discard")}</voltgate-button
      >
      ${dirty ? html`<span class="hint">${t("view-site.unsaved")}</span>` : nothing}
    </div>`;
  }

  private renderMessages() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    return this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing;
  }

  /** „Gerät · Capability“ eines Knotens */
  private bindingText(node: SiteNode): string {
    if (!node.device) return "";
    const device = this.devices.find((each) => each.id === node.device)?.name ?? node.device;
    const name = node.capability ? this.capabilityNames.get(node.capability) : undefined;
    return name ? `${device} · ${this.ctx.t(name)}` : device;
  }

  private startNew(parent: SiteNode | null): void {
    const type = parent ? "consumer" : "grid";
    const draft = { id: "", type, name: "", parent: parent?.id ?? null, settings: {} } as SiteNode;
    this.edit(draft, true);
  }

  private startEdit(node: SiteNode): void {
    this.edit(node, false);
  }

  private edit(draft: SiteNode, isNew: boolean): void {
    this.editing = { draft, isNew, ...nodeForm(draft, this.nodes) };
    this.message = "";
  }

  /** Typ und Capability bestimmen die Felder; nur dann folgt der Entwurf dem Formular */
  private readonly onFormChange = (event: CustomEvent<{ key: string }>) => {
    if (event.detail.key !== "type" && event.detail.key !== "capability") return;
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    const editing = this.editing;
    if (form && editing) this.edit(applyValues(editing.draft, form.value), editing.isNew);
  };

  private readonly applyDraft = () => {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    const editing = this.editing;
    if (!form || !editing || !form.validate()) return;
    const node = applyValues(editing.draft, form.value);
    if (editing.isNew)
      node.id = nodeId(
        node.name,
        this.nodes.map((each) => each.id),
      );
    this.changeNodes(upsert(this.nodes, node));
    this.editing = undefined;
  };

  private deleteNode(node: SiteNode): void {
    this.changeNodes(removeNode(this.nodes, node.id));
    if (this.editing?.draft.id === node.id) this.editing = undefined;
  }

  private changeNodes(nodes: SiteNode[]): void {
    this.nodes = nodes;
    this.message = "";
  }

  /** Fehlergrenze: Anlage, Geräte und Capabilities laden */
  private async load(): Promise<void> {
    try {
      const [site, devices, capabilities] = await Promise.all([
        this.ctx.api<Site>("/api/v1/site"),
        this.ctx.api<DeviceList>("/api/v1/devices"),
        this.ctx.api<CapabilityList>("/api/v1/capabilities"),
      ]);
      this.devices = devices.devices;
      this.capabilityNames = new Map(capabilities.capabilities.map((c) => [c.id, c.name]));
      Object.assign(this, { site, nodes: site.nodes, issues: [], error: "", conflict: false });
      this.editing = undefined;
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }

  /** Fehlergrenze des Speicherns; `site-invalid` markiert die Knoten, `site-conflict` bietet Neuladen */
  private readonly save = async () => {
    const site = this.site;
    if (!site) return;
    try {
      const body = { version: site.version, nodes: this.nodes };
      const saved = await this.ctx.api<Site>("/api/v1/site", { method: "PUT", body });
      Object.assign(this, { site: saved, nodes: saved.nodes, issues: [], error: "" });
      this.message = this.ctx.t("view-site.saved", { version: saved.version });
    } catch (err) {
      const { code, details } = err as Partial<ViewApiError>;
      this.issues = code === "site-invalid" ? ((details?.issues ?? []) as SiteIssue[]) : [];
      this.conflict = code === "site-conflict";
      this.error = apiErrorText(this.ctx.t, err);
    }
  };
}

customElements.define("view-site-page", SitePage);
