/**
 * Links inside a property-scoped screen must carry the property the person is
 * looking at, not the one their switcher happens to hold. Without it the app's
 * unprefixed fallback route resolves the link against the active property, so a
 * click inside /test_demo lands in the real hotel: the same record number in a
 * different property, which is exactly the mistake nobody notices until it is
 * too late.
 *
 * The slug is read from the current URL rather than from the property context,
 * so a link is always relative to the page it is on.
 */
import { useLocation } from "wouter";
import { RESERVED_FIRST_SEGMENTS } from "./property-slug";

export function useScopedPath(): (path: string) => string {
  const [location] = useLocation();
  const first = (location || "").split("?")[0].split("/").filter(Boolean)[0];
  const slug =
    first && !RESERVED_FIRST_SEGMENTS.has(first.toLowerCase())
      ? first.toLowerCase()
      : "";
  return (path: string) => {
    const clean = path.startsWith("/") ? path : `/${path}`;
    return slug ? `/${slug}${clean}` : clean;
  };
}
