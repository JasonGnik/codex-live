// The widget record the shell reads. The Rust side owns the copy that is saved;
// this only applies a snapshot to the document.

export type Placement = "expanded" | "collapsed";

export interface WindowState {
  placement: Placement;
  x: number | null;
  y: number | null;
  launch_at_login: boolean;
  width: number;
  height: number;
}

export function applyChrome(state: WindowState) {
  const root = document.documentElement;
  root.style.setProperty("--shell-w", `${state.width}px`);
  root.style.setProperty("--shell-h", `${state.height}px`);
  document.body.dataset.placement = state.placement;
  const shell = document.getElementById("shell");
  const charm = document.getElementById("charm");
  if (shell) shell.hidden = state.placement !== "expanded";
  if (charm) charm.hidden = state.placement !== "collapsed";
}
