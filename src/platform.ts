/**
 * Platform flags are injected so unit tests do not import Obsidian.
 * The plugin reads the real flags from `obsidian` `Platform` in main.ts.
 *
 * Logged and shown values:
 * - Android when `isAndroid` is set (Obsidian Android)
 * - Mobile for other phone/tablet builds (for example iOS)
 * - Desktop otherwise
 */
export interface PlatformFlags {
  isDesktop: boolean;
  isMobile: boolean;
  isAndroid: boolean;
  isIos: boolean;
}

export type PlatformLabel = "Desktop" | "Android" | "Mobile";

export function platformLabel(flags: PlatformFlags): PlatformLabel {
  if (flags.isAndroid) return "Android";
  if (flags.isMobile) return "Mobile";
  return "Desktop";
}

export interface CapabilityReport {
  platform: PlatformLabel;
  isDesktopOnly: false;
  network: "requestUrl";
  files: "vault";
  ui: "Modal/Notice/SettingTab";
  childProcess: false;
  nodeFs: false;
  electron: false;
}

export function capabilityReport(flags: PlatformFlags): CapabilityReport {
  return {
    platform: platformLabel(flags),
    isDesktopOnly: false,
    network: "requestUrl",
    files: "vault",
    ui: "Modal/Notice/SettingTab",
    childProcess: false,
    nodeFs: false,
    electron: false,
  };
}
