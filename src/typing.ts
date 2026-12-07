// Typing helpers for text fields in the Quick Access Menu.
//
// Steam's on-screen keyboard takes keyboard focus for a moment on every key
// press, then hands it back to the panel and sends the key. Sometimes it sends
// the key-down before focus is back: the key-down goes to the keyboard's own
// window and the letter is lost, while the key-up still reaches the panel
// (issue #1: "some letters need pressing more than once"). A real keyboard
// always sends both, so a key-up with no key-down, right after focus came back,
// is a key the on-screen keyboard dropped. We type it ourselves.

import { KeyboardEvent as ReactKeyboardEvent, useRef } from "react";

const RECOVER_WITHIN_MS = 500;   // after the panel window got focus back
const regainedAt = new WeakMap<Window, number>();

function watchFocus(view: Window | null) {
  if (!view || regainedAt.has(view)) return;
  regainedAt.set(view, 0);
  view.addEventListener("focus", () => regainedAt.set(view, performance.now()));
}

// For a text field (controlled: value + onChange): spread the result onto it.
export function useLostKeyRecovery(setValue: (value: string) => void) {
  // Kept across renders: typing a letter re-renders between its key-down and key-up.
  const pressed = useRef(new Set<string>()).current;

  const onFocus = (event: { currentTarget: HTMLElement }) => watchFocus(event.currentTarget.ownerDocument.defaultView);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    pressed.add(event.key);
  };

  const onKeyUp = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (pressed.delete(key)) return;               // normal: its key-down arrived
    const input = event.currentTarget;
    const view = input.ownerDocument.defaultView;
    const since = view ? performance.now() - (regainedAt.get(view) ?? -Infinity) : Infinity;
    if (since > RECOVER_WITHIN_MS || input.ownerDocument.activeElement !== input) return;
    if (key.length !== 1 && key !== "Backspace") return;   // letters, numbers, symbols, space, Backspace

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
    // Put the cursor back after the recovered letter once React has re-rendered.
    view?.requestAnimationFrame(() => input.setSelectionRange(caret, caret));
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
