import { describe, expect, it } from "vitest";

import type { Deck, Participant } from "../lib/types";
import { summariseRound } from "./results";

function player(id: string, vote: string | null): Participant {
  return { id, name: id, isSpectator: false, vote };
}

function observer(id: string): Participant {
  return { id, name: id, isSpectator: true, vote: null };
}

function summarise(people: Participant[], deck: Deck = "fibonacci") {
  return summariseRound(Object.fromEntries(people.map((p) => [p.id, p])), deck);
}

const order = (results: ReturnType<typeof summarise>) => results.cards.map((c) => c.participant.id);

const outliers = (results: ReturnType<typeof summarise>) =>
  Object.fromEntries(results.cards.map((c) => [c.participant.id, c.outlier]));

describe("cards", () => {
  it("lists players low to high in deck order, with no-votes last and no observers", () => {
    const results = summarise([
      player("a", "13"),
      player("b", null),
      observer("o"),
      player("c", "?"),
      player("d", "3"),
    ]);
    expect(order(results)).toStrictEqual(["d", "a", "c", "b"]);
  });

  it("puts a card from another deck after the deck's cards and before no-votes", () => {
    expect(
      order(summarise([player("a", null), player("b", "XL"), player("c", "3")])),
    ).toStrictEqual(["c", "b", "a"]);
  });

  it("orders t-shirt sizes by the deck, not the alphabet", () => {
    expect(
      order(summarise([player("a", "XL"), player("b", "S"), player("c", "M")], "tshirt")),
    ).toStrictEqual(["b", "c", "a"]);
  });
});

describe("outliers", () => {
  it("flags a vote two or more cards above the most common one as high", () => {
    expect(
      outliers(summarise([player("a", "3"), player("b", "3"), player("c", "8")])),
    ).toStrictEqual({ a: null, b: null, c: "high" });
  });

  it("flags a vote two or more cards below the most common one as low", () => {
    expect(
      outliers(summarise([player("a", "1"), player("b", "8"), player("c", "8")])),
    ).toStrictEqual({ a: "low", b: null, c: null });
  });

  it("follows deck order for t-shirt sizes", () => {
    expect(
      outliers(summarise([player("a", "S"), player("b", "S"), player("c", "XL")], "tshirt")),
    ).toStrictEqual({ a: null, b: null, c: "high" });
  });

  it("never flags ?", () => {
    expect(
      outliers(summarise([player("a", "3"), player("b", "3"), player("c", "13"), player("d", "?")]))
        .d,
    ).toBeNull();
  });

  it.each<[string, Participant[]]>([
    ["only two voters", [player("a", "1"), player("b", "21")]],
    ["no single most common vote", [player("a", "3"), player("b", "5"), player("c", "13")]],
    ["votes one card apart", [player("a", "5"), player("b", "5"), player("c", "8")]],
    ["fewer than three real cards", [player("a", "3"), player("b", "13"), player("c", "?")]],
    ["every vote the same", [player("a", "5"), player("b", "5"), player("c", "5")]],
  ])("flags none with %s", (_label, people) => {
    expect(summarise(people).cards.every((c) => c.outlier === null)).toBe(true);
  });
});

describe("distribution and most common", () => {
  it("counts each card in deck order and names the single most common", () => {
    const results = summarise([player("a", "8"), player("b", "5"), player("c", "5")]);
    expect(results.distribution).toStrictEqual([
      { card: "5", count: 2 },
      { card: "8", count: 1 },
    ]);
    expect(results.mostCommon).toStrictEqual(["5"]);
  });

  it("lists every card that ties for most common", () => {
    expect(summarise([player("a", "8"), player("b", "5")]).mostCommon).toStrictEqual(["5", "8"]);
  });

  it("is empty when nobody voted", () => {
    const results = summarise([player("a", null)]);
    expect(results.distribution).toStrictEqual([]);
    expect(results.mostCommon).toStrictEqual([]);
  });
});

describe("range", () => {
  it("runs from the lowest to the highest card, ignoring ?", () => {
    expect(summarise([player("a", "13"), player("b", "?"), player("c", "3")]).range).toStrictEqual({
      low: "3",
      high: "13",
    });
  });

  it("follows deck order for t-shirt sizes", () => {
    expect(summarise([player("a", "XL"), player("b", "S")], "tshirt").range).toStrictEqual({
      low: "S",
      high: "XL",
    });
  });

  it("is null when only ? was played", () => {
    expect(summarise([player("a", "?")]).range).toBeNull();
  });
});

describe("turnout", () => {
  it("counts the players who voted", () => {
    expect(summarise([player("a", "3"), player("b", null), observer("o")]).voted).toBe(1);
  });
});
