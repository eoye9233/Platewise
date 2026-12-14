# Platewise

Snap a photo of your food. AI estimates calories, protein, carbs and fat, and adds it to your daily log.

- Next.js app, works in a phone browser (tap "Snap food" to open the camera).
- AI: Claude (Opus 5.5) reads the photo on the server in `app/api/analyze/route.ts`.
- Your log and goals are saved in the browser on your device (no account, no database yet).

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and put your Anthropic API key in it.
3. `npm run dev`, then open http://localhost:3000

## Deploy to Vercel
1. Put this folder in a GitHub repository.
2. On vercel.com, "Add New Project" and import that repository.
3. Under Environment Variables add `ANTHROPIC_API_KEY` with your key.
4. Deploy. Open the URL on your phone and use "Add to Home Screen".
