import { describe, it, expect } from "vitest";
import { isSamePerson } from "../cross-property-service.js";

const person = (nationalId: string | null, fullName: string) => ({
  nationalId,
  fullName,
});

describe("isSamePerson", () => {
  it("keeps two people apart when only the staff code matches", () => {
    expect(
      isSamePerson(person("29001", "Ahmed Ali"), person("29002", "Omar Said")),
    ).toBe(false);
    expect(
      isSamePerson(person("29001", "Ahmed Ali"), person("29002", "Ahmed Ali")),
    ).toBe(false);
  });

  it("knows one person by the national ID, however the name is written", () => {
    expect(
      isSamePerson(person(" 29001 ", "Ahmed Ali"), person("29001", "أحمد علي")),
    ).toBe(true);
  });

  it("goes by the full name when a national ID is missing", () => {
    expect(
      isSamePerson(person("", "Ahmed  Ali"), person("29001", "ahmed ali")),
    ).toBe(true);
    expect(isSamePerson(person("", "Ahmed Ali"), person("", "Omar Said"))).toBe(
      false,
    );
    expect(isSamePerson(person("", ""), person("", ""))).toBe(false);
  });
});
