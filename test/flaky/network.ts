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
  public roundOnScreen = 0;
  public readonly sockets: BrowserSocket[] = [];
  public readonly strayVotes: string[] = [];
  private round = 0;
  private lines: Line[] = [];
  private frames: { round: number }[] = [];
  private readonly votesTapped = new Set<string>();
  private readonly startRoom: () => RoomServer;

  public constructor(startRoom: () => RoomServer) {
    this.startRoom = startRoom;
    this.room = this.wakeRoom();
  }

  public wakeRoom(): RoomServer {
    this.room = this.startRoom();
    this.room.getConnections = () => this.lines.filter((line) => line.readyState === OPEN);
    this.room.onStart();
    return this.room;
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

  public tapped(value: string): void {
    this.votesTapped.add(`${this.roundOnScreen} ${value}`);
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
