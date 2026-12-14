import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";

export const runtime = "nodejs";
export const maxDuration = 60;

const ItemSchema = z.object({
  name: z.string(),
  portion: z.string(),
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
});

const MealSchema = z.object({
  is_food: z.boolean(),
  meal_name: z.string(),
  items: z.array(ItemSchema),
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  confidence: z.enum(["low", "medium", "high"]),
  notes: z.string(),
});

export type MealEstimate = z.infer<typeof MealSchema>;

const SYSTEM = `You are a nutrition estimator. You look at a photo of food and estimate what it is, the portion sizes, and the calories, protein, carbohydrates and fat.

Guidelines:
- Identify each distinct food item visible. Estimate portion sizes from visual cues (plate size, utensils, hands, packaging).
- Use standard nutrition references (such as USDA values) for your numbers. Account for visible cooking oils, sauces and dressings.
- The meal totals must equal the sum of the items.
- Round calories to the nearest 5 and grams to the nearest whole number.
- "confidence" reflects how sure you are about portion size and ingredients.
- "notes" is one short sentence a user would find useful (for example, an assumption you made). Keep it under 20 words.
- If the user adds a description, trust it over what you see when they conflict.
- If the image does not show food or drink, set is_food to false, use an empty items list and zeros for the totals.`;

const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type AllowedType = (typeof ALLOWED)[number];

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json(
      { error: "The server is missing its ANTHROPIC_API_KEY setting." },
      { status: 500 },
    );
  }

  let body: { image?: string; mediaType?: string; note?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }

  const { image, mediaType, note } = body;
  if (!image || typeof image !== "string") {
    return Response.json({ error: "No photo was sent." }, { status: 400 });
  }
  if (!mediaType || !ALLOWED.includes(mediaType as AllowedType)) {
    return Response.json({ error: "Unsupported image type." }, { status: 400 });
  }
  if (image.length > 6_000_000) {
    return Response.json({ error: "That photo is too large." }, { status: 413 });
  }

  const client = new Anthropic();
  const userText =
    "Estimate the nutrition for this meal." +
    (note && typeof note === "string" && note.trim()
      ? `\nThe user describes it as: ${note.trim().slice(0, 300)}`
      : "");

  try {
    // If the main model declines, the API retries on a fallback model in the same call.
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(MealSchema) },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: { type: "base64", media_type: mediaType as AllowedType, data: image },
            },
            { type: "text", text: userText },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return Response.json(
        { error: "Couldn't analyze that photo. Try another angle or add a description." },
        { status: 422 },
      );
    }
    const meal = response.parsed_output;
    if (!meal.is_food) {
      return Response.json(
        { error: "That doesn't look like food. Try another photo." },
        { status: 422 },
      );
    }
    return Response.json({ meal });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: "The AI key is invalid. Check ANTHROPIC_API_KEY." }, { status: 500 });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "Too many requests right now. Try again in a minute." }, { status: 429 });
    }
    if (err instanceof Anthropic.APIError) {
      console.error("Anthropic API error", err.status, err.message);
      return Response.json({ error: "The AI service had a problem. Try again." }, { status: 502 });
    }
    console.error(err);
    return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}
