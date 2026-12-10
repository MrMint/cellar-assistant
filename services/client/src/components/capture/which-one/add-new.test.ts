import { describe, expect, test } from "bun:test";
import { emptyDefaults } from "@/components/common/OnboardingWizard/adapter";
import { addNew, type ConfirmOnboarding, isSureNew } from "./add-new";

const read = (name: string) => {
  const defaults = emptyDefaults();
  defaults.values.name = name;
  defaults.brandName = "Boon";
  return defaults;
};

const sure = {
  shotHere: true,
  labelSent: true,
  confidence: 0.95,
  unknownKind: false,
  hasCatalogMatch: false,
  itemType: "BEER" as const,
  defaults: read("Geuze"),
};

describe("isSureNew (ADD-39, RA-2)", () => {
  test("a sure read the catalog does not hold is one tap", () => {
    expect(isSureNew(sure)).toBe(true);
  });

  test("anything less goes to the draft", () => {
    expect(isSureNew({ ...sure, shotHere: false })).toBe(false);
    expect(isSureNew({ ...sure, labelSent: false })).toBe(false);
    expect(isSureNew({ ...sure, confidence: 0.5 })).toBe(false);
    expect(isSureNew({ ...sure, confidence: undefined })).toBe(false);
    expect(isSureNew({ ...sure, unknownKind: true })).toBe(false);
    expect(isSureNew({ ...sure, hasCatalogMatch: true })).toBe(false);
    expect(isSureNew({ ...sure, defaults: undefined })).toBe(false);
    expect(isSureNew({ ...sure, defaults: read(" ") })).toBe(false);
  });

  test("a read missing a column the item needs is not sure", () => {
    // A wine needs a style before it can be saved.
    expect(isSureNew({ ...sure, itemType: "WINE" })).toBe(false);
  });
});

describe("addNew (ADD-39): the right session, the right cellar", () => {
  const confirmed = (cellarItemId: string | null) => {
    const sent: Parameters<ConfirmOnboarding>[0][] = [];
    const confirm: ConfirmOnboarding = async (variables) => {
      sent.push(variables);
      return {
        data: {
          confirmItemOnboarding: {
            __typename: "ConfirmedItemOnboarding",
            itemId: "item-1",
            itemType: "BEER",
            cellarItemId,
          },
        },
      };
    };
    return { sent, confirm };
  };

  test("confirms the photo's own session into the cellar it was shot for", async () => {
    const { sent, confirm } = confirmed("bottle-1");
    const added = await addNew({
      confirm,
      onboardingId: "onb-1",
      itemType: "BEER",
      defaults: read("Geuze"),
      cellarId: "cellar-mine",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.onboardingId).toBe("onb-1");
    expect(sent[0]?.input.cellarId).toBe("cellar-mine");
    expect(sent[0]?.input.name).toBe("Geuze");
    expect(sent[0]?.input.brandName).toBe("Boon");
    expect(added).toEqual({
      itemId: "item-1",
      itemType: "BEER",
      cellarItemId: "bottle-1",
    });
  });

  test("no cellar on the camera: catalogued, no bottle, never a guessed cellar", async () => {
    const { sent, confirm } = confirmed(null);
    const added = await addNew({
      confirm,
      onboardingId: "onb-1",
      itemType: "BEER",
      defaults: read("Geuze"),
      cellarId: null,
    });
    expect(sent[0]?.input.cellarId).toBeNull();
    expect(added.cellarItemId).toBeUndefined();
  });

  test("a refusal throws, so the strip never says Added", async () => {
    const confirm: ConfirmOnboarding = async () => ({
      data: {
        confirmItemOnboarding: {
          __typename: "ForbiddenError",
          message: "no",
        },
      },
    });
    await expect(
      addNew({
        confirm,
        onboardingId: "onb-1",
        itemType: "BEER",
        defaults: read("Geuze"),
        cellarId: "cellar-theirs",
      }),
    ).rejects.toThrow("That draft or cellar isn't yours.");
  });
});
