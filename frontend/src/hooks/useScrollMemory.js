import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const RESTORE_MS = 15000; // reports can take a few seconds to load; stop trying after this
const read = (id) => {
  try {
    return Number(sessionStorage.getItem(id)) || 0;
  } catch {
    return 0;
  }
};
const write = (id, y) => {
  try {
    sessionStorage.setItem(id, String(Math.round(y)));
  } catch {
    /* storage blocked: back simply opens at the top */
  }
};

/**
 * Going back returns to the same place on the page; opening a page starts at its top.
 * Pages load their data after they appear, so the browser's own restore runs while the page is still short. This one
 * re-applies the saved position as the page grows, until the user scrolls, taps or types.
 */
export function useScrollMemory() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const lastPath = useRef(null);

  useEffect(() => {
    const before = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = before;
    };
  }, []);

  useLayoutEffect(() => {
    const id = `scroll:${pathname}:${key}`;
    const goTo = (y) => window.scrollTo({ top: y, left: 0, behavior: "instant" });
    const newPage = lastPath.current !== pathname;
    lastPath.current = pathname;

    let position = window.scrollY; // same page, only its filters changed: stay where we are
    let restoring = false;
    if (type === "POP") {
      position = read(id);
      restoring = position > 0;
      goTo(position);
    } else if (newPage) {
      position = 0;
      goTo(0);
    }

    const onScroll = () => {
      if (!restoring) position = window.scrollY;
    };
    const save = () => write(id, position);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);

    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
    let observer;
    let timer;
    const stop = () => {
      if (restoring) position = window.scrollY;
      restoring = false;
      observer?.disconnect();
      clearTimeout(timer);
      inputs.forEach((name) => window.removeEventListener(name, stop));
    };
    if (restoring) {
      observer = new ResizeObserver(() => goTo(position));
      observer.observe(document.body);
      timer = setTimeout(stop, RESTORE_MS);
      inputs.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    }

    return () => {
      // Before stop(): leaving mid-restore keeps the position we were heading for
      save();
      stop();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
    };
  }, [key, pathname, type]);
}
