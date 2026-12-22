/** Looks of sinth:ui. All but "plain" use translucent surfaces (lib/ui/looks). */
export const UI_LOOKS = ["plain", "facet", "clear", "frosted"] as const;
export type UiLook = (typeof UI_LOOKS)[number];

/** Names of the stylesheets in lib/ui/looks that make up a look, in cascade order. */
export function lookStyles(look: UiLook): string[] {
  switch (look) {
    case "facet": return ["facet", "glass", "glass-fallback"];
    case "frosted": return ["frosted", "glass", "glass-dialog", "glass-fallback"];
    case "clear": return ["glass", "clear", "glass-dialog", "glass-fallback"];
    default: return [];
  }
}
