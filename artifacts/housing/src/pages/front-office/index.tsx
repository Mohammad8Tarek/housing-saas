import { Redirect } from "wouter";
import { useProperty } from "@/context/PropertyContext";

/**
 * `/front-office` is no longer a screen of its own. The front office is a group
 * of screens (Billing, Rates & Packages, Business Date & End of Day); landing on
 * the group root takes you to Billing, which is where a cashier starts.
 */
export default function FrontOfficeIndex() {
  const { propertySlug } = useProperty();
  return <Redirect to={`/${propertySlug || "all"}/front-office/billing`} />;
}
