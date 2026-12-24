# Which property a request is for

Every route that needs a property resolves it the same way, through
`getTenantId(req)` in `artifacts/api-server/src/lib/request-utils.ts`:

1. `?propertyId=` on the query
2. `propertyId` in the JSON body
3. the signed-in session's property
4. the portal session's property

Query first, body second, session last. Nothing else. If a route resolves a
property some other way, that is a bug: change it to call `getTenantId`.

Do not add a second resolver, and do not reorder the fallbacks in one route
"just here". Two orders in one codebase is how a record lands in the wrong
hotel.

## Why the query comes first

The admin app installs a fetch interceptor
(`artifacts/housing/src/lib/api-origin.ts`, `installApiFetchInterceptor`). For
every mutating `/api` request it appends `?propertyId=<the property selected in
the app>` unless the URL already names one.

The consequence is easy to trip over: from the browser, a `propertyId` in the
body never wins, because the interceptor has already put the app's selected
property on the query. That is deliberate, not an accident, and it means:

- a screen never has to remember to name the property on a write;
- the body form exists for non-browser callers (HR sync, integrations, scripts);
- a test that posts a body `propertyId` from the browser proves nothing about
  the body, because the query shadowed it. Name the property on the query when
  you mean to test it.

## The interceptor's skip list

The interceptor does not touch these paths, so the body is the live path there:

`/api/auth`, `/api/portal`, `/api/gate`, `/api/hr-sync`,
`/api/bridge-credentials`, `/api/room-service`, `/api/public`,
`/api/licensing`

`/api/auth/switch-property` is in that list on purpose: the body's `propertyId`
is the value being set, not a tenant to resolve.

A caller that passes a `Request` object instead of a URL string gets neither
treatment: the interceptor keeps the request's own body and method and does not
rewrite its URL, so name the property on that URL yourself.

## When adding a route

- Resolve the property with `getTenantId(req)` and nothing else.
- Check that the caller may write there (`assertPropertyAccess`) before writing.
- If the route lives under one of the skip prefixes above, the body form is the
  one clients actually use: keep accepting it, and keep `getTenantId`'s order
  anyway so the query still works.
