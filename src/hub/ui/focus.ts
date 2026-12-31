import { useLayoutEffect, type RefObject } from "react";

// To the open view's title: where a new view starts, and what is left when the focused element goes away.
export function focusTitle() {
  const title = document.querySelector<HTMLElement>("main h1");
  if (!title) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

// For an element that can go away by itself while it has the focus.
export function useTitleAfter(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.contains(document.activeElement)) queueMicrotask(() => document.activeElement === document.body && focusTitle());
    };
  }, [ref]);
}
