import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { BuffetItem } from "@/lib/buffet";

export type BuffetSession = {
  id: string;
  name: string;
  session_date: string;
  shift: string | null;
  department_id: string | null;
  chef_id: string | null;
  price_per_plate: number;
  status: string;
  note: string | null;
  started_at: string;
  ended_at: string | null;
  closed_at: string | null;
};

const SESSION_COLS =
  "id, name, session_date, shift, department_id, chef_id, price_per_plate, status, note, started_at, ended_at, closed_at";

export function useBuffetSessions() {
  return useQuery({
    queryKey: ["buffet-sessions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("buffet_sessions")
        .select(SESSION_COLS)
        .order("session_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []) as BuffetSession[];
    },
    staleTime: 15_000,
  });
}

export function useOpenBuffetSessions() {
  const q = useBuffetSessions();
  return { ...q, data: (q.data ?? []).filter((s) => s.status === "open") };
}

export function useBuffetItems(sessionId: string | null) {
  return useQuery({
    enabled: !!sessionId,
    queryKey: ["buffet-items", sessionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("buffet_session_items")
        .select(
          "id, session_id, item_name, unit, produced_quantity, leftover_quantity, wasted_quantity, staff_meal_quantity, complimentary_quantity, unit_cost, production_cost, countable, recipe_id, product_id",
        )
        .eq("session_id", sessionId!)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as BuffetItem[];
    },
  });
}

export type BuffetSale = {
  id: string;
  total: number;
  payment_method: string;
  payment_account_id: string | null;
  sold_at: string;
  is_credit: boolean;
  note: string | null;
  override: boolean;
};

export function useBuffetSales(sessionId: string | null) {
  return useQuery({
    enabled: !!sessionId,
    queryKey: ["buffet-sales", sessionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("restaurant_sales")
        .select("id, total, payment_method, payment_account_id, sold_at, is_credit, note, override")
        .eq("session_id", sessionId!)
        .order("sold_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as BuffetSale[];
    },
  });
}

export type PlateItem = {
  id: string;
  item_name: string;
  quantity: number;
  countable: boolean;
  restaurant_sale_id: string;
  session_item_id: string | null;
};

export function useBuffetPlateItems(sessionId: string | null) {
  return useQuery({
    enabled: !!sessionId,
    queryKey: ["buffet-plate-items", sessionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("buffet_plate_items")
        .select("id, item_name, quantity, countable, restaurant_sale_id, session_item_id")
        .eq("session_id", sessionId!);
      if (error) throw error;
      return (data ?? []) as PlateItem[];
    },
  });
}

export type WasteEvent = {
  id: string;
  session_item_id: string;
  quantity: number;
  unit: string;
  reason: string;
  note: string | null;
  corrected: boolean;
  reverses_event_id: string | null;
  created_at: string;
};

export function useBuffetWaste(sessionId: string | null) {
  return useQuery({
    enabled: !!sessionId,
    queryKey: ["buffet-waste", sessionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("buffet_waste_events")
        .select("id, session_item_id, quantity, unit, reason, note, corrected, reverses_event_id, created_at")
        .eq("session_id", sessionId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as WasteEvent[];
    },
  });
}

export type Reconciliation = {
  id: string;
  session_id: string;
  plates_sold: number;
  production_cost: number;
  remaining_value: number;
  consumed_cost: number;
  waste_value: number;
  staff_meal_value: number;
  complimentary_value: number;
  revenue: number;
  gross_profit: number;
  expenses_total: number;
  net_profit: number;
  note: string | null;
  corrected: boolean;
  correction_reason: string | null;
  created_at: string;
};

export function useBuffetReconciliation(sessionId: string | null) {
  return useQuery({
    enabled: !!sessionId,
    queryKey: ["buffet-reconciliation", sessionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("buffet_reconciliations")
        .select(
          "id, session_id, plates_sold, production_cost, remaining_value, consumed_cost, waste_value, staff_meal_value, complimentary_value, revenue, gross_profit, expenses_total, net_profit, note, corrected, correction_reason, created_at",
        )
        .eq("session_id", sessionId!)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as Reconciliation | null;
    },
  });
}
