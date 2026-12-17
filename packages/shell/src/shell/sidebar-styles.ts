// Stile der Seitenleiste nach Entwurf A („.a-side“, „.a-nav“, „.a-theme“, „.a-tip“); Abstände der Shell über Tokens
import { css } from "lit";

export const sidebarStyles = css`
  :host {
    display: block;
    position: sticky;
    top: 0;
    height: 100dvh;
    width: var(--voltgate-layout-sidebar);
    box-sizing: border-box;
    background: var(--voltgate-color-surface);
    border-right: 1px solid var(--voltgate-color-border);
    color: var(--voltgate-color-text);
  }
  :host([collapsed]) {
    width: var(--voltgate-layout-sidebar-mini);
  }
  nav {
    display: flex;
    flex-direction: column;
    height: 100%;
    box-sizing: border-box;
    padding: var(--voltgate-space-4) var(--voltgate-space-3);
    overflow-y: auto;
  }
  :host([collapsed]) nav {
    align-items: center;
    padding: var(--voltgate-space-4) 10px;
    overflow: visible;
  }
  .logo {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 8px 14px;
    font-size: var(--voltgate-font-size-logo);
    font-weight: var(--voltgate-font-weight-heavy);
    letter-spacing: -0.3px;
  }
  :host([collapsed]) .logo {
    padding: 4px 0 16px;
  }
  .mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--voltgate-radius-control);
    background: var(--voltgate-color-primary);
    color: var(--voltgate-color-on-primary);
  }
  .house {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 14px;
    padding: 7px 10px;
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-control);
    font-size: var(--voltgate-font-size-meta);
    color: var(--voltgate-color-muted);
  }
  .house .name {
    flex: 1;
    color: var(--voltgate-color-text);
  }
  .house .time {
    font-size: var(--voltgate-font-size-hint);
    font-variant-numeric: tabular-nums;
  }
  .group {
    padding: 12px 10px 6px;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-caption);
    font-weight: var(--voltgate-font-weight-bold);
    letter-spacing: 0.8px;
    text-transform: uppercase;
  }
  .sep {
    width: 28px;
    margin: 10px 0;
    border-top: 1px solid var(--voltgate-color-border);
  }
  .item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: var(--voltgate-radius-control);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-sm);
    text-decoration: none;
  }
  .item[aria-current="page"] {
    background: var(--voltgate-color-tint-primary);
    color: var(--voltgate-color-primary);
    font-weight: var(--voltgate-font-weight-bold);
  }
  .item:hover {
    color: var(--voltgate-color-text);
  }
  .item[aria-current="page"]:hover {
    color: var(--voltgate-color-primary);
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    margin-left: auto;
    padding: 1px 7px;
    border-radius: var(--voltgate-radius-full);
    background: var(--voltgate-color-neutral-strong);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-caption);
    font-weight: var(--voltgate-font-weight-bold);
  }
  :host([collapsed]) .item {
    width: 44px;
    height: 40px;
    justify-content: center;
    padding: 0;
    box-sizing: border-box;
  }
  .dot {
    position: absolute;
    top: 7px;
    right: 8px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--voltgate-color-primary);
  }
  .tip {
    display: none;
    position: absolute;
    left: 50px;
    top: 8px;
    z-index: 5;
    padding: 4px 9px;
    border-radius: var(--voltgate-radius-sm);
    background: var(--voltgate-color-text);
    color: var(--voltgate-color-surface);
    font-size: var(--voltgate-font-size-hint);
    font-weight: var(--voltgate-font-weight-bold);
    white-space: nowrap;
  }
  .item:hover .tip,
  .item:focus-visible .tip {
    display: block;
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
    padding: 10px 2px;
  }
  :host([collapsed]) .foot {
    flex-direction: column;
    padding: 10px 0;
  }
  .collapse {
    margin-left: auto;
  }
  :host([collapsed]) .collapse {
    margin-left: 0;
  }
  button {
    font: inherit;
    cursor: pointer;
  }
  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-control);
    background: var(--voltgate-color-surface);
    color: var(--voltgate-color-muted);
  }
  .theme {
    display: inline-flex;
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-control);
    overflow: hidden;
  }
  .theme button {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border: none;
    background: none;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .theme button + button {
    border-left: 1px solid var(--voltgate-color-border);
  }
  .theme button[aria-pressed="true"] {
    background: var(--voltgate-color-tint-primary);
    color: var(--voltgate-color-primary);
    font-weight: var(--voltgate-font-weight-bold);
  }
  a:focus-visible,
  button:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
    outline-offset: 1px;
  }
`;
