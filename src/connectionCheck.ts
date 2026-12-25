import { PONG } from "../lib/types";

const PING_EVERY_MS = 5000;
const ANSWER_WITHIN_MS = 2500;

interface CheckEvents {
  ping: () => void;
  onAnswer: () => void;
  onSilent: () => void;
  onShown: () => void;
}

export interface ConnectionCheck {
  opened: () => void;
  heard: (data: string) => void;
  closed: () => void;
  checkNow: () => boolean;
  stop: () => void;
}

function shouldCheck(): boolean {
  return document.visibilityState === "visible" && navigator.onLine;
}

export function startConnectionCheck({
  ping,
  onAnswer,
  onSilent,
  onShown,
}: CheckEvents): ConnectionCheck {
  let serverAnswers: boolean | undefined = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function stopWaiting() {
    clearTimeout(deadline);
    deadline = undefined;
  }

  function startWaiting() {
    deadline ??= setTimeout(() => {
      deadline = undefined;
      onSilent();
    }, ANSWER_WITHIN_MS);
  }

  function checkNow() {
    if (serverAnswers === false || !shouldCheck()) return false;
    ping();
    startWaiting();
    return true;
  }

  function opened() {
    serverAnswers = undefined;
    if (!checkNow()) ping();
  }

  function heard(data: string) {
    stopWaiting();
    const isGreeting = serverAnswers === undefined;
    serverAnswers = data === PONG || serverAnswers === true;
    if (data === PONG && !isGreeting && shouldCheck()) onAnswer();
  }

  function visibilityChanged() {
    if (shouldCheck()) onShown();
    if (!checkNow()) stopWaiting();
  }

  document.addEventListener("visibilitychange", visibilityChanged);
  globalThis.addEventListener("offline", stopWaiting);
  const beat = setInterval(() => {
    checkNow();
  }, PING_EVERY_MS);

  return {
    opened,
    heard,
    closed: () => {
      stopWaiting();
      serverAnswers = false;
    },
    checkNow,
    stop: () => {
      clearInterval(beat);
      stopWaiting();
      document.removeEventListener("visibilitychange", visibilityChanged);
      globalThis.removeEventListener("offline", stopWaiting);
    },
  };
}
