// Két của máy này (Ca → Két của máy này): which cash drawer this device works at. Each drawer has its own shift, kept
// by one cashier: cash taken on this device goes into that drawer's shift and is counted when that shift is closed.
// Kept in this browser, like the printer (paper.ts). The choices are the areas (Trong nhà, Ngoài trời…) and "Quầy 1",
// the single drawer every device used before.

import { useSyncExternalStore } from 'react'
import { DEFAULT_REGISTER } from '../floor/engine'
import type { FloorState } from '../floor/types'

const KEY = 'bmd-register'

function load(): string {
  try {
    const v = localStorage.getItem(KEY)?.trim()
    if (v) return v.slice(0, 30)
  } catch {
    // no storage: the default drawer
  }
  return DEFAULT_REGISTER
}

let current = load()
const subs = new Set<() => void>()

export const getRegister = (): string => current

export function setRegister(name: string) {
  current = name.trim().slice(0, 30) || DEFAULT_REGISTER
  try {
    localStorage.setItem(KEY, current)
  } catch {
    // private window: until reload
  }
  subs.forEach(f => f())
}

function subscribe(f: () => void) {
  subs.add(f)
  return () => subs.delete(f)
}

/** This device's drawer; re-renders when it changes. */
export const useRegister = (): string => useSyncExternalStore(subscribe, getRegister)

/** Drawers to choose from: the active areas, "Quầy 1", the one in use, and any with a shift still open. */
export function registerChoices(s: FloorState, mine: string): string[] {
  const names = [...s.areas.filter(a => a.active).map(a => a.name), DEFAULT_REGISTER, mine, ...s.shifts.filter(x => !x.closedAt).map(x => x.register)]
  return [...new Set(names.map(n => n.trim()).filter(Boolean))]
}
