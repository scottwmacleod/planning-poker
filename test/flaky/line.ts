export const OPEN = 1;
export const CLOSED = 3;
export const CLOSING = 2;

interface FarEnd {
  receive: (raw: string) => void;
  ended: (code: number) => void;
}

export interface Line {
  id: string;
  readyState: number;
  state: unknown;
  setState: (state: unknown) => void;
  send: (raw: string) => void;
  close: (code: number) => void;
}

export function newLine(id: string, browser?: FarEnd): Line {
  const line: Line = {
    id,
    readyState: OPEN,
    state: null,
    setState(state) {
      line.state = state;
    },
    send(raw) {
      browser?.receive(raw);
    },
    close(code) {
      line.readyState = CLOSING;
      browser?.ended(code);
    },
  };
  return line;
}
