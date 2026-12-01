# Vibe Todos

A study app that started as a to-do list. Upload your PDFs, read them in a clean reader, ask AI about any page, and turn your notes into quizzes. Tasks, lists and progress tracking are built in.

https://github.com/user-attachments/assets/6b5ddad4-a0ae-4375-a6d1-4962fac2aff4

**Live app:** [to-do-virid-beta.vercel.app](https://to-do-virid-beta.vercel.app)

## What it does

- **Tasks and lists.** Plan your study day, tick things off, track progress.
- **PDF reader.** A quiet reading view with highlights and notes right on the page, including proper Arabic (RTL) text selection.
- **Ask AI.** Ask questions about the page you're reading and get answers in context.
- **Quizzes.** Turn your notes into practice questions.
- **17 themes.** From Dark Blue to Neon Rose, one tap re-skins the whole app.

## Built with

Next.js · React · Supabase · Gemini · Tailwind CSS · PDF.js

## Speed

- Ticking, adding and editing tasks update the screen instantly and sync in the background.
- Arabic PDF text runs through a small Rust/WebAssembly module (`rust/arabic-core`), with the TypeScript version as a fallback. Output is identical; it's about 1.8× faster.
- PDF.js is self-hosted, so documents open without a third-party CDN.

## Run it locally

```bash
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000). You'll need your own Supabase and Gemini keys in `.env.local`.

To try the app without an account or touching real data, run it in demo mode:

```bash
NEXT_PUBLIC_DEMO=1 npm run dev
```

Press `Ctrl K` anywhere to jump to a page, list, document or task.
