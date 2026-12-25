import type { AiCapabilities } from "@contracts/generated/AiCapabilities";
import type { Recipient } from "@contracts/generated/Recipient";
// Zod schemas for the API contracts. The Rust structs in `packages/contracts/src/` are the source
// of truth: `make contracts` regenerates the types in `ts/generated/`, and each schema below must
// satisfy its generated type, so drift fails `pnpm type-check`.

import type { ErrorResponse } from "@contracts/generated/ErrorResponse";
import type { HealthResponse } from "@contracts/generated/HealthResponse";
import type { ReadyResponse } from "@contracts/generated/ReadyResponse";
import type { RootResponse } from "@contracts/generated/RootResponse";
import { z } from "zod";

export type { DetailsResponse } from "@contracts/generated/DetailsResponse";
export type { ErrorResponse } from "@contracts/generated/ErrorResponse";
export type { HealthResponse } from "@contracts/generated/HealthResponse";
export type { ListResponse } from "@contracts/generated/ListResponse";
export type { ReadyResponse } from "@contracts/generated/ReadyResponse";
export type { RootResponse } from "@contracts/generated/RootResponse";

export const REQUEST_ID_HEADER = "X-Request-Id";

export const rootResponseSchema = z.object({
  status: z.string(),
}) satisfies z.ZodType<RootResponse>;

export const healthResponseSchema = z.object({
  status: z.string(),
}) satisfies z.ZodType<HealthResponse>;

export const readyResponseSchema = z.object({
  status: z.string(),
  database: z.string(),
}) satisfies z.ZodType<ReadyResponse>;

export const errorResponseSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  field: z.string().optional(),
  details: z.record(z.string(), z.json()).optional(),
  requestId: z.string().optional(),
}) satisfies z.ZodType<ErrorResponse>;

/** `{ items, total }` list envelope around `item`. */
export function listResponseSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
  });
}

/** `{ data }` details envelope around `data`. Pass `schema.nullable()` when absence is valid. */
export function detailsResponseSchema<T extends z.ZodType>(data: T) {
  return z.object({ data });
}

export type { AiCapabilities, Recipient };

const recipientSchema = z.object({
  provider: z.string(),
  model: z.string(),
}) satisfies z.ZodType<Recipient>;

export const aiCapabilitiesSchema = detailsResponseSchema(
  z.object({
    chat: recipientSchema.nullable(),
    vision: recipientSchema.nullable(),
    image: recipientSchema.nullable(),
  }) satisfies z.ZodType<AiCapabilities>
);

import type { ProjectCreate } from "@contracts/generated/ProjectCreate";
import type { ProjectInput } from "@contracts/generated/ProjectInput";
import type { ProjectResponse } from "@contracts/generated/ProjectResponse";

import type { ProjectUpdate } from "@contracts/generated/ProjectUpdate";

export type { ProjectCreate, ProjectInput, ProjectResponse, ProjectUpdate };
export const projectInputSchema = z.strictObject({
  name: z.string(),
  context: z.string(),
}) satisfies z.ZodType<ProjectInput>;
export const projectSchema = projectInputSchema.extend({
  archived: z.boolean().default(false),
  id: z.uuid(),
}) satisfies z.ZodType<ProjectResponse>;

import type { PhotoResponse } from "@contracts/generated/PhotoResponse";

export type { PhotoResponse };
export const photoSchema = z.object({
  id: z.uuid(),
  purpose: z.enum(["plan", "reference"]),
}) satisfies z.ZodType<PhotoResponse>;

import type { CameraDto } from "@contracts/generated/CameraDto";
import type { LayoutDto } from "@contracts/generated/LayoutDto";
import type { MarkResponse } from "@contracts/generated/MarkResponse";
import type { OpeningDto } from "@contracts/generated/OpeningDto";
import type { OptionResponse } from "@contracts/generated/OptionResponse";
import type { RoomDto } from "@contracts/generated/RoomDto";

export type { CameraDto, LayoutDto, MarkResponse, OpeningDto, OptionResponse, RoomDto };
export const openingSchema = z.strictObject({
  side: z.enum(["north", "east", "south", "west"]),
  kind: z.enum(["window", "door", "passage"]),
  offset: z.int(),
  width: z.int(),
}) satisfies z.ZodType<OpeningDto>;
export const roomSchema = z.strictObject({
  name: z.string(),
  x: z.int(),
  y: z.int(),
  width: z.int(),
  depth: z.int(),
  confidence: z.int(),
  openings: z.array(openingSchema),
}) satisfies z.ZodType<RoomDto>;
export const layoutSchema = z.strictObject({
  rooms: z.array(roomSchema),
  estimated: z.boolean(),
  questions: z.array(z.string()),
}) satisfies z.ZodType<LayoutDto>;

import type { ChangeDto } from "@contracts/generated/ChangeDto";
import type { EditRequest } from "@contracts/generated/EditRequest";

