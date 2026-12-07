// Typing helpers for text fields in the Quick Access Menu (issue #1: letters
// typed with Steam's on-screen keyboard went missing).
//
// On every key press, Steam's on-screen keyboard briefly gives keyboard focus
// to the main Steam window (behind the Quick Access Menu), then hands it back
// to the menu and sends the key. When the key is sent in that instant, part or
// all of it lands in the main window instead of the search box:
//   - key-down in the main window, key-up in the menu: the letter is lost
//     (a key-up with no key-down reaches the box);
//   - both in the main window: the menu never sees the key at all, and a space
//     scrolls the page behind the menu.
// Measured on a Legion Go S: roughly 1 press in 10. Physical keyboards are fine.
//
// So while the search box is the active text box and the menu is open, keys
// that land in the main window are stopped there and typed into the box, and a
// key-up with no key-down right after focus came back is typed too. Each key is
// remembered, so it's never typed twice.

import { findSP } from "@decky/ui";
import { KeyboardEvent as ReactKeyboardEvent, useEffect, useRef } from "react";

const RECOVER_WITHIN_MS = 500;   // after the menu (or the search box) got focus back

const typeable = (key: string) => key.length === 1 || key === "Backspace";

// Types `key` (a character, or Backspace) into `input` at its cursor.
function applyKey(input: HTMLInputElement, key: string, setValue: (value: string) => void) {
  const value = input.value;
  const start = input.selectionStart ?? value.length;
  const end = input.selectionEnd ?? value.length;
  let next: string, caret: number;
  if (key === "Backspace") {
    if (start === end && start === 0) return;
    const from = start === end ? start - 1 : start;
    next = value.slice(0, from) + value.slice(end);
    caret = from;
  } else {
    next = value.slice(0, start) + key + value.slice(end);
    caret = start + 1;
  }
  setValue(next);
  // Put the cursor back after the letter once React has re-rendered.
  input.ownerDocument.defaultView?.requestAnimationFrame(() => input.setSelectionRange(caret, caret));
}

// For a controlled text field (value + onChange): spread the handlers onto it.
// `active`: the Quick Access Menu is open (catching keys in the main window is
// only for then).
export function useLostKeyRecovery(setValue: (value: string) => void, active: boolean) {
  // Kept across renders: typing a letter re-renders between its key-down and key-up.
  const pressed = useRef(new Set<string>()).current;
  const input = useRef<HTMLInputElement | null>(null);
  const regainedAt = useRef(-Infinity);
  const setter = useRef(setValue);
  setter.current = setValue;

  // Typing in this box right now? (It stays the active element while focus
  // is away in another window for a moment.)
  const typingHere = () => {
    const box = input.current;
    return !!box && box.isConnected && box.ownerDocument.activeElement === box;
  };

  // Keys that land in the main Steam window while typing here: stop them (no
  // scrolling the page behind) and type them into the box.
  useEffect(() => {
    if (!active) return;
    let main: Window | null = null;
    try { main = findSP(); } catch { main = null; }
    if (!main) return;
    const onDown = (event: KeyboardEvent) => {
      if (!typingHere() || !typeable(event.key) || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pressed.add(event.key);              // its key-up may still reach the box: don't type it twice
      applyKey(input.current!, event.key, setter.current);
    };
    const onUp = (event: KeyboardEvent) => {
      if (!typingHere() || !typeable(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pressed.delete(event.key);           // this key is finished
    };
    main.addEventListener("keydown", onDown, true);
    main.addEventListener("keyup", onUp, true);
    return () => {
      main!.removeEventListener("keydown", onDown, true);
      main!.removeEventListener("keyup", onUp, true);
    };
  }, [active]);

  // Every time focus comes back to the menu (each on-screen key press), the
  // search box gets a focus event too: that's "focus came back".
  const onFocus = (event: { currentTarget: HTMLElement }) => {
    input.current = event.currentTarget as HTMLInputElement;
    regainedAt.current = performance.now();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    input.current = event.currentTarget;
    pressed.add(event.key);
  };

  const onKeyUp = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (pressed.delete(key)) return;               // its key-down arrived (here, or caught in the main window)
    const box = event.currentTarget;
    input.current = box;
    if (performance.now() - regainedAt.current > RECOVER_WITHIN_MS) return;
    if (box.ownerDocument.activeElement !== box || !typeable(key)) return;
    applyKey(box, key, setValue);
  };

  return { onFocus, onKeyDown, onKeyUp };
}

// True while the user is typing in a text field: shortcuts (Y for voice
// search, L1 / R1 for tabs) must leave the controller to the keyboard then.
export function isTyping(event: { target: EventTarget | null }): boolean {
  const node = event.target as Node | null;
  const doc = node && (node as Node).ownerDocument;
  const active = doc?.activeElement as HTMLElement | null;
  return !!active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable);
}
