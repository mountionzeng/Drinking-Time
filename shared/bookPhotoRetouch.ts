import { z } from "zod";
import { pictureRegionSchema } from "./chatPictureRegion";

export const photoRetouchSchema = z
  .object({
    faces: z.boolean(),
    background: z.boolean(),
    specks: z.boolean(),
    sourceRegion: pictureRegionSchema.optional(),
    targetRegion: pictureRegionSchema.optional(),
    color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
  })
  .refine(p => p.faces || p.background || p.specks);
export type PhotoRetouch = z.infer<typeof photoRetouchSchema>;