export type { ChangeDto, EditRequest };
export const editRequestSchema = z.strictObject({
  room: z.int(),
  instruction: z.string(),
  reference: z.uuid().nullable(),
}) satisfies z.ZodType<EditRequest>;
export const changeSchema = z.object({
  pattern: z.enum(["stripes", "tile", "checker", "trellis"]).optional(),
  accent: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  room: z.int(),
  kind: z.string(),
  side: z.string(),
  color: z.string(),
  width: z.int(),
  depth: z.int(),
  height: z.int(),
  offset: z.int(),
  reference: z.uuid().nullable(),
  crop: z.tuple([z.int(), z.int(), z.int(), z.int()]).nullable(),
}) satisfies z.ZodType<ChangeDto>;

import type { PlanCorrection } from "@contracts/generated/PlanCorrection";
import type { PlanDecision } from "@contracts/generated/PlanDecision";
import type { PlanReviewDto } from "@contracts/generated/PlanReviewDto";

export type { PlanCorrection, PlanDecision, PlanReviewDto };

const answersSchema = z.array(z.string());
export const planReviewSchema = z.strictObject({
  photo: z.uuid().nullable(),
  original: z.uuid().nullable(),
  answers: answersSchema,
}) satisfies z.ZodType<PlanReviewDto>;
export const planCorrectionSchema = z.strictObject({
  role: z.enum(["chat", "vision"]),
  answers: answersSchema,
}) satisfies z.ZodType<PlanCorrection>;
export const planDecisionSchema = z.strictObject({
  layout: layoutSchema.nullable(),
  answers: answersSchema,
}) satisfies z.ZodType<PlanDecision>;

export const sideSchema = z.enum(["north", "east", "south", "west"]);
export type Side = z.infer<typeof sideSchema>;
export const cameraSchema = z.object({
  room: z.number().int().nonnegative(),
  side: sideSchema,
}) satisfies z.ZodType<CameraDto>;
export type Camera = z.infer<typeof cameraSchema>;

export const optionSchema = z.object({
  review: planReviewSchema.optional(),
  changes: z.array(changeSchema),
  id: z.uuid(),
  parent: z.uuid().nullable(),
  source: z.string(),
  summary: z.string(),
  layout: layoutSchema,
  author: z.enum(["plan", "conversation", "assistant", "sample"]),
  request: z.string().nullable(),
  created: z.string(),
  kept: z.boolean(),
  views: z.array(cameraSchema),
}) satisfies z.ZodType<OptionResponse>;
export type HomeOption = z.infer<typeof optionSchema>;

const pointSchema = z.tuple([z.number(), z.number()]);
export const markSchema = z.object({
  change: z.number().int().nonnegative(),
  pin: pointSchema,
  outline: z.array(pointSchema),
}) satisfies z.ZodType<MarkResponse>;

import type { ProjectCoverResponse } from "@contracts/generated/ProjectCoverResponse";

export type { ProjectCoverResponse };
export const projectCoverSchema = z.object({
  id: z.uuid(),
  coverPhoto: z.uuid().nullable(),
  savedView: z
    .object({
      option: z.uuid(),
      room: z.number().int().nonnegative(),
      side: sideSchema,
    })
    .nullable()
    .default(null),
  roomCount: z.number().int().nonnegative(),
  optionCount: z.number().int().nonnegative(),
  hasPlan: z.boolean(),
  openNotes: z.number().int().nonnegative(),
  updatedAt: z.string(),
  rooms: z.array(z.object({ x: z.number(), y: z.number(), width: z.number(), depth: z.number() })),
}) satisfies z.ZodType<ProjectCoverResponse>;

// Encrypted accounts.
import type { ClearInput } from "@contracts/generated/ClearInput";
import type { CopyDto } from "@contracts/generated/CopyDto";
import type { CopyEntry } from "@contracts/generated/CopyEntry";
import type { CopyInput } from "@contracts/generated/CopyInput";
import type { CorrectPlanInput } from "@contracts/generated/CorrectPlanInput";
import type { DesignDto } from "@contracts/generated/DesignDto";
import type { EditInput } from "@contracts/generated/EditInput";
import type { EditResponse } from "@contracts/generated/EditResponse";
import type { EncryptedResponse } from "@contracts/generated/EncryptedResponse";
import type { EndingInput } from "@contracts/generated/EndingInput";
import type { EnvelopeDto } from "@contracts/generated/EnvelopeDto";
import type { HomeCopy } from "@contracts/generated/HomeCopy";
import type { OptionCopy } from "@contracts/generated/OptionCopy";
import type { PhotoCopy } from "@contracts/generated/PhotoCopy";
import type { PhotographInput } from "@contracts/generated/PhotographInput";
import type { PreviousView } from "@contracts/generated/PreviousView";
import type { ReadPlanInput } from "@contracts/generated/ReadPlanInput";
import type { RecordEntry } from "@contracts/generated/RecordEntry";
import type { RecordInput } from "@contracts/generated/RecordInput";
import type { RecordResponse } from "@contracts/generated/RecordResponse";
import type { RecordsRequest } from "@contracts/generated/RecordsRequest";
import type { ReferenceInput } from "@contracts/generated/ReferenceInput";
import type { SampleOptionResponse } from "@contracts/generated/SampleOptionResponse";
import type { SampleResponse } from "@contracts/generated/SampleResponse";
import type { ViewCopy } from "@contracts/generated/ViewCopy";
import type { ViewImage } from "@contracts/generated/ViewImage";

