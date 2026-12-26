"use client";

import { createContext, useContext } from "react";

export type SystemStyle = "default" | "ios";
export type SystemPreference = {
  style: SystemStyle;
  personal: boolean;
  identity?: { id: string; name: string };
  change: (style: SystemStyle, personal: boolean) => void;
};

export const SystemStyleContext = createContext<SystemPreference>({
  style: "default", personal: false, change: () => {},
});

export function useIOSControls() {
  return useContext(SystemStyleContext).style === "ios";
}

export const NativeSettingsContext = createContext(false);
export function useNativeSettings() {
  return useContext(NativeSettingsContext);
}
