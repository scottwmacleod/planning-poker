# Glossary

The domain terms of planning-poker, as the code and UI use them. Where the two disagree, the entry says which word to prefer. Naming work still to do is at the bottom.

## Room

**Room**: a shared session where a team estimates together. It has an id, a set of participants, a deck and a phase. State lives on the room server and is gone once everyone leaves. Anyone in a room can reveal, start a new round or change the deck; there is no host role.

**Room id**: the short string in the room URL (`/room/<id>`). The home page generates one (8 characters); joining accepts any non-empty id, and a room exists as soon as someone connects to it.

**Room full**: the state of a room at its connection limit (50). New connections are refused and the client stops retrying.

## People

**Participant**: anyone in a room, whether voting or not. The room's state holds one participant per connection. _Avoid_: user, member.

**Player**: a participant who is not an observer. Only players vote, and only players count towards "x of y voted" and auto-reveal.

**Observer**: a participant who watches without voting; the adjective is _observing_, which is what the UI says. A participant can switch between player and observer at any time; becoming an observer discards their vote. _Avoid_: spectator (the old term), viewer.

**Connection**: one open WebSocket from one browser tab. A participant is identified by their connection id, so a second tab is a second participant. A dropped connection removes the participant; a reconnect of the same socket rejoins under the same id with the latest name and observer setting.

**Join and leave notices**: the short "Bob joined" and "Alice left" lines that show under the room header for about 4 seconds. The browser works them out by comparing participants between state updates, so any closed connection counts as leaving, and a dropped connection that comes back shows as left, then joined. There is no leave button: closing the tab or going back leaves the room.

## Cards and voting

**Deck**: the set of card values available in a room. There are two: _fibonacci_ (1, 2, 3, 5, 8, 13, 21, ?) and _t-shirt_ (XS, S, M, L, XL, XXL, ?). Changing the deck discards all votes and returns the room to the voting phase.

**Card**: one value in a deck. Card order within the deck defines "low" and "high". The `?` card means "can't estimate": it is a real vote, but is ignored for range and outliers.

**Vote**: the card a player has chosen. It is stored as a string even for numeric cards, and can be changed until the reveal. A player with no vote is shown as _thinking_ while voting and _no vote_ once revealed.

**Phase**: where a room is in its cycle. One of **voting** (votes are hidden and can be changed), **countdown** (everyone has voted and the reveal is about to happen) or **revealed** (votes are visible and locked).

**Reveal**: the move from voting to revealed, so everyone sees every vote. The UI button says _Flip cards_; the message is `reveal`. Anyone in the room can do it.

**Auto-reveal**: a reveal the room triggers itself when there is at least one player and every player has voted. It can also fire when a non-voting player leaves or becomes an observer. It starts a 2-second **Countdown** first.

**Countdown**: the 2-second phase between every player voting and the auto-reveal. Players can still change their vote. Taking a vote back, or a new player joining, returns the room to voting; a manual reveal ends it early.

**Unvote**: taking your vote back before the reveal, by tapping your selected card again.

**Round**: one cycle of voting, then revealing, for a single item being estimated. There is deliberately no round object or counter in the code: the phase cycle implies it, and a round is understood as defined here. A round starts when the room is created, when someone starts a **new round** (clears all votes, back to voting), or when the deck changes. Until someone votes again, anyone can **undo new round**: the cleared votes come back, revealed. The room keeps those votes as `lastRound` and forgets them at the first vote or a deck change.

**Round name**: an optional label for what the room is estimating, such as a ticket title. Anyone in the room can set, change or clear it; the room trims it and keeps the first 80 characters. It stays through reveals, new rounds and deck changes until someone changes it, so a re-vote keeps its name. The code calls it `topic`.

## Results

**Distribution**: the count of players per card value among revealed votes, shown as bars.

**Most common**: the card with the most votes. If two or more cards tie for the most, the result is a tie and every tied card is listed.

**Range**: the lowest to highest card among revealed votes, ignoring `?` and any value not in the deck.

**Outlier**: a vote two or more cards away, in deck order, from the single most common card, flagged _high_ or _low_. It works for both decks. When two or more cards tie for most common there are no outliers, and `?` is never one and doesn't count towards the most common card.

## Naming work still to do

- **Spectator to observer** is done except in the room server, which still accepts and sends the old word for tabs opened before the switch (#64). Removing `room-server/observerWords.ts` finishes it.
- **PartyKit names**: the `party/` folder is now `room-server/`, `dev:party` is `dev:room-server`, and `NEXT_PUBLIC_PARTYKIT_HOST` is `NEXT_PUBLIC_ROOM_SERVER_HOST` (#65). The old variable is still read as a fallback until it is removed from Vercel and the fallback is dropped. The `/parties/main/` URL path is set by the `partyserver` library and stays.
