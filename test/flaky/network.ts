import type { RoomState } from "../../lib/types";
import type { BrowserSocket } from "./browserSocket";
import { CLOSED, OPEN } from "./line";
import type { Line } from "./line";

const LOST = 1006;

export interface RoomServer {
  state: RoomState;
  getConnections: () => Line[];
  onStart: () => void;
  onConnect: (line: Line) => void;
  onMessage: (line: Line, raw: string) => void;
  onClose: (line: Line) => void;
}

export class FlakyNetwork {
  public room: RoomServer;
  public delay = 25;
  public lifespan = Infinity;
  public isRefusing = false;
  public pageCreatedRoom = false;
  public readonly sockets: BrowserSocket[] = [];
  public readonly strayVotes: string[] = [];
  private round = 0;
  private roundOnScreen: number | null = null;
  private numberOnScreen = 0;
  private earlyVote: string | null = null;
  private lines: Line[] = [];
  private frames: { round: number }[] = [];
  private readonly votesTapped = new Set<string>();
  private readonly startRoom: () => RoomServer;

  public constructor(startRoom: () => RoomServer) {
    this.startRoom = startRoom;
    this.room = this.wakeRoom();
  }

  public wakeRoom(): RoomServer {
    const room = this.startRoom();
    this.room = room;
    room.getConnections = () =>
      this.room === room ? this.lines.filter((line) => line.readyState === OPEN) : [];
    room.onStart();
    return room;
  }

  public restartRoom(): void {
    this.lines = [];
    this.round += 1;
    this.wakeRoom();
    this.dropAll();
  }

  public dropAll(): void {
    for (const socket of this.sockets) socket.ended(LOST);
  }

  public connect(line: Line): void {
    this.lines.push(line);
    this.room.onConnect(line);
  }

  public disconnect(line: Line): void {
    if (!this.lines.includes(line)) return;
    this.lines = this.lines.filter((other) => other !== line);
    line.readyState = CLOSED;
    this.room.onClose(line);
  }

  public tapped(value: string | null, shownNumber = this.numberOnScreen): void {
    if (this.roundOnScreen === null) this.earlyVote = value;
    else if (value !== null) {
      const roundsAhead = shownNumber - this.numberOnScreen;
      this.votesTapped.add(`${this.roundOnScreen + roundsAhead} ${value}`);
    }
  }

  public shown(round: number, raw: string, page: string): void {
    const people = [...raw.matchAll(/"id":"(?<id>[^"]+)"/gu)].map(([, id]) => id ?? "");
    if (this.pageCreatedRoom && this.roundOnScreen === null && !people.includes(page)) return;
    this.roundOnScreen = round;
    this.numberOnScreen = Number(/"round":(?<number>\d+)/u.exec(raw)?.groups?.number);
    if (this.earlyVote !== null && people.length === 1) this.tapped(this.earlyVote);
    this.earlyVote = null;
  }

  public newFrame(): { round: number } {
    const frame = { round: this.round };
    this.frames.push(frame);
    return frame;
  }

  public teammateSays(line: Line, message: object): void {
    this.hear(line, JSON.stringify(message));
  }

  public hearPage(line: Line, raw: string): void {
    if (!this.hear(line, raw)) return;
    const value = /^\{"type":"vote","value":"(?<value>[^"]+)"/u.exec(raw)?.groups?.value;
    if (value === undefined || this.votesTapped.has(`${this.round} ${value}`)) return;
    this.strayVotes.push(`${value} landed in a round it wasn't cast in`);
  }

  private hear(line: Line, raw: string): boolean {
    if (!this.lines.includes(line)) return false;
    const { state } = this.room;
    this.frames = [];
    this.room.onMessage(line, raw);
    if (this.room.state === state) return false;
    if (/^\{"type":"(?:newRound|changeDeck)"/u.test(raw)) this.round += 1;
    for (const frame of this.frames) frame.round = this.round;
    return true;
  }
}
