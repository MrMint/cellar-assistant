/**
 * `CapturePhotoActor(viewerId)`: the photo router (decisions build, part D.3).
 *
 * Any photo from the capture button is sorted into a label, a menu, a recipe
 * or something else, and a label's kind of drink is read, in one
 * `photo_decision` call with two questions. The wording is what
 * `src/eval/models/p7b-routing.ts` measured: at the 0.9 floor 97.4% are right,
 * every LABEL above it was a label (36/36), and every wrong answer above it was
 * OTHER, which the client meets with the same ask as a below-floor answer
 * (L46, L47). Item type on labels: 95.3%.
 *
 * A request actor keyed by the viewer (L44), like `TasteActor`: it writes
 * nothing, holds nothing between turns, and refuses any caller but that viewer
 * on every turn. The file is checked with `FileActor.verify` **before** its
 * bytes are read, because the image loader presigns through the internal
 * surface, which does not check ownership: a foreign or unverified file is
 * refused before anything is downloaded or classified.
 *
 * No decider (`GOOGLE_AI_API_KEY` unset) throws `AI_UNCONFIGURED`, and a
 * failed decider call throws as it is (L5); the client shows the ask (L46).
 */
import type {
  ActorCategory,
  CapturePhotoActorInterface,
  CapturePhotoClassificationDto,
  CapturePhotoKind,
  ClassifyCapturePhotoInput,
  Ctx,
  ItemType,
} from "@cellar-assistant/contracts";
import {
  CAPTURE_PHOTO_KINDS,
  CapturePhotoActorDescriptor,
  ForbiddenError,
  ITEM_TYPES,
  ValidationError,
} from "@cellar-assistant/contracts";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { ActorBase } from "../lib/actor-base.ts";
import type {
  DecisionAnswer,
  DecisionQuestion,
  MeteredDecider,
} from "../lib/ai/decider-types.ts";
import { GEMINI_IMAGE_MIMES, requireImageMime } from "../lib/ai/image-mime.ts";
import { daprImageLoader, type ImageLoader } from "../lib/ai/images.ts";
import { actorDb, type DbOrTx } from "../lib/db.ts";
import { getPhotoDecider } from "../lib/decisions.ts";
import {
  daprVerifyFile,
  requireVerifiedFile,
  type VerifyFile,
} from "../lib/file-verification.ts";
import { requireSignedIn } from "../lib/guards.ts";

/** Below this, the kind or the item type is `null` and the client asks. */
export const ROUTER_FLOOR = 0.9;

const NONE = "NONE";

/** The questions `p7b-routing.ts` measured, keys and wording unchanged. */
export const ROUTER_QUESTIONS: Readonly<Record<string, DecisionQuestion>> = {
  kind: {
    type: "choice",
    instructions:
      "Someone pressed the capture button in a drinks app and took this " +
      "photo. What is it a photo of?",
    options: {
      LABEL:
        "A bottle, can, bag, box or tin of one drink product (wine, beer, " +
        "spirit, coffee, sake or tea), or its label.",
      MENU:
        "A menu, drinks list, wine list or menu board from a restaurant, bar " +
        "or café: several dishes or drinks with prices or descriptions.",
      RECIPE:
        "A written recipe: a card, a cookbook or notebook page, a screenshot " +
        "or a handwritten note with ingredients or steps.",
      OTHER:
        "Anything else: a scene, a glass or cup with no label, food, a place, " +
        "a person, an object, a document that is not a recipe or menu.",
    },
  },
  item_type: {
    type: "choice",
    instructions:
      "If the photo shows a drink product's bottle, can, bag, box or label, " +
      "what kind of drink is it? NONE if it does not.",
    options: {
      ...Object.fromEntries(ITEM_TYPES.map((t) => [t, t.toLowerCase()])),
      [NONE]: "No single drink product is shown.",
    },
  },
};

const pOf = (answer: DecisionAnswer | undefined): number =>
  answer?.type === "choice" ? (answer.probabilities[answer.value] ?? 0) : 0;

const valueAtFloor = <T extends string>(
  answer: DecisionAnswer | undefined,
  allowed: readonly T[],
): T | null =>
  answer?.type === "choice" &&
  (allowed as readonly string[]).includes(answer.value) &&
  pOf(answer) >= ROUTER_FLOOR
    ? (answer.value as T)
    : null;

export class CapturePhotoActor
  extends ActorBase
  implements CapturePhotoActorInterface
{
  static readonly category: ActorCategory =
    CapturePhotoActorDescriptor.category;

  readonly #verify: VerifyFile;
  readonly #decider: MeteredDecider;
  readonly #loadImages: ImageLoader;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    verify: VerifyFile = daprVerifyFile,
    decider: MeteredDecider = getPhotoDecider(),
    loadImages: ImageLoader = daprImageLoader,
  ) {
    super(daprClient, id, db);
    this.#verify = verify;
    this.#decider = decider;
    this.#loadImages = loadImages;
  }

  /** Keyed by the viewer is not authorised as the viewer (C2): every turn. */
  #requireKey(ctx: Ctx): void {
    requireSignedIn(ctx, "sort a photo");
    if (ctx.viewerId !== null && ctx.viewerId === this.key) return;
    throw new ForbiddenError(
      `CapturePhotoActor(${this.key}) may only be called by that viewer`,
    );
  }

  async classify(
    ctx: Ctx,
    input: ClassifyCapturePhotoInput,
  ): Promise<CapturePhotoClassificationDto> {
    this.#requireKey(ctx);
    const fileId: unknown = input?.fileId;
    if (typeof fileId !== "string" || fileId.trim() === "") {
      throw new ValidationError("sorting a photo needs its file id");
    }
    // Before any byte is read: `FileActor.verify` refuses a file that is not
    // the caller's, and this refuses one whose upload never completed.
    await requireVerifiedFile(this.#verify, ctx, fileId, "sorting a photo");
    const [bytes] = await this.#loadImages(ctx, [fileId]);
    if (bytes === undefined) {
      throw new Error(`CapturePhotoActor: no image loaded for file ${fileId}`);
    }
    const response = await this.#decider(ctx).decide({
      input: [
        {
          kind: "image",
          bytes,
          mimeType: requireImageMime(bytes, GEMINI_IMAGE_MIMES, "photo router"),
          resolution: "low",
        },
      ],
      questions: ROUTER_QUESTIONS,
    });
    const kind = response.answers.kind;
    const itemType = response.answers.item_type;
    return {
      kind: valueAtFloor<CapturePhotoKind>(kind, CAPTURE_PHOTO_KINDS),
      itemType: valueAtFloor<ItemType>(itemType, ITEM_TYPES),
      kindConfidence: pOf(kind),
      itemTypeConfidence: pOf(itemType),
    };
  }
}
