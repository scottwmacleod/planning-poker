# Review instructions

Failure here means a room breaks mid-round: votes reveal early, someone sees or changes another room's votes, a player drops out of the room, or the room server deploy fails. That's always Important.

- Important: anything that fails as above, a bug a player would hit, or a clear break of a rule in `CLAUDE.md` or `docs/agents/sm-conventions.md`. Quote the rule.
- A claim about behaviour needs a file and a line as evidence.
- If a bug is part of a pattern, say so, so every case gets fixed.
- When `lib/types.ts` or `lib/room.ts` changes, check that the room server and the browser still agree on every message.
- When `room-server/server.ts` changes, check that it still exports only the fetch handler and Durable Object classes.
- Skip `bun.lock`, generated files and anything CI already checks.
- Style, naming and wording are a Nit. Report five of those at most.
