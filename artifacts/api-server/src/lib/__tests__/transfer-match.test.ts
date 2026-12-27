import { describe, it, expect } from "vitest";
import {
  matchInTarget,
  StaffCodeTakenError,
} from "../cross-property-service.js";

const person = (
  id: number,
  profileId: string,
  nationalId: string,
  firstName: string,
) => ({ id, profileId, nationalId, firstName, lastName: "Ali" });

describe("matchInTarget", () => {
  const ahmed = person(1, "EMP-001", "29001", "Ahmed");

  it("never takes somebody else for the moved person because of the code", () => {
    const omar = person(7, "EMP-001", "28002", "Omar");
    expect(matchInTarget(ahmed, [omar])).toEqual({
      existing: null,
      codeHolder: omar,
    });
  });

  it("prefers the national ID over a record that only shares the code", () => {
    const omar = person(7, "EMP-001", "28002", "Omar");
    const own = person(9, "H2-55", "29001", "Ahmed");
    expect(matchInTarget(ahmed, [omar, own])).toEqual({
      existing: own,
      codeHolder: null,
    });
  });

  it("prefers the record with the national ID to a namesake without one", () => {
    const namesake = person(7, "EMP-001", "", "Ahmed");
    const own = person(9, "H2-55", "29001", "Ahmed");
    expect(matchInTarget(ahmed, [namesake, own]).existing).toBe(own);
  });

  it("knows a returning person by code and name when an ID is missing", () => {
    const own = person(3, "EMP-001", "", "Ahmed");
    expect(matchInTarget(ahmed, [own]).existing).toBe(own);
  });

  it("lets a person who is new to the hotel in", () => {
    expect(matchInTarget(ahmed, [])).toEqual({
      existing: null,
      codeHolder: null,
    });
  });
});

describe("StaffCodeTakenError", () => {
  it("names the code, the person and the hotel in both languages", () => {
    const err = new StaffCodeTakenError("EMP-001", "Omar Ali", "El Waha");
    expect(err.status).toBe(409);
    expect(err.body.code).toBe("STAFF_CODE_TAKEN");
    for (const text of [err.body.error, err.body.errorEn])
      for (const part of ["EMP-001", "Omar Ali", "El Waha"])
        expect(text).toContain(part);
  });
});
