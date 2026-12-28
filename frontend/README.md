# CampusBook frontend

Next.js (App Router, JavaScript) with Tailwind CSS. The project was created with
[create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Run it

```bash
cp .env.example .env.local     # NEXT_PUBLIC_API_URL=http://localhost:4000
npm ci
npm run dev                    # http://localhost:3000
```

The API (backend) and the core (bookingd) must be running for the pages to show data.

## Check it

```bash
npm run lint
npm run build
```

## For people writing pages

- `lib/api.js`: `api.get(path)`, `api.post(path, body)`, `api.del(path)`. They add the base URL and the token,
  and throw an `ApiError` whose `message` is safe to show. `errorMessage(err)` gives text for any error.
- `lib/useApiData.js`: `const { data, error, loading } = useApiData('/api/...', reloadCount)`.
- `lib/auth.js`: `getToken`, `getUser`, `saveSession`, `clearSession`, `requireAuth(router)`.
- `lib/useSession.js`: `const { token, user } = useSession()` for components that react to the login state.
- `components/`: `Loading`, `EmptyState`, `ErrorState`. Every page needs all three.
- The calendar sends people to `/book?resourceId=<id>&start=<ISO UTC>&end=<ISO UTC>`. The booking page
  reads those three query parameters (wrap `useSearchParams` in a `<Suspense>` boundary).
- Times from the API are UTC; show them in Pakistan time (UTC+5).
