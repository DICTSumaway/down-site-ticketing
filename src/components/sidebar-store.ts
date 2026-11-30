"use client";
/**
 * Tiny shared state for the left menu, used by the sidebar and the top bar:
 *  - collapsed: desktop sidebar shows icons only (remembered in this browser);
 *  - mobileOpen: on phones, the slide-out menu is showing.
 */
import { useSyncExternalStore } from "react";

const KEY = "sidebar-collapsed";
let collapsed = false;
let mobileOpen = false;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    collapsed = window.localStorage.getItem(KEY) === "1";
  } catch {
    /* private mode: just use the default */
  }
}

function emit() {
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function setCollapsed(v: boolean) {
  collapsed = v;
  try {
    window.localStorage.setItem(KEY, v ? "1" : "0");
  } catch {
    /* ignore */
  }
  emit();
}

export function setMobileOpen(v: boolean) {
  mobileOpen = v;
  emit();
}

export function useCollapsed(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => {
      load();
      return collapsed;
    },
    () => false,
  );
}

export function useMobileOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mobileOpen,
    () => false,
  );
}
