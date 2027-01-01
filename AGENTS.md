# Agent Guide

## Project overview

MTG Hub is a React 19 + TypeScript single-page app built with Vite and Tailwind CSS 4. It uses Firebase Authentication and Firestore, Scryfall for card metadata and images, Recharts for dashboard visualizations, and Lucide React for icons. Keep changes consistent with the existing React/Tailwind patterns; avoid adding UI dependencies unless there is a clear need.

## Useful commands

- `npm run dev` — start the Vite development server.
- `npm run build` — type-check and create the production web build in `dist/`.
- `npm run lint` — run Oxlint. Existing warnings may be present in unrelated files.
- `npm --prefix functions run build` — compile Firebase Functions (requires the Functions dependencies to be installed).
- `firebase deploy --only hosting` — deploy the web app after building.
- `firebase deploy --only hosting,functions` — deploy both the web app and Functions. `firebase.json` installs and builds Functions during the deploy predeploy step.

## Application structure

- `src/App.tsx` defines routes; `src/components/shared/Layout.tsx` and `Navbar.tsx` provide the responsive app shell.
- `src/pages/Collection.tsx` combines owned collection cards with saved deck cards. Search, deck selection, and card filters apply to deck cards as well as owned cards.
- `src/pages/MyDecks.tsx` manages decks imported from ManaBox text exports or `.txt` files. `src/lib/deckMatcher.ts` parses deck lines and board sections; `src/hooks/useDecks.ts` persists and loads saved decks; `src/types/savedDeck.ts` defines the deck model.
- `src/pages/Decks.tsx` is the Deck Analyzer. Its route is `/deck-analyzer`; `/decks` is the My Decks page. `/moxfield` redirects to `/decks` for old links.
- `src/hooks/useCollection.ts` manages collection, wishlist, and price-history data. `src/lib/scryfallClient.ts` contains Scryfall lookup and browser caching.
- `functions/src/index.ts` contains the ChatGPT context API and Firebase callable functions. Keep its response shape aligned with `src/pages/Settings.tsx`'s OpenAPI schema.
- `src/components/shared/LoadingSkeleton.tsx` contains reusable loading placeholders.

## Deck data compatibility

- New decks are written to `users/{uid}/decks` and retain card board, set code, and collector number data.
- Existing imported decks remain in `users/{uid}/moxfieldDecks`; `useDecks` reads both collections and merges records by ID. Do not remove or migrate legacy records implicitly.
- Explicitly removing a deck removes its matching documents from both collections. Keep confirmation in the UI for this destructive action.
- Moxfield is an optional external URL only. ManaBox deck text remains the source of deck contents; do not restore the removed Moxfield import/bookmarklet workflow unless requested.
- When changing deck fields, update Collection filtering/display and the ChatGPT context API/schema as appropriate.

## Working guidelines

- Preserve existing user changes. Inspect `git status` before editing, and never reset or discard unrelated work.
- Do not commit, push, deploy, or delete user data unless explicitly asked.
- Treat `.firebase/` as local state; do not stage it.
- Prefer focused changes and reuse existing components and utilities. After UI or TypeScript changes, run `npm run build`; run `npm run lint` when practical and distinguish existing warnings from new ones.
- Keep the mobile shell stacked (navigation above content); the desktop shell switches to a sidebar layout at the `lg` breakpoint.
