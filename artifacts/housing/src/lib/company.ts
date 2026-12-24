import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { useProperty } from "@/context/PropertyContext";

/** The company as its papers name it. Set in Settings, read by every document. */
export type Company = {
  legalNameAr: string;
  legalNameEn: string;
  taxId: string;
  commercialRegister: string;
  addressAr: string;
  addressEn: string;
  phone: string;
  email: string;
  footerAr: string;
  footerEn: string;
  yearEndMonth: number;
  hotelName: string;
  logo: string;
};

export const companyKey = (propertyId: number | undefined) => [
  "/api/settings/company",
  propertyId,
];

const read = (propertyId: number) =>
  customFetch<Company>(`/api/settings/company?propertyId=${propertyId}`);

function useHotelId(): number | undefined {
  const { activePropertyId } = useProperty() as { activePropertyId?: unknown };
  const id = Number(activePropertyId);
  return Number.isFinite(id) && id > 0 ? id : undefined;
}

/** Another hotel's details when its id is given, otherwise the active one's. */
export function useCompany(hotelId?: number) {
  const activeId = useHotelId();
  const propertyId = hotelId ?? activeId;
  return useQuery({
    queryKey: companyKey(propertyId),
    queryFn: () => read(propertyId!),
    enabled: !!propertyId,
    staleTime: 5 * 60_000,
  });
}

/** The company's details at the moment of printing, fetched once when needed. */
export function useReadCompany(): () => Promise<Company> {
  const propertyId = useHotelId();
  const client = useQueryClient();
  return useCallback(
    () =>
      client.fetchQuery({
        queryKey: companyKey(propertyId),
        queryFn: () => read(propertyId!),
        staleTime: 5 * 60_000,
      }),
    [client, propertyId],
  );
}