export type {
  ClearInput,
  CopyDto,
  CopyEntry,
  CopyInput,
  CorrectPlanInput,
  DesignDto,
  EditInput,
  EditResponse,
  EncryptedResponse,
  EndingInput,
  EnvelopeDto,
  HomeCopy,
  OptionCopy,
  PhotoCopy,
  PhotographInput,
  PreviousView,
  ReadPlanInput,
  RecordEntry,
  RecordInput,
  RecordResponse,
  RecordsRequest,
  ReferenceInput,
  SampleOptionResponse,
  SampleResponse,
  ViewCopy,
  ViewImage,
};

const envelopeSchema = z.object({
  kid: z.string(),
  sealed: z.string(),
}) satisfies z.ZodType<EnvelopeDto>;

export const recordKindSchema = z.enum(["home", "option", "photo", "view"]);
export type RecordKind = z.infer<typeof recordKindSchema>;

export const recordEntrySchema = z.object({
  id: z.uuid(),
  home: z.uuid(),
  kind: recordKindSchema,
  version: z.int().positive(),
  kid: z.string(),
}) satisfies z.ZodType<RecordEntry>;

export const encryptedSchema = z.object({
  records: z.array(recordEntrySchema),
  homes: z.array(z.uuid()),
  ending: z.enum(["copying", "copied"]).nullable(),
}) satisfies z.ZodType<EncryptedResponse>;
export type EncryptedState = z.infer<typeof encryptedSchema>;

export const recordSchema = z.object({
  id: z.uuid(),
  version: z.int().positive(),
  envelope: envelopeSchema,
}) satisfies z.ZodType<RecordResponse>;

export const designSchema = z.object({
  review: planReviewSchema.optional(),
  changes: z.array(changeSchema),
  layout: layoutSchema,
  source: z.string(),
}) satisfies z.ZodType<DesignDto>;

/** The parts of a home, as the server hands them over and as the device seals them. */
export const homeCopySchema = z.object({
  name: z.string(),
  context: z.string(),
  archived: z.boolean(),
  updated: z.string(),
}) satisfies z.ZodType<HomeCopy>;
export const optionCopySchema = z.object({
  parent: z.uuid().nullable(),
  author: z.enum(["plan", "conversation", "assistant", "sample"]),
  summary: z.string(),
  request: z.string().nullable(),
  created: z.string(),
  pending: z.boolean(),
  kept: z.boolean(),
  design: designSchema,
}) satisfies z.ZodType<OptionCopy>;
export const photoCopySchema = z.object({
  purpose: z.enum(["plan", "reference"]),
  created: z.string(),
}) satisfies z.ZodType<PhotoCopy>;
export const viewCopySchema = z.object({
  option: z.uuid(),
  room: z.int().nonnegative(),
  side: sideSchema,
  provider: z.string(),
  requestedModel: z.string(),
  servedModel: z.string().nullable(),
  created: z.string(),
}) satisfies z.ZodType<ViewCopy>;
export const copySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("home"), value: homeCopySchema }),
  z.object({ kind: z.literal("option"), value: optionCopySchema }),
  z.object({ kind: z.literal("photo"), value: photoCopySchema }),
  z.object({ kind: z.literal("view"), value: viewCopySchema }),
]) satisfies z.ZodType<CopyDto>;
export type HomePart = z.infer<typeof copySchema>;
export const copyEntrySchema = z.object({
  id: z.uuid(),
  copy: copySchema,
}) satisfies z.ZodType<CopyEntry>;

export const editResponseSchema = z.object({
  summary: z.string(),
  design: designSchema,
}) satisfies z.ZodType<EditResponse>;
export const viewImageSchema = z.object({
  room: z.int().nonnegative(),
  side: sideSchema,
  image: z.string(),
  provider: z.string(),
  requestedModel: z.string(),
  servedModel: z.string().nullable(),
}) satisfies z.ZodType<ViewImage>;
export const sampleSchema = z.object({
  name: z.string(),
  context: z.string(),
  options: z.array(
    z.object({
      summary: z.string(),
      design: designSchema,
      views: z.array(viewImageSchema),
    }) satisfies z.ZodType<SampleOptionResponse>
  ),
  reference: z.string(),
}) satisfies z.ZodType<SampleResponse>;
