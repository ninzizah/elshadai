import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { PaymentMethod } from "@/lib/business-types";

export type PaymentAccount = {
  id: string;
  business_id: string;
  name: string;
  method: PaymentMethod;
  reference: string | null;
  is_active: boolean;
};

export function usePaymentAccounts() {
  return useQuery({
    queryKey: ["payment-accounts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("payment_accounts")
        .select("id, business_id, name, method, reference, is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as PaymentAccount[];
    },
    staleTime: 60_000,
  });
}

/** Only accounts that can still be used for new transactions. */
export function useActivePaymentAccounts() {
  const q = usePaymentAccounts();
  return { ...q, data: (q.data ?? []).filter((a) => a.is_active) };
}
