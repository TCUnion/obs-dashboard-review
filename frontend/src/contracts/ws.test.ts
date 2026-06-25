import { describe, it, expect } from "vitest";
import { parseServerEvent } from "./ws";

describe("parseServerEvent", () => {
  it("accepts a valid event", () => {
    const ev = { type: "scenes.studio.changed", data: { enabled: true } };
    expect(parseServerEvent(ev)).toEqual(ev);
  });

  it("drops an unknown event type", () => {
    expect(parseServerEvent({ type: "totally.unknown", data: {} })).toBeNull();
  });

  it("drops an event missing its load-bearing field", () => {
    expect(parseServerEvent({ type: "connection.changed", data: {} })).toBeNull();
  });

  it("drops a non-array scenes list", () => {
    expect(parseServerEvent({ type: "scenes.list.changed", data: { x: 1 } })).toBeNull();
  });

  it("drops a non-object frame", () => {
    expect(parseServerEvent("nope")).toBeNull();
  });
});
