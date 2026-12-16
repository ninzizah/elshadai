export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      activity_log: {
        Row: {
          business_id: string
          created_at: string
          description: string
          id: string
          kind: Database["public"]["Enums"]["activity_kind"]
          meta: Json | null
        }
        Insert: {
          business_id: string
          created_at?: string
          description: string
          id?: string
          kind: Database["public"]["Enums"]["activity_kind"]
          meta?: Json | null
        }
        Update: {
          business_id?: string
          created_at?: string
          description?: string
          id?: string
          kind?: Database["public"]["Enums"]["activity_kind"]
          meta?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_actions: {
        Row: {
          admin_id: string
          created_at: string
          id: string
          kind: string
          meta: Json | null
          note: string | null
          target_business_id: string | null
          target_user_id: string | null
        }
        Insert: {
          admin_id: string
          created_at?: string
          id?: string
          kind: string
          meta?: Json | null
          note?: string | null
          target_business_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          admin_id?: string
          created_at?: string
          id?: string
          kind?: string
          meta?: Json | null
          note?: string | null
          target_business_id?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_actions_target_business_id_fkey"
            columns: ["target_business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_payments: {
        Row: {
          amount: number
          asset_id: string
          business_id: string
          created_at: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          paid_on: string
          payment_account_id: string | null
          updated_at: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          asset_id: string
          business_id: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          asset_id?: string
          business_id?: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_payments_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_payments_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          acquisition_cost: number
          acquisition_date: string
          already_owned: boolean
          amount_paid: number
          business_id: string
          category: Database["public"]["Enums"]["asset_category"]
          created_at: string
          department_id: string | null
          disposal_amount: number
          disposal_note: string | null
          disposed_on: string | null
          id: string
          name: string
          note: string | null
          paid_at_purchase: number | null
          payment_account_id: string | null
          quantity: number
          salvage_value: number
          staff_id: string | null
          status: string
          supplier_name: string | null
          updated_at: string
          useful_life_years: number | null
        }
        Insert: {
          acquisition_cost?: number
          acquisition_date?: string
          already_owned?: boolean
          amount_paid?: number
          business_id: string
          category?: Database["public"]["Enums"]["asset_category"]
          created_at?: string
          department_id?: string | null
          disposal_amount?: number
          disposal_note?: string | null
          disposed_on?: string | null
          id?: string
          name: string
          note?: string | null
          paid_at_purchase?: number | null
          payment_account_id?: string | null
          quantity?: number
          salvage_value?: number
          staff_id?: string | null
          status?: string
          supplier_name?: string | null
          updated_at?: string
          useful_life_years?: number | null
        }
        Update: {
          acquisition_cost?: number
          acquisition_date?: string
          already_owned?: boolean
          amount_paid?: number
          business_id?: string
          category?: Database["public"]["Enums"]["asset_category"]
          created_at?: string
          department_id?: string | null
          disposal_amount?: number
          disposal_note?: string | null
          disposed_on?: string | null
          id?: string
          name?: string
          note?: string | null
          paid_at_purchase?: number | null
          payment_account_id?: string | null
          quantity?: number
          salvage_value?: number
          staff_id?: string | null
          status?: string
          supplier_name?: string | null
          updated_at?: string
          useful_life_years?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string | null
          after_data: Json | null
          before_data: Json | null
          business_id: string
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          reason: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_name?: string | null
          after_data?: Json | null
          before_data?: Json | null
          business_id: string
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          reason?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string | null
          after_data?: Json | null
          before_data?: Json | null
          business_id?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_rec_corrections: {
        Row: {
          actor: string | null
          actor_name: string | null
          business_id: string
          created_at: string
          id: string
          new_id: string
          new_values: Json | null
          original_id: string
          original_values: Json
          reason: string
        }
        Insert: {
          actor?: string | null
          actor_name?: string | null
          business_id: string
          created_at?: string
          id?: string
          new_id: string
          new_values?: Json | null
          original_id: string
          original_values: Json
          reason: string
        }
        Update: {
          actor?: string | null
          actor_name?: string | null
          business_id?: string
          created_at?: string
          id?: string
          new_id?: string
          new_values?: Json | null
          original_id?: string
          original_values?: Json
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_rec_corrections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_rec_corrections_new_id_fkey"
            columns: ["new_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_rec_corrections_original_id_fkey"
            columns: ["original_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_rec_system_marks: {
        Row: {
          business_id: string
          created_at: string
          journal_line_id: string
          reconciliation_id: string
        }
        Insert: {
          business_id: string
          created_at?: string
          journal_line_id: string
          reconciliation_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          journal_line_id?: string
          reconciliation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_rec_system_marks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_rec_system_marks_journal_line_id_fkey"
            columns: ["journal_line_id"]
            isOneToOne: false
            referencedRelation: "journal_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_rec_system_marks_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliations: {
        Row: {
          business_id: string
          completed_at: string | null
          completed_by: string | null
          completed_by_name: string | null
          created_at: string
          created_by: string | null
          difference: number | null
          id: string
          matched_count: number | null
          notes: string | null
          payment_account_id: string
          period_end: string
          period_start: string
          statement_closing: number
          statement_opening: number
          status: string
          summary: Json | null
          supersedes_id: string | null
          system_balance: number | null
          unmatched_bank_count: number | null
          unmatched_system_count: number | null
          updated_at: string
        }
        Insert: {
          business_id: string
          completed_at?: string | null
          completed_by?: string | null
          completed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          difference?: number | null
          id?: string
          matched_count?: number | null
          notes?: string | null
          payment_account_id: string
          period_end: string
          period_start: string
          statement_closing?: number
          statement_opening?: number
          status?: string
          summary?: Json | null
          supersedes_id?: string | null
          system_balance?: number | null
          unmatched_bank_count?: number | null
          unmatched_system_count?: number | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          completed_at?: string | null
          completed_by?: string | null
          completed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          difference?: number | null
          id?: string
          matched_count?: number | null
          notes?: string | null
          payment_account_id?: string
          period_end?: string
          period_start?: string
          statement_closing?: number
          statement_opening?: number
          status?: string
          summary?: Json | null
          supersedes_id?: string | null
          system_balance?: number | null
          unmatched_bank_count?: number | null
          unmatched_system_count?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliations_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliations_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_statement_lines: {
        Row: {
          amount: number
          bank_txn_id: string | null
          business_id: string
          created_at: string
          description: string | null
          id: string
          import_batch: string | null
          matched_line_id: string | null
          post_kind: string | null
          posted_entry_id: string | null
          reconciliation_id: string
          reference: string | null
          status: string
          txn_date: string
        }
        Insert: {
          amount: number
          bank_txn_id?: string | null
          business_id: string
          created_at?: string
          description?: string | null
          id?: string
          import_batch?: string | null
          matched_line_id?: string | null
          post_kind?: string | null
          posted_entry_id?: string | null
          reconciliation_id: string
          reference?: string | null
          status?: string
          txn_date: string
        }
        Update: {
          amount?: number
          bank_txn_id?: string | null
          business_id?: string
          created_at?: string
          description?: string | null
          id?: string
          import_batch?: string | null
          matched_line_id?: string | null
          post_kind?: string | null
          posted_entry_id?: string | null
          reconciliation_id?: string
          reference?: string | null
          status?: string
          txn_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_statement_lines_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_lines_matched_line_id_fkey"
            columns: ["matched_line_id"]
            isOneToOne: false
            referencedRelation: "journal_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_lines_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      batch_adjustments: {
        Row: {
          batch_id: string
          business_id: string
          corrected: boolean
          corrected_at: string | null
          corrected_by: string | null
          created_at: string
          id: string
          note: string | null
          quantity: number
          reason: Database["public"]["Enums"]["batch_adjustment_reason"]
          reverses_adjustment_id: string | null
          staff_id: string | null
          unit: string
        }
        Insert: {
          batch_id: string
          business_id: string
          corrected?: boolean
          corrected_at?: string | null
          corrected_by?: string | null
          created_at?: string
          id?: string
          note?: string | null
          quantity: number
          reason: Database["public"]["Enums"]["batch_adjustment_reason"]
          reverses_adjustment_id?: string | null
          staff_id?: string | null
          unit?: string
        }
        Update: {
          batch_id?: string
          business_id?: string
          corrected?: boolean
          corrected_at?: string | null
          corrected_by?: string | null
          created_at?: string
          id?: string
          note?: string | null
          quantity?: number
          reason?: Database["public"]["Enums"]["batch_adjustment_reason"]
          reverses_adjustment_id?: string | null
          staff_id?: string | null
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "batch_adjustments_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "production_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batch_adjustments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batch_adjustments_reverses_adjustment_id_fkey"
            columns: ["reverses_adjustment_id"]
            isOneToOne: false
            referencedRelation: "batch_adjustments"
            referencedColumns: ["id"]
          },
        ]
      }
      beverages: {
        Row: {
          business_id: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          recipe_id: string
          unit: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          recipe_id: string
          unit?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          recipe_id?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "beverages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "beverages_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      buffet_plate_items: {
        Row: {
          business_id: string
          countable: boolean
          created_at: string
          id: string
          item_name: string
          quantity: number
          restaurant_sale_id: string
          session_id: string
          session_item_id: string | null
        }
        Insert: {
          business_id: string
          countable?: boolean
          created_at?: string
          id?: string
          item_name: string
          quantity?: number
          restaurant_sale_id: string
          session_id: string
          session_item_id?: string | null
        }
        Update: {
          business_id?: string
          countable?: boolean
          created_at?: string
          id?: string
          item_name?: string
          quantity?: number
          restaurant_sale_id?: string
          session_id?: string
          session_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "buffet_plate_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_plate_items_restaurant_sale_id_fkey"
            columns: ["restaurant_sale_id"]
            isOneToOne: false
            referencedRelation: "restaurant_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_plate_items_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "buffet_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_plate_items_session_item_id_fkey"
            columns: ["session_item_id"]
            isOneToOne: false
            referencedRelation: "buffet_session_items"
            referencedColumns: ["id"]
          },
        ]
      }
      buffet_reconciliations: {
        Row: {
          actual_amount: number
          business_id: string
          complimentary_value: number
          consumed_cost: number
          corrected: boolean
          corrected_at: string | null
          corrected_by: string | null
          correction_reason: string | null
          created_at: string
          expected_amount: number
          expenses_total: number
          gross_profit: number
          id: string
          net_profit: number
          note: string | null
          plates_sold: number
          production_cost: number
          reconciled_by: string | null
          remaining_value: number
          revenue: number
          session_id: string
          staff_meal_value: number
          updated_at: string
          variance: number
          waste_value: number
        }
        Insert: {
          actual_amount?: number
          business_id: string
          complimentary_value?: number
          consumed_cost?: number
          corrected?: boolean
          corrected_at?: string | null
          corrected_by?: string | null
          correction_reason?: string | null
          created_at?: string
          expected_amount?: number
          expenses_total?: number
          gross_profit?: number
          id?: string
          net_profit?: number
          note?: string | null
          plates_sold?: number
          production_cost?: number
          reconciled_by?: string | null
          remaining_value?: number
          revenue?: number
          session_id: string
          staff_meal_value?: number
          updated_at?: string
          variance?: number
          waste_value?: number
        }
        Update: {
          actual_amount?: number
          business_id?: string
          complimentary_value?: number
          consumed_cost?: number
          corrected?: boolean
          corrected_at?: string | null
          corrected_by?: string | null
          correction_reason?: string | null
          created_at?: string
          expected_amount?: number
          expenses_total?: number
          gross_profit?: number
          id?: string
          net_profit?: number
          note?: string | null
          plates_sold?: number
          production_cost?: number
          reconciled_by?: string | null
          remaining_value?: number
          revenue?: number
          session_id?: string
          staff_meal_value?: number
          updated_at?: string
          variance?: number
          waste_value?: number
        }
        Relationships: [
          {
            foreignKeyName: "buffet_reconciliations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_reconciliations_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "buffet_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      buffet_session_items: {
        Row: {
          added_quantity: number
          batch_id: string | null
          business_id: string
          complimentary_quantity: number
          countable: boolean
          created_at: string
          id: string
          item_name: string
          leftover_quantity: number
          note: string | null
          opening_quantity: number
          produced_quantity: number
          product_id: string | null
          production_cost: number
          recipe_id: string | null
          session_id: string
          staff_meal_quantity: number
          unit: string
          unit_cost: number
          updated_at: string
          wasted_quantity: number
        }
        Insert: {
          added_quantity?: number
          batch_id?: string | null
          business_id: string
          complimentary_quantity?: number
          countable?: boolean
          created_at?: string
          id?: string
          item_name: string
          leftover_quantity?: number
          note?: string | null
          opening_quantity?: number
          produced_quantity?: number
          product_id?: string | null
          production_cost?: number
          recipe_id?: string | null
          session_id: string
          staff_meal_quantity?: number
          unit?: string
          unit_cost?: number
          updated_at?: string
          wasted_quantity?: number
        }
        Update: {
          added_quantity?: number
          batch_id?: string | null
          business_id?: string
          complimentary_quantity?: number
          countable?: boolean
          created_at?: string
          id?: string
          item_name?: string
          leftover_quantity?: number
          note?: string | null
          opening_quantity?: number
          produced_quantity?: number
          product_id?: string | null
          production_cost?: number
          recipe_id?: string | null
          session_id?: string
          staff_meal_quantity?: number
          unit?: string
          unit_cost?: number
          updated_at?: string
          wasted_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "buffet_session_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "production_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_session_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_session_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_session_items_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_session_items_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "buffet_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      buffet_sessions: {
        Row: {
          business_id: string
          chef_id: string | null
          closed_at: string | null
          closed_by: string | null
          created_at: string
          department_id: string | null
          ended_at: string | null
          id: string
          name: string
          note: string | null
          price_per_plate: number
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          session_date: string
          shift: string | null
          staff_id: string | null
          started_at: string
          status: Database["public"]["Enums"]["buffet_session_status"]
          updated_at: string
        }
        Insert: {
          business_id: string
          chef_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          department_id?: string | null
          ended_at?: string | null
          id?: string
          name?: string
          note?: string | null
          price_per_plate?: number
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          session_date?: string
          shift?: string | null
          staff_id?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["buffet_session_status"]
          updated_at?: string
        }
        Update: {
          business_id?: string
          chef_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          department_id?: string | null
          ended_at?: string | null
          id?: string
          name?: string
          note?: string | null
          price_per_plate?: number
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          session_date?: string
          shift?: string | null
          staff_id?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["buffet_session_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "buffet_sessions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_sessions_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      buffet_waste_events: {
        Row: {
          business_id: string
          corrected: boolean
          corrected_at: string | null
          corrected_by: string | null
          created_at: string
          id: string
          note: string | null
          quantity: number
          reason: string
          reverses_event_id: string | null
          session_id: string
          session_item_id: string
          staff_id: string | null
          unit: string
        }
        Insert: {
          business_id: string
          corrected?: boolean
          corrected_at?: string | null
          corrected_by?: string | null
          created_at?: string
          id?: string
          note?: string | null
          quantity: number
          reason: string
          reverses_event_id?: string | null
          session_id: string
          session_item_id: string
          staff_id?: string | null
          unit: string
        }
        Update: {
          business_id?: string
          corrected?: boolean
          corrected_at?: string | null
          corrected_by?: string | null
          created_at?: string
          id?: string
          note?: string | null
          quantity?: number
          reason?: string
          reverses_event_id?: string | null
          session_id?: string
          session_item_id?: string
          staff_id?: string | null
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "buffet_waste_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_waste_events_reverses_event_id_fkey"
            columns: ["reverses_event_id"]
            isOneToOne: false
            referencedRelation: "buffet_waste_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_waste_events_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "buffet_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buffet_waste_events_session_item_id_fkey"
            columns: ["session_item_id"]
            isOneToOne: false
            referencedRelation: "buffet_session_items"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          business_types: Database["public"]["Enums"]["business_type"][]
          country: Database["public"]["Enums"]["country_code"]
          created_at: string
          currency: Database["public"]["Enums"]["currency_code"]
          email: string | null
          id: string
          language: Database["public"]["Enums"]["language_code"]
          last_active_at: string | null
          name: string
          onboarded: boolean
          org_type: Database["public"]["Enums"]["org_type"]
          owner_id: string
          owner_name: string
          phone: string
          status: string
          updated_at: string
        }
        Insert: {
          business_types?: Database["public"]["Enums"]["business_type"][]
          country: Database["public"]["Enums"]["country_code"]
          created_at?: string
          currency: Database["public"]["Enums"]["currency_code"]
          email?: string | null
          id?: string
          language?: Database["public"]["Enums"]["language_code"]
          last_active_at?: string | null
          name: string
          onboarded?: boolean
          org_type?: Database["public"]["Enums"]["org_type"]
          owner_id: string
          owner_name: string
          phone: string
          status?: string
          updated_at?: string
        }
        Update: {
          business_types?: Database["public"]["Enums"]["business_type"][]
          country?: Database["public"]["Enums"]["country_code"]
          created_at?: string
          currency?: Database["public"]["Enums"]["currency_code"]
          email?: string | null
          id?: string
          language?: Database["public"]["Enums"]["language_code"]
          last_active_at?: string | null
          name?: string
          onboarded?: boolean
          org_type?: Database["public"]["Enums"]["org_type"]
          owner_id?: string
          owner_name?: string
          phone?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          business_id: string
          created_at: string
          id: string
          name: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_activities: {
        Row: {
          activity_date: string
          attendance: number | null
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          notes: string | null
          title: string
          updated_at: string
        }
        Insert: {
          activity_date: string
          attendance?: number | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          notes?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          activity_date?: string
          attendance?: number | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          notes?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      church_baptisms: {
        Row: {
          baptism_date: string
          baptism_number: string
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          location: string | null
          minister: string | null
          notes: string | null
          person_id: string
          updated_at: string
        }
        Insert: {
          baptism_date: string
          baptism_number: string
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string | null
          minister?: string | null
          notes?: string | null
          person_id: string
          updated_at?: string
        }
        Update: {
          baptism_date?: string
          baptism_number?: string
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string | null
          minister?: string | null
          notes?: string | null
          person_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "church_baptisms_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_baptisms_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "church_people"
            referencedColumns: ["id"]
          },
        ]
      }
      church_branding: {
        Row: {
          accent: string
          business_id: string
          logo_path: string | null
          preset: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          accent?: string
          business_id: string
          logo_path?: string | null
          preset?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          accent?: string
          business_id?: string
          logo_path?: string | null
          preset?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "church_branding_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_members: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          member_number: string
          membership_date: string | null
          person_id: string
          status: string
          updated_at: string
          year_joined: number | null
        }
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          member_number: string
          membership_date?: string | null
          person_id: string
          status?: string
          updated_at?: string
          year_joined?: number | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          member_number?: string
          membership_date?: string | null
          person_id?: string
          status?: string
          updated_at?: string
          year_joined?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "church_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "church_people"
            referencedColumns: ["id"]
          },
        ]
      }
      church_people: {
        Row: {
          address: string | null
          business_id: string
          created_at: string
          created_by: string | null
          full_name: string
          id: string
          notes: string | null
          person_number: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          full_name: string
          id?: string
          notes?: string | null
          person_number: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          full_name?: string
          id?: string
          notes?: string | null
          person_number?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "church_people_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_presentation_settings: {
        Row: {
          bg_kind: string
          bg_value: string
          business_id: string
          font: string
          show_date: boolean
          text_align: string
          text_color: string
          text_size: string
          transition: string
          updated_at: string
          updated_by: string | null
          welcome_message: string | null
          welcome_verse: string | null
        }
        Insert: {
          bg_kind?: string
          bg_value?: string
          business_id?: string
          font?: string
          show_date?: boolean
          text_align?: string
          text_color?: string
          text_size?: string
          transition?: string
          updated_at?: string
          updated_by?: string | null
          welcome_message?: string | null
          welcome_verse?: string | null
        }
        Update: {
          bg_kind?: string
          bg_value?: string
          business_id?: string
          font?: string
          show_date?: boolean
          text_align?: string
          text_color?: string
          text_size?: string
          transition?: string
          updated_at?: string
          updated_by?: string | null
          welcome_message?: string | null
          welcome_verse?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "church_presentation_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_projection_state: {
        Row: {
          blank: boolean
          business_id: string
          custom_text: string | null
          custom_title: string | null
          idle_mode: string
          item_id: string | null
          service_id: string | null
          step: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          blank?: boolean
          business_id?: string
          custom_text?: string | null
          custom_title?: string | null
          idle_mode?: string
          item_id?: string | null
          service_id?: string | null
          step?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          blank?: boolean
          business_id?: string
          custom_text?: string | null
          custom_title?: string | null
          idle_mode?: string
          item_id?: string | null
          service_id?: string | null
          step?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "church_projection_state_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_projection_state_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "church_setlist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_projection_state_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "church_services"
            referencedColumns: ["id"]
          },
        ]
      }
      church_report_snapshots: {
        Row: {
          business_id: string
          error: string | null
          generated_at: string
          generated_by: string | null
          id: string
          report_date: string
          status: string
          totals: Json
        }
        Insert: {
          business_id: string
          error?: string | null
          generated_at?: string
          generated_by?: string | null
          id?: string
          report_date: string
          status?: string
          totals?: Json
        }
        Update: {
          business_id?: string
          error?: string | null
          generated_at?: string
          generated_by?: string | null
          id?: string
          report_date?: string
          status?: string
          totals?: Json
        }
        Relationships: []
      }
      church_services: {
        Row: {
          adults: number | null
          attendance_total: number | null
          business_id: string
          children: number | null
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          service_date: string
          service_type: string
          setlist_ready: boolean
          title: string | null
          updated_at: string
        }
        Insert: {
          adults?: number | null
          attendance_total?: number | null
          business_id?: string
          children?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          service_date: string
          service_type?: string
          setlist_ready?: boolean
          title?: string | null
          updated_at?: string
        }
        Update: {
          adults?: number | null
          attendance_total?: number | null
          business_id?: string
          children?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          service_date?: string
          service_type?: string
          setlist_ready?: boolean
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "church_services_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_setlist_items: {
        Row: {
          business_id: string
          created_at: string
          id: string
          language: string
          position: number
          service_id: string
          song_id: string
        }
        Insert: {
          business_id?: string
          created_at?: string
          id?: string
          language: string
          position?: number
          service_id: string
          song_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          language?: string
          position?: number
          service_id?: string
          song_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "church_setlist_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_setlist_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "church_services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_setlist_items_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "church_songs"
            referencedColumns: ["id"]
          },
        ]
      }
      church_songs: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          song_key: string | null
          tempo: number | null
          title: string
          updated_at: string
          versions: Json
        }
        Insert: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          song_key?: string | null
          tempo?: number | null
          title: string
          updated_at?: string
          versions?: Json
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          song_key?: string | null
          tempo?: number | null
          title?: string
          updated_at?: string
          versions?: Json
        }
        Relationships: [
          {
            foreignKeyName: "church_songs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_user_roles: {
        Row: {
          assigned_by: string | null
          business_id: string
          created_at: string
          id: string
          role: string
          user_id: string
        }
        Insert: {
          assigned_by?: string | null
          business_id: string
          created_at?: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          business_id?: string
          created_at?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "church_user_roles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      church_visitors: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          first_visit_date: string | null
          follow_up_status: string
          id: string
          invited_by: string | null
          person_id: string
          updated_at: string
          visitor_number: string
          year_first_visited: number | null
        }
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          first_visit_date?: string | null
          follow_up_status?: string
          id?: string
          invited_by?: string | null
          person_id: string
          updated_at?: string
          visitor_number: string
          year_first_visited?: number | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          first_visit_date?: string | null
          follow_up_status?: string
          id?: string
          invited_by?: string | null
          person_id?: string
          updated_at?: string
          visitor_number?: string
          year_first_visited?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "church_visitors_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "church_visitors_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "church_people"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_activity: {
        Row: {
          activity_date: string
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          problems: string | null
          project_id: string
          updated_at: string
          work_done: string
        }
        Insert: {
          activity_date?: string
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          problems?: string | null
          project_id: string
          updated_at?: string
          work_done: string
        }
        Update: {
          activity_date?: string
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          problems?: string | null
          project_id?: string
          updated_at?: string
          work_done?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_activity_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_activity_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_attendance: {
        Row: {
          arrival_time: string | null
          business_id: string
          created_at: string
          created_by: string | null
          departure_time: string | null
          hours_worked: number
          id: string
          labor_cost: number
          note: string | null
          project_id: string
          status: Database["public"]["Enums"]["attendance_status"]
          updated_at: string
          work_date: string
          worker_id: string
        }
        Insert: {
          arrival_time?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          departure_time?: string | null
          hours_worked?: number
          id?: string
          labor_cost?: number
          note?: string | null
          project_id: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
          work_date?: string
          worker_id: string
        }
        Update: {
          arrival_time?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          departure_time?: string | null
          hours_worked?: number
          id?: string
          labor_cost?: number
          note?: string | null
          project_id?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
          work_date?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_attendance_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_attendance_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_attendance_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "construction_workers"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_evidence: {
        Row: {
          business_id: string
          caption: string | null
          created_at: string
          created_by: string | null
          file_url: string | null
          id: string
          kind: string
          linked_id: string | null
          linked_type: string | null
          project_id: string
          stage_id: string | null
          taken_on: string
          updated_at: string
        }
        Insert: {
          business_id: string
          caption?: string | null
          created_at?: string
          created_by?: string | null
          file_url?: string | null
          id?: string
          kind?: string
          linked_id?: string | null
          linked_type?: string | null
          project_id: string
          stage_id?: string | null
          taken_on?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          caption?: string | null
          created_at?: string
          created_by?: string | null
          file_url?: string | null
          id?: string
          kind?: string
          linked_id?: string | null
          linked_type?: string | null
          project_id?: string
          stage_id?: string | null
          taken_on?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_evidence_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_evidence_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_evidence_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "construction_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_expenses: {
        Row: {
          amount: number
          business_id: string
          category: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          payee: string | null
          payment_account_id: string | null
          project_id: string
          receipt_url: string | null
          spent_on: string
          updated_at: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          category?: string
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          payee?: string | null
          payment_account_id?: string | null
          project_id: string
          receipt_url?: string | null
          spent_on?: string
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          payee?: string | null
          payment_account_id?: string | null
          project_id?: string
          receipt_url?: string | null
          spent_on?: string
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "construction_expenses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_expenses_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_expenses_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_material_usage: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          material_id: string
          note: string | null
          project_id: string
          quantity: number
          updated_at: string
          used_on: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          material_id: string
          note?: string | null
          project_id: string
          quantity: number
          updated_at?: string
          used_on?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          material_id?: string
          note?: string | null
          project_id?: string
          quantity?: number
          updated_at?: string
          used_on?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "construction_material_usage_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_material_usage_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "construction_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_material_usage_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_materials: {
        Row: {
          business_id: string
          created_at: string
          id: string
          min_qty: number
          name: string
          note: string | null
          project_id: string
          unit: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          min_qty?: number
          name: string
          note?: string | null
          project_id: string
          unit?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          min_qty?: number
          name?: string
          note?: string | null
          project_id?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_materials_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_materials_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_projects: {
        Row: {
          actual_end_date: string | null
          beneficiary: string | null
          budget: number
          business_id: string
          created_at: string
          created_by: string | null
          description: string | null
          expected_end_date: string | null
          id: string
          location: string | null
          name: string
          project_type: string | null
          responsible_name: string | null
          start_date: string | null
          status: Database["public"]["Enums"]["construction_status"]
          updated_at: string
        }
        Insert: {
          actual_end_date?: string | null
          beneficiary?: string | null
          budget?: number
          business_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          expected_end_date?: string | null
          id?: string
          location?: string | null
          name: string
          project_type?: string | null
          responsible_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["construction_status"]
          updated_at?: string
        }
        Update: {
          actual_end_date?: string | null
          beneficiary?: string | null
          budget?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          expected_end_date?: string | null
          id?: string
          location?: string | null
          name?: string
          project_type?: string | null
          responsible_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["construction_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_projects_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_purchases: {
        Row: {
          amount: number
          amount_paid: number
          business_id: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          material_id: string | null
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          payment_account_id: string | null
          project_id: string
          purchase_date: string
          quantity: number
          receipt_url: string | null
          supplier_id: string | null
          supplier_name: string | null
          unit: string | null
          unit_price: number
          updated_at: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount?: number
          amount_paid?: number
          business_id: string
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          material_id?: string | null
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          payment_account_id?: string | null
          project_id: string
          purchase_date?: string
          quantity?: number
          receipt_url?: string | null
          supplier_id?: string | null
          supplier_name?: string | null
          unit?: string | null
          unit_price?: number
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          amount_paid?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          material_id?: string | null
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          payment_account_id?: string | null
          project_id?: string
          purchase_date?: string
          quantity?: number
          receipt_url?: string | null
          supplier_id?: string | null
          supplier_name?: string | null
          unit?: string | null
          unit_price?: number
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "construction_purchases_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_purchases_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "construction_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_purchases_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_purchases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "construction_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_stages: {
        Row: {
          actual_end: string | null
          actual_start: string | null
          business_id: string
          created_at: string
          id: string
          name: string
          note: string | null
          planned_end: string | null
          planned_start: string | null
          progress_pct: number
          project_id: string
          sort_order: number
          updated_at: string
          weight: number
        }
        Insert: {
          actual_end?: string | null
          actual_start?: string | null
          business_id: string
          created_at?: string
          id?: string
          name: string
          note?: string | null
          planned_end?: string | null
          planned_start?: string | null
          progress_pct?: number
          project_id: string
          sort_order?: number
          updated_at?: string
          weight?: number
        }
        Update: {
          actual_end?: string | null
          actual_start?: string | null
          business_id?: string
          created_at?: string
          id?: string
          name?: string
          note?: string | null
          planned_end?: string | null
          planned_start?: string | null
          progress_pct?: number
          project_id?: string
          sort_order?: number
          updated_at?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "construction_stages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_stages_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_supplier_payments: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          paid_on: string
          payment_account_id: string | null
          purchase_id: string
          updated_at: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          purchase_id: string
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          purchase_id?: string
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "construction_supplier_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_supplier_payments_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_supplier_payments_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "construction_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_suppliers: {
        Row: {
          address: string | null
          business_id: string
          category: string | null
          contact_person: string | null
          created_at: string
          id: string
          name: string
          note: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_id: string
          category?: string | null
          contact_person?: string | null
          created_at?: string
          id?: string
          name: string
          note?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_id?: string
          category?: string | null
          contact_person?: string | null
          created_at?: string
          id?: string
          name?: string
          note?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_suppliers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      construction_workers: {
        Row: {
          business_id: string
          created_at: string
          daily_rate: number
          full_name: string
          id: string
          is_active: boolean
          job_role: string | null
          note: string | null
          phone: string | null
          project_id: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          daily_rate?: number
          full_name: string
          id?: string
          is_active?: boolean
          job_role?: string | null
          note?: string | null
          phone?: string | null
          project_id: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          daily_rate?: number
          full_name?: string
          id?: string
          is_active?: boolean
          job_role?: string | null
          note?: string | null
          phone?: string | null
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "construction_workers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "construction_workers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "construction_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      coop_member_documents: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          member_id: string
          note: string | null
          title: string
        }
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          member_id: string
          note?: string | null
          title: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          member_id?: string
          note?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "coop_member_documents_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coop_member_documents_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "coop_members"
            referencedColumns: ["id"]
          },
        ]
      }
      coop_members: {
        Row: {
          address: string | null
          business_id: string
          created_at: string
          created_by: string | null
          deactivated_at: string | null
          deactivation_reason: string | null
          full_name: string
          id: string
          member_number: string
          membership_date: string
          national_id: string | null
          notes: string | null
          phone: string | null
          role_label: string | null
          status: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          deactivated_at?: string | null
          deactivation_reason?: string | null
          full_name: string
          id?: string
          member_number: string
          membership_date?: string
          national_id?: string | null
          notes?: string | null
          phone?: string | null
          role_label?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          deactivated_at?: string | null
          deactivation_reason?: string | null
          full_name?: string
          id?: string
          member_number?: string
          membership_date?: string
          national_id?: string | null
          notes?: string | null
          phone?: string | null
          role_label?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coop_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_debts: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          customer_id: string
          due_date: string | null
          id: string
          remaining: number
          sale_id: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          customer_id: string
          due_date?: string | null
          id?: string
          remaining: number
          sale_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          customer_id?: string
          due_date?: string | null
          id?: string
          remaining?: number
          sale_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_debts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_debts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_debts_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_payments: {
        Row: {
          amount: number
          applied_to: Json
          business_id: string
          created_at: string
          customer_id: string
          id: string
          note: string | null
          payment_account_id: string | null
        }
        Insert: {
          amount: number
          applied_to?: Json
          business_id: string
          created_at?: string
          customer_id: string
          id?: string
          note?: string | null
          payment_account_id?: string | null
        }
        Update: {
          amount?: number
          applied_to?: Json
          business_id?: string
          created_at?: string
          customer_id?: string
          id?: string
          note?: string | null
          payment_account_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_payments_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          business_id: string
          created_at: string
          id: string
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_id: string
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_id?: string
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_reports: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          data: Json
          id: string
          note: string | null
          report_date: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          data?: Json
          id?: string
          note?: string | null
          report_date: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          data?: Json
          id?: string
          note?: string | null
          report_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_reports_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      day_closings: {
        Row: {
          business_id: string
          close_date: string
          created_at: string
          department_id: string | null
          id: string
          lines: Json
          note: string | null
          staff_id: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          close_date?: string
          created_at?: string
          department_id?: string | null
          id?: string
          lines?: Json
          note?: string | null
          staff_id?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          close_date?: string
          created_at?: string
          department_id?: string | null
          id?: string
          lines?: Json
          note?: string | null
          staff_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "day_closings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_closings_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      departments: {
        Row: {
          business_id: string
          created_at: string
          id: string
          is_active: boolean
          kind: Database["public"]["Enums"]["business_type"]
          name: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["business_type"]
          name: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["business_type"]
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "departments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          business_id: string
          created_at: string
          id: string
          is_custom: boolean
          name: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          is_custom?: boolean
          name: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          is_custom?: boolean
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_categories_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          business_id: string
          category: Database["public"]["Enums"]["expense_category"] | null
          category_name: string | null
          created_at: string
          department_id: string | null
          id: string
          note: string | null
          payment_account_id: string | null
          recurring_expense_id: string | null
          staff_id: string | null
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          category?: Database["public"]["Enums"]["expense_category"] | null
          category_name?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          note?: string | null
          payment_account_id?: string | null
          recurring_expense_id?: string | null
          staff_id?: string | null
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          category?: Database["public"]["Enums"]["expense_category"] | null
          category_name?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          note?: string | null
          payment_account_id?: string | null
          recurring_expense_id?: string | null
          staff_id?: string | null
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_recurring_expense_id_fkey"
            columns: ["recurring_expense_id"]
            isOneToOne: false
            referencedRelation: "recurring_expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      gl_accounts: {
        Row: {
          business_id: string
          code: string
          created_at: string
          id: string
          is_cash: boolean
          name: string
          payment_account_id: string | null
          type: Database["public"]["Enums"]["gl_account_type"]
          updated_at: string
        }
        Insert: {
          business_id: string
          code: string
          created_at?: string
          id?: string
          is_cash?: boolean
          name: string
          payment_account_id?: string | null
          type: Database["public"]["Enums"]["gl_account_type"]
          updated_at?: string
        }
        Update: {
          business_id?: string
          code?: string
          created_at?: string
          id?: string
          is_cash?: boolean
          name?: string
          payment_account_id?: string | null
          type?: Database["public"]["Enums"]["gl_account_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gl_accounts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gl_accounts_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ingredient_consumption: {
        Row: {
          business_id: string
          cost: number
          created_at: string
          id: string
          ingredient_name: string
          output_name: string | null
          product_id: string
          quantity: number
          recipe_id: string | null
          shortfall: number
          source: string
          source_id: string | null
          staff_id: string | null
          unit: string | null
        }
        Insert: {
          business_id: string
          cost?: number
          created_at?: string
          id?: string
          ingredient_name: string
          output_name?: string | null
          product_id: string
          quantity: number
          recipe_id?: string | null
          shortfall?: number
          source: string
          source_id?: string | null
          staff_id?: string | null
          unit?: string | null
        }
        Update: {
          business_id?: string
          cost?: number
          created_at?: string
          id?: string
          ingredient_name?: string
          output_name?: string | null
          product_id?: string
          quantity?: number
          recipe_id?: string | null
          shortfall?: number
          source?: string
          source_id?: string | null
          staff_id?: string | null
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ingredient_consumption_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingredient_consumption_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingredient_consumption_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      internal_transfers: {
        Row: {
          business_id: string
          created_at: string
          from_department_id: string | null
          id: string
          note: string | null
          product_id: string
          product_name: string
          quantity: number
          staff_id: string | null
          to_department_id: string | null
        }
        Insert: {
          business_id: string
          created_at?: string
          from_department_id?: string | null
          id?: string
          note?: string | null
          product_id: string
          product_name: string
          quantity: number
          staff_id?: string | null
          to_department_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          from_department_id?: string | null
          id?: string
          note?: string | null
          product_id?: string
          product_name?: string
          quantity?: number
          staff_id?: string | null
          to_department_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "internal_transfers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "internal_transfers_from_department_id_fkey"
            columns: ["from_department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "internal_transfers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "internal_transfers_to_department_id_fkey"
            columns: ["to_department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_purchase_items: {
        Row: {
          id: string
          line_total: number
          product_id: string
          product_name: string
          purchase_id: string
          quantity: number
          unit_cost: number
        }
        Insert: {
          id?: string
          line_total: number
          product_id: string
          product_name: string
          purchase_id: string
          quantity: number
          unit_cost: number
        }
        Update: {
          id?: string
          line_total?: number
          product_id?: string
          product_name?: string
          purchase_id?: string
          quantity?: number
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "inventory_purchase_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_purchase_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "inventory_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_purchases: {
        Row: {
          business_id: string
          created_at: string
          department_id: string | null
          id: string
          note: string | null
          payment_account_id: string | null
          payment_method: string
          purchase_date: string
          staff_id: string | null
          supplier: string | null
          total_cost: number
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          department_id?: string | null
          id?: string
          note?: string | null
          payment_account_id?: string | null
          payment_method?: string
          purchase_date?: string
          staff_id?: string | null
          supplier?: string | null
          total_cost?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          department_id?: string | null
          id?: string
          note?: string | null
          payment_account_id?: string | null
          payment_method?: string
          purchase_date?: string
          staff_id?: string | null
          supplier?: string | null
          total_cost?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_purchases_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_purchases_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_purchases_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_entries: {
        Row: {
          business_id: string
          created_at: string
          entry_date: string
          id: string
          memo: string
          reversed_at: string | null
          reversed_reason: string | null
          reverses_entry_id: string | null
          source_id: string | null
          source_type: string
        }
        Insert: {
          business_id: string
          created_at?: string
          entry_date: string
          id?: string
          memo: string
          reversed_at?: string | null
          reversed_reason?: string | null
          reverses_entry_id?: string | null
          source_id?: string | null
          source_type: string
        }
        Update: {
          business_id?: string
          created_at?: string
          entry_date?: string
          id?: string
          memo?: string
          reversed_at?: string | null
          reversed_reason?: string | null
          reverses_entry_id?: string | null
          source_id?: string | null
          source_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_entries_reverses_entry_id_fkey"
            columns: ["reverses_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_lines: {
        Row: {
          account_id: string
          business_id: string
          created_at: string
          credit: number
          debit: number
          entry_id: string
          id: string
          memo: string | null
        }
        Insert: {
          account_id: string
          business_id: string
          created_at?: string
          credit?: number
          debit?: number
          entry_id: string
          id?: string
          memo?: string | null
        }
        Update: {
          account_id?: string
          business_id?: string
          created_at?: string
          credit?: number
          debit?: number
          entry_id?: string
          id?: string
          memo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "journal_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "gl_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_lines_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_lines_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      money_transfers: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          from_account_id: string
          id: string
          note: string | null
          to_account_id: string
          transfer_date: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by?: string | null
          from_account_id: string
          id?: string
          note?: string | null
          to_account_id: string
          transfer_date?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          from_account_id?: string
          id?: string
          note?: string | null
          to_account_id?: string
          transfer_date?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "money_transfers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_transfers_from_account_id_fkey"
            columns: ["from_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_transfers_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_accounts: {
        Row: {
          activated_at: string | null
          business_id: string
          code_expires_at: string | null
          code_hash: string | null
          created_at: string
          created_by: string | null
          failed_attempts: number
          full_name: string
          id: string
          language: Database["public"]["Enums"]["language_code"]
          locked_until: string | null
          phone: string
          relationship: string | null
          status: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          activated_at?: string | null
          business_id: string
          code_expires_at?: string | null
          code_hash?: string | null
          created_at?: string
          created_by?: string | null
          failed_attempts?: number
          full_name: string
          id?: string
          language?: Database["public"]["Enums"]["language_code"]
          locked_until?: string | null
          phone: string
          relationship?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          activated_at?: string | null
          business_id?: string
          code_expires_at?: string | null
          code_hash?: string | null
          created_at?: string
          created_by?: string | null
          failed_attempts?: number
          full_name?: string
          id?: string
          language?: Database["public"]["Enums"]["language_code"]
          locked_until?: string | null
          phone?: string
          relationship?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parent_accounts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_code_events: {
        Row: {
          actor: string | null
          business_id: string
          created_at: string
          event: string
          id: string
          parent_id: string
        }
        Insert: {
          actor?: string | null
          business_id: string
          created_at?: string
          event: string
          id?: string
          parent_id: string
        }
        Update: {
          actor?: string | null
          business_id?: string
          created_at?: string
          event?: string
          id?: string
          parent_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_code_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_code_events_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parent_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_students: {
        Row: {
          business_id: string
          created_at: string
          parent_id: string
          student_id: string
        }
        Insert: {
          business_id: string
          created_at?: string
          parent_id: string
          student_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          parent_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_students_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_students_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parent_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_students_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_accounts: {
        Row: {
          account_number: string | null
          bank_name: string | null
          business_id: string
          created_at: string
          currency: string | null
          id: string
          is_active: boolean
          method: Database["public"]["Enums"]["payment_method"]
          name: string
          reference: string | null
          updated_at: string
        }
        Insert: {
          account_number?: string | null
          bank_name?: string | null
          business_id: string
          created_at?: string
          currency?: string | null
          id?: string
          is_active?: boolean
          method: Database["public"]["Enums"]["payment_method"]
          name: string
          reference?: string | null
          updated_at?: string
        }
        Update: {
          account_number?: string | null
          bank_name?: string | null
          business_id?: string
          created_at?: string
          currency?: string | null
          id?: string
          is_active?: boolean
          method?: Database["public"]["Enums"]["payment_method"]
          name?: string
          reference?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_accounts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_advance_applications: {
        Row: {
          advance_id: string
          amount: number
          business_id: string
          created_at: string
          id: string
          reversed_at: string | null
          run_id: string
        }
        Insert: {
          advance_id: string
          amount: number
          business_id: string
          created_at?: string
          id?: string
          reversed_at?: string | null
          run_id: string
        }
        Update: {
          advance_id?: string
          amount?: number
          business_id?: string
          created_at?: string
          id?: string
          reversed_at?: string | null
          run_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_advance_applications_advance_id_fkey"
            columns: ["advance_id"]
            isOneToOne: false
            referencedRelation: "staff_advances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_advance_applications_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_advance_applications_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_corrections: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          business_id: string
          changes: Json
          corrected_amount: number | null
          corrected_at: string
          corrected_by: string | null
          difference: number | null
          id: string
          new_run_id: string
          original_amount: number
          original_run_id: string
          original_was_paid: boolean
          reason: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          business_id: string
          changes?: Json
          corrected_amount?: number | null
          corrected_at?: string
          corrected_by?: string | null
          difference?: number | null
          id?: string
          new_run_id: string
          original_amount: number
          original_run_id: string
          original_was_paid?: boolean
          reason: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          business_id?: string
          changes?: Json
          corrected_amount?: number | null
          corrected_at?: string
          corrected_by?: string | null
          difference?: number | null
          id?: string
          new_run_id?: string
          original_amount?: number
          original_run_id?: string
          original_was_paid?: boolean
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_corrections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_corrections_new_run_id_fkey"
            columns: ["new_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_corrections_original_run_id_fkey"
            columns: ["original_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_lines: {
        Row: {
          adjustments: number
          advance_repayment: number
          allowances: number
          basic_salary: number
          business_id: string
          created_at: string
          deductions: number
          gross: number
          id: string
          net: number
          run_id: string
          staff_id: string
          updated_at: string
        }
        Insert: {
          adjustments?: number
          advance_repayment?: number
          allowances?: number
          basic_salary?: number
          business_id: string
          created_at?: string
          deductions?: number
          gross?: number
          id?: string
          net?: number
          run_id: string
          staff_id: string
          updated_at?: string
        }
        Update: {
          adjustments?: number
          advance_repayment?: number
          allowances?: number
          basic_salary?: number
          business_id?: string
          created_at?: string
          deductions?: number
          gross?: number
          id?: string
          net?: number
          run_id?: string
          staff_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_lines_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_lines_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_lines_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "school_staff"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_runs: {
        Row: {
          already_paid: number
          approved_at: string | null
          approved_by: string | null
          business_id: string
          corrected_at: string | null
          corrected_by: string | null
          corrected_reason: string | null
          corrects_run_id: string | null
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          paid_on: string | null
          payment_account_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          period_month: string
          status: string
          total_advances: number
          total_deductions: number
          total_gross: number
          total_net: number
          updated_at: string
        }
        Insert: {
          already_paid?: number
          approved_at?: string | null
          approved_by?: string | null
          business_id: string
          corrected_at?: string | null
          corrected_by?: string | null
          corrected_reason?: string | null
          corrects_run_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          paid_on?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          period_month: string
          status?: string
          total_advances?: number
          total_deductions?: number
          total_gross?: number
          total_net?: number
          updated_at?: string
        }
        Update: {
          already_paid?: number
          approved_at?: string | null
          approved_by?: string | null
          business_id?: string
          corrected_at?: string | null
          corrected_by?: string | null
          corrected_reason?: string | null
          corrects_run_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          paid_on?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          period_month?: string
          status?: string
          total_advances?: number
          total_deductions?: number
          total_gross?: number
          total_net?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_runs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_corrects_run_id_fkey"
            columns: ["corrects_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_runs_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      production_batches: {
        Row: {
          batch_date: string
          business_id: string
          created_at: string
          department_id: string | null
          id: string
          ingredient_cost: number
          label: string | null
          note: string | null
          planned_quantity: number
          produced_quantity: number
          recipe_id: string | null
          remaining_quantity: number
          sold_quantity: number
          staff_id: string | null
          status: Database["public"]["Enums"]["production_batch_status"]
          unit: string
          updated_at: string
          wasted_quantity: number
        }
        Insert: {
          batch_date?: string
          business_id: string
          created_at?: string
          department_id?: string | null
          id?: string
          ingredient_cost?: number
          label?: string | null
          note?: string | null
          planned_quantity?: number
          produced_quantity?: number
          recipe_id?: string | null
          remaining_quantity?: number
          sold_quantity?: number
          staff_id?: string | null
          status?: Database["public"]["Enums"]["production_batch_status"]
          unit?: string
          updated_at?: string
          wasted_quantity?: number
        }
        Update: {
          batch_date?: string
          business_id?: string
          created_at?: string
          department_id?: string | null
          id?: string
          ingredient_cost?: number
          label?: string | null
          note?: string | null
          planned_quantity?: number
          produced_quantity?: number
          recipe_id?: string | null
          remaining_quantity?: number
          sold_quantity?: number
          staff_id?: string | null
          status?: Database["public"]["Enums"]["production_batch_status"]
          unit?: string
          updated_at?: string
          wasted_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_batches_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_batches_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_batches_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      production_records: {
        Row: {
          business_id: string
          created_at: string
          department_id: string | null
          given_away: number
          id: string
          ingredient_cost: number
          note: string | null
          produced: number
          product_id: string
          product_name: string
          production_date: string
          recipe_id: string | null
          staff_id: string | null
          updated_at: string
          wasted: number
        }
        Insert: {
          business_id: string
          created_at?: string
          department_id?: string | null
          given_away?: number
          id?: string
          ingredient_cost?: number
          note?: string | null
          produced?: number
          product_id: string
          product_name: string
          production_date?: string
          recipe_id?: string | null
          staff_id?: string | null
          updated_at?: string
          wasted?: number
        }
        Update: {
          business_id?: string
          created_at?: string
          department_id?: string | null
          given_away?: number
          id?: string
          ingredient_cost?: number
          note?: string | null
          produced?: number
          product_id?: string
          product_name?: string
          production_date?: string
          recipe_id?: string | null
          staff_id?: string | null
          updated_at?: string
          wasted?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_records_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          business_id: string
          buying_price: number
          category_id: string | null
          created_at: string
          department_id: string | null
          id: string
          is_active: boolean
          min_stock_level: number
          name: string
          photo_url: string | null
          product_type: Database["public"]["Enums"]["product_type"]
          quantity: number
          selling_price: number
          unit: string
          updated_at: string
        }
        Insert: {
          business_id: string
          buying_price?: number
          category_id?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          min_stock_level?: number
          name: string
          photo_url?: string | null
          product_type?: Database["public"]["Enums"]["product_type"]
          quantity?: number
          selling_price?: number
          unit?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          buying_price?: number
          category_id?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          min_stock_level?: number
          name?: string
          photo_url?: string | null
          product_type?: Database["public"]["Enums"]["product_type"]
          quantity?: number
          selling_price?: number
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      recipe_ingredients: {
        Row: {
          business_id: string
          created_at: string
          id: string
          product_id: string
          quantity: number
          recipe_id: string
          unit: string | null
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          product_id: string
          quantity?: number
          recipe_id: string
          unit?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          recipe_id?: string
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recipe_ingredients_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_ingredients_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_ingredients_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      recipes: {
        Row: {
          business_id: string
          created_at: string
          department_id: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          output_product_id: string | null
          unit: string
          updated_at: string
          yield_quantity: number
        }
        Insert: {
          business_id: string
          created_at?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          output_product_id?: string | null
          unit?: string
          updated_at?: string
          yield_quantity?: number
        }
        Update: {
          business_id?: string
          created_at?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          output_product_id?: string | null
          unit?: string
          updated_at?: string
          yield_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "recipes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_output_product_id_fkey"
            columns: ["output_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_expense_accruals: {
        Row: {
          accrual_date: string
          amount: number
          business_id: string
          created_at: string
          id: string
          period_days: number
          recurring_id: string
        }
        Insert: {
          accrual_date: string
          amount: number
          business_id: string
          created_at?: string
          id?: string
          period_days: number
          recurring_id: string
        }
        Update: {
          accrual_date?: string
          amount?: number
          business_id?: string
          created_at?: string
          id?: string
          period_days?: number
          recurring_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_expense_accruals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_expense_accruals_recurring_id_fkey"
            columns: ["recurring_id"]
            isOneToOne: false
            referencedRelation: "recurring_expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_expenses: {
        Row: {
          amount: number
          business_id: string
          category_name: string | null
          created_at: string
          end_date: string | null
          id: string
          is_active: boolean
          name: string
          period: Database["public"]["Enums"]["recurrence_period"]
          start_date: string
          updated_at: string
        }
        Insert: {
          amount: number
          business_id: string
          category_name?: string | null
          created_at?: string
          end_date?: string | null
          id?: string
          is_active?: boolean
          name: string
          period?: Database["public"]["Enums"]["recurrence_period"]
          start_date?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          category_name?: string | null
          created_at?: string
          end_date?: string | null
          id?: string
          is_active?: boolean
          name?: string
          period?: Database["public"]["Enums"]["recurrence_period"]
          start_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_expenses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_sales: {
        Row: {
          batch_id: string | null
          business_id: string
          cost: number
          created_at: string
          customer_id: string | null
          department_id: string | null
          id: string
          is_credit: boolean
          item_name: string
          kind: Database["public"]["Enums"]["restaurant_sale_kind"]
          note: string | null
          override: boolean
          override_at: string | null
          override_by: string | null
          override_reason: string | null
          parent_sale_id: string | null
          payment_account_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          profit: number
          quantity: number
          recipe_id: string | null
          serving_size_id: string | null
          session_id: string | null
          sold_at: string
          staff_id: string | null
          total: number
          unit_price: number
          updated_at: string
          volume: number
          volume_unit: string | null
        }
        Insert: {
          batch_id?: string | null
          business_id: string
          cost?: number
          created_at?: string
          customer_id?: string | null
          department_id?: string | null
          id?: string
          is_credit?: boolean
          item_name: string
          kind?: Database["public"]["Enums"]["restaurant_sale_kind"]
          note?: string | null
          override?: boolean
          override_at?: string | null
          override_by?: string | null
          override_reason?: string | null
          parent_sale_id?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          profit?: number
          quantity?: number
          recipe_id?: string | null
          serving_size_id?: string | null
          session_id?: string | null
          sold_at?: string
          staff_id?: string | null
          total?: number
          unit_price?: number
          updated_at?: string
          volume?: number
          volume_unit?: string | null
        }
        Update: {
          batch_id?: string | null
          business_id?: string
          cost?: number
          created_at?: string
          customer_id?: string | null
          department_id?: string | null
          id?: string
          is_credit?: boolean
          item_name?: string
          kind?: Database["public"]["Enums"]["restaurant_sale_kind"]
          note?: string | null
          override?: boolean
          override_at?: string | null
          override_by?: string | null
          override_reason?: string | null
          parent_sale_id?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          profit?: number
          quantity?: number
          recipe_id?: string | null
          serving_size_id?: string | null
          session_id?: string | null
          sold_at?: string
          staff_id?: string | null
          total?: number
          unit_price?: number
          updated_at?: string
          volume?: number
          volume_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_sales_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "production_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_parent_sale_id_fkey"
            columns: ["parent_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_serving_size_id_fkey"
            columns: ["serving_size_id"]
            isOneToOne: false
            referencedRelation: "serving_sizes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_sales_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "buffet_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_batch_allocations: {
        Row: {
          batch_id: string
          business_id: string
          cost: number
          created_at: string
          id: string
          restaurant_sale_id: string
          volume_ml: number
        }
        Insert: {
          batch_id: string
          business_id: string
          cost?: number
          created_at?: string
          id?: string
          restaurant_sale_id: string
          volume_ml: number
        }
        Update: {
          batch_id?: string
          business_id?: string
          cost?: number
          created_at?: string
          id?: string
          restaurant_sale_id?: string
          volume_ml?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_batch_allocations_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "production_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_batch_allocations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_batch_allocations_restaurant_sale_id_fkey"
            columns: ["restaurant_sale_id"]
            isOneToOne: false
            referencedRelation: "restaurant_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_items: {
        Row: {
          buying_price_snapshot: number
          id: string
          line_profit: number
          line_total: number
          product_id: string
          product_name: string
          quantity: number
          sale_id: string
          unit_price: number
        }
        Insert: {
          buying_price_snapshot: number
          id?: string
          line_profit: number
          line_total: number
          product_id: string
          product_name: string
          quantity: number
          sale_id: string
          unit_price: number
        }
        Update: {
          buying_price_snapshot?: number
          id?: string
          line_profit?: number
          line_total?: number
          product_id?: string
          product_name?: string
          quantity?: number
          sale_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_lines: {
        Row: {
          business_id: string
          cost: number
          created_at: string
          department_id: string | null
          id: string
          item_name: string
          line_kind: string
          line_total: number
          product_id: string | null
          profit: number
          quantity: number
          recipe_id: string | null
          restaurant_sale_id: string | null
          sale_id: string | null
          serving_size_id: string | null
          session_item_id: string | null
          sold_at: string
          unit: string | null
          unit_price: number
          updated_at: string
        }
        Insert: {
          business_id: string
          cost?: number
          created_at?: string
          department_id?: string | null
          id?: string
          item_name: string
          line_kind: string
          line_total?: number
          product_id?: string | null
          profit?: number
          quantity?: number
          recipe_id?: string | null
          restaurant_sale_id?: string | null
          sale_id?: string | null
          serving_size_id?: string | null
          session_item_id?: string | null
          sold_at?: string
          unit?: string | null
          unit_price?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          cost?: number
          created_at?: string
          department_id?: string | null
          id?: string
          item_name?: string
          line_kind?: string
          line_total?: number
          product_id?: string | null
          profit?: number
          quantity?: number
          recipe_id?: string | null
          restaurant_sale_id?: string | null
          sale_id?: string | null
          serving_size_id?: string | null
          session_item_id?: string | null
          sold_at?: string
          unit?: string | null
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_lines_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_restaurant_sale_id_fkey"
            columns: ["restaurant_sale_id"]
            isOneToOne: false
            referencedRelation: "restaurant_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_serving_size_id_fkey"
            columns: ["serving_size_id"]
            isOneToOne: false
            referencedRelation: "serving_sizes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_lines_session_item_id_fkey"
            columns: ["session_item_id"]
            isOneToOne: false
            referencedRelation: "buffet_session_items"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          basket_total: number
          business_id: string
          created_at: string
          customer_id: string | null
          department_id: string | null
          id: string
          is_credit: boolean
          kind: string
          note: string | null
          payment_account_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          profit: number
          staff_id: string | null
          total: number
        }
        Insert: {
          basket_total?: number
          business_id: string
          created_at?: string
          customer_id?: string | null
          department_id?: string | null
          id?: string
          is_credit?: boolean
          kind?: string
          note?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          profit?: number
          staff_id?: string | null
          total?: number
        }
        Update: {
          basket_total?: number
          business_id?: string
          created_at?: string
          customer_id?: string | null
          department_id?: string | null
          id?: string
          is_credit?: boolean
          kind?: string
          note?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          profit?: number
          staff_id?: string | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      school_budgets: {
        Row: {
          business_id: string
          category_name: string
          created_at: string
          id: string
          note: string | null
          period_month: string
          planned_amount: number
          updated_at: string
        }
        Insert: {
          business_id: string
          category_name: string
          created_at?: string
          id?: string
          note?: string | null
          period_month: string
          planned_amount?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          category_name?: string
          created_at?: string
          id?: string
          note?: string | null
          period_month?: string
          planned_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_budgets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      school_purchase_payments: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          paid_on: string
          payment_account_id: string | null
          purchase_id: string
          updated_at: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          purchase_id: string
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          purchase_id?: string
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "school_purchase_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_purchase_payments_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_purchase_payments_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "school_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      school_purchases: {
        Row: {
          amount: number
          amount_paid: number
          business_id: string
          category_name: string | null
          created_at: string
          created_by: string | null
          description: string
          id: string
          note: string | null
          purchase_date: string
          supplier_id: string | null
          supplier_name: string | null
          updated_at: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          amount_paid?: number
          business_id: string
          category_name?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          note?: string | null
          purchase_date?: string
          supplier_id?: string | null
          supplier_name?: string | null
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          amount_paid?: number
          business_id?: string
          category_name?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          note?: string | null
          purchase_date?: string
          supplier_id?: string | null
          supplier_name?: string | null
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "school_purchases_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "school_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      school_staff: {
        Row: {
          account_number: string | null
          allowances: number
          bank_name: string | null
          basic_salary: number
          business_id: string
          created_at: string
          deductions: number
          department: string | null
          employment_type: string
          full_name: string
          id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          position: string | null
          staff_code: string | null
          start_date: string | null
          status: string
          updated_at: string
        }
        Insert: {
          account_number?: string | null
          allowances?: number
          bank_name?: string | null
          basic_salary?: number
          business_id: string
          created_at?: string
          deductions?: number
          department?: string | null
          employment_type?: string
          full_name: string
          id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          position?: string | null
          staff_code?: string | null
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          account_number?: string | null
          allowances?: number
          bank_name?: string | null
          basic_salary?: number
          business_id?: string
          created_at?: string
          deductions?: number
          department?: string | null
          employment_type?: string
          full_name?: string
          id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          position?: string | null
          staff_code?: string | null
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_staff_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      school_suppliers: {
        Row: {
          business_id: string
          created_at: string
          id: string
          name: string
          note: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          name: string
          note?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          name?: string
          note?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_suppliers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      serving_sizes: {
        Row: {
          business_id: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          portion_factor: number
          price: number
          recipe_id: string | null
          unit: string
          updated_at: string
          volume: number
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          portion_factor?: number
          price?: number
          recipe_id?: string | null
          unit?: string
          updated_at?: string
          volume?: number
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          portion_factor?: number
          price?: number
          recipe_id?: string | null
          unit?: string
          updated_at?: string
          volume?: number
        }
        Relationships: [
          {
            foreignKeyName: "serving_sizes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "serving_sizes_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_advances: {
        Row: {
          advance_date: string
          amount: number
          approved_at: string | null
          approved_by: string | null
          business_id: string
          created_at: string
          id: string
          installments: number
          monthly_repayment: number
          paid_on: string | null
          payment_account_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          reason: string | null
          repaid_amount: number
          repayment_method: string
          requested_by: string | null
          staff_id: string
          status: string
          updated_at: string
        }
        Insert: {
          advance_date?: string
          amount: number
          approved_at?: string | null
          approved_by?: string | null
          business_id: string
          created_at?: string
          id?: string
          installments?: number
          monthly_repayment?: number
          paid_on?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          reason?: string | null
          repaid_amount?: number
          repayment_method?: string
          requested_by?: string | null
          staff_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          advance_date?: string
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          business_id?: string
          created_at?: string
          id?: string
          installments?: number
          monthly_repayment?: number
          paid_on?: string | null
          payment_account_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          reason?: string | null
          repaid_amount?: number
          repayment_method?: string
          requested_by?: string | null
          staff_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_advances_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_advances_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_advances_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "school_staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_attendance: {
        Row: {
          business_id: string
          created_at: string
          id: string
          note: string | null
          recorded_by: string | null
          staff_id: string
          status: Database["public"]["Enums"]["attendance_status"]
          updated_at: string
          work_date: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          note?: string | null
          recorded_by?: string | null
          staff_id: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
          work_date?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          note?: string | null
          recorded_by?: string | null
          staff_id?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_attendance_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_attendance_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_profiles: {
        Row: {
          business_id: string
          created_at: string
          department_id: string | null
          full_name: string
          id: string
          is_active: boolean
          phone: string
          role: Database["public"]["Enums"]["staff_role"]
          updated_at: string
          user_id: string
        }
        Insert: {
          business_id: string
          created_at?: string
          department_id?: string | null
          full_name: string
          id?: string
          is_active?: boolean
          phone: string
          role?: Database["public"]["Enums"]["staff_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          department_id?: string | null
          full_name?: string
          id?: string
          is_active?: boolean
          phone?: string
          role?: Database["public"]["Enums"]["staff_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_profiles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_profiles_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_adjustments: {
        Row: {
          business_id: string
          created_at: string
          delta: number
          department_id: string | null
          id: string
          note: string | null
          product_id: string
          reason: Database["public"]["Enums"]["adjustment_reason"]
          staff_id: string | null
        }
        Insert: {
          business_id: string
          created_at?: string
          delta: number
          department_id?: string | null
          id?: string
          note?: string | null
          product_id: string
          reason: Database["public"]["Enums"]["adjustment_reason"]
          staff_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          delta?: number
          department_id?: string | null
          id?: string
          note?: string | null
          product_id?: string
          reason?: Database["public"]["Enums"]["adjustment_reason"]
          staff_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_adjustments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_adjustments_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_adjustments_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      student_fees: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          description: string
          due_date: string | null
          id: string
          kind: string
          note: string | null
          student_id: string
          term: string | null
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by?: string | null
          description: string
          due_date?: string | null
          id?: string
          kind?: string
          note?: string | null
          student_id: string
          term?: string | null
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          id?: string
          kind?: string
          note?: string | null
          student_id?: string
          term?: string | null
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_fees_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_payments: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          paid_on: string
          payment_account_id: string | null
          receipt_no: string | null
          student_id: string
          voided_at: string | null
          voided_by: string | null
          voided_reason: string | null
        }
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          receipt_no?: string | null
          student_id: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_on?: string
          payment_account_id?: string | null
          receipt_no?: string | null
          student_id?: string
          voided_at?: string | null
          voided_by?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_payments_payment_account_id_fkey"
            columns: ["payment_account_id"]
            isOneToOne: false
            referencedRelation: "payment_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_payments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          business_id: string
          class_name: string | null
          created_at: string
          department_id: string | null
          full_name: string
          guardian_name: string | null
          guardian_phone: string | null
          id: string
          note: string | null
          status: string
          student_code: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          class_name?: string | null
          created_at?: string
          department_id?: string | null
          full_name: string
          guardian_name?: string | null
          guardian_phone?: string | null
          id?: string
          note?: string | null
          status?: string
          student_code?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          class_name?: string | null
          created_at?: string
          department_id?: string | null
          full_name?: string
          guardian_name?: string | null
          guardian_phone?: string | null
          id?: string
          note?: string | null
          status?: string
          student_code?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_collections: {
        Row: {
          business_id: string
          collected_at: string
          id: string
          note: string | null
          overridden: boolean
          product_id: string
          quantity: number
          subscription_id: string
        }
        Insert: {
          business_id: string
          collected_at?: string
          id?: string
          note?: string | null
          overridden?: boolean
          product_id: string
          quantity: number
          subscription_id: string
        }
        Update: {
          business_id?: string
          collected_at?: string
          id?: string
          note?: string | null
          overridden?: boolean
          product_id?: string
          quantity?: number
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_collections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_collections_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_collections_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          business_id: string
          created_at: string
          customer_id: string
          daily_quantity: number
          id: string
          period_days: number
          prepaid_amount: number
          product_id: string
          remaining_amount: number
          start_date: string
          status: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          customer_id: string
          daily_quantity: number
          id?: string
          period_days?: number
          prepaid_amount: number
          product_id: string
          remaining_amount: number
          start_date?: string
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          customer_id?: string
          daily_quantity?: number
          id?: string
          period_days?: number
          prepaid_amount?: number
          product_id?: string
          remaining_amount?: number
          start_date?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      user_preferences: {
        Row: {
          created_at: string
          language: Database["public"]["Enums"]["language_code"]
          large_text: boolean
          reduced_motion: boolean
          theme_mode: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          language?: Database["public"]["Enums"]["language_code"]
          large_text?: boolean
          reduced_motion?: boolean
          theme_mode?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          language?: Database["public"]["Enums"]["language_code"]
          large_text?: boolean
          reduced_motion?: boolean
          theme_mode?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      admin_overview_stats: {
        Row: {
          active_businesses: number | null
          active_last_30d: number | null
          new_businesses_30d: number | null
          new_businesses_7d: number | null
          suspended_businesses: number | null
          total_businesses: number | null
          total_products: number | null
          total_revenue: number | null
          total_sales: number | null
          total_users: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      accrue_recurring_expenses: {
        Args: { p_through?: string }
        Returns: number
      }
      add_buffet_production: {
        Args: {
          p_countable?: boolean
          p_item_name?: string
          p_manual_unit_cost?: number
          p_note?: string
          p_product_id?: string
          p_quantity: number
          p_recipe_id?: string
          p_session_id: string
          p_unit: string
        }
        Returns: string
      }
      adjust_stock: {
        Args: {
          p_delta: number
          p_note?: string
          p_product_id: string
          p_reason: Database["public"]["Enums"]["adjustment_reason"]
        }
        Returns: string
      }
      asset_depreciation_to_date: {
        Args: { p_as_of?: string; p_asset_id: string }
        Returns: number
      }
      asset_months_elapsed: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      bank_account_balances: {
        Args: never
        Returns: {
          account_id: string
          balance: number
        }[]
      }
      bank_account_update: {
        Args: {
          _account: string
          _account_number: string
          _bank_name: string
          _currency: string
        }
        Returns: undefined
      }
      bank_rec_add_line: {
        Args: {
          _amount: number
          _bank_txn_id?: string
          _date: string
          _description: string
          _import_batch?: string
          _rec: string
          _reference: string
        }
        Returns: string
      }
      bank_rec_complete: {
        Args: { _accept_difference?: boolean; _notes?: string; _rec: string }
        Returns: undefined
      }
      bank_rec_correct: {
        Args: { _reason: string; _rec: string }
        Returns: string
      }
      bank_rec_delete_draft: { Args: { _rec: string }; Returns: undefined }
      bank_rec_delete_line: { Args: { _line: string }; Returns: undefined }
      bank_rec_import_lines: {
        Args: { _dry?: boolean; _lines: Json; _rec: string; _skip?: number[] }
        Returns: Json
      }
      bank_rec_mark_system: {
        Args: { _journal_line: string; _on: boolean; _rec: string }
        Returns: undefined
      }
      bank_rec_match: {
        Args: { _journal_line: string; _line: string }
        Returns: undefined
      }
      bank_rec_post_line: {
        Args: {
          _kind: string
          _line: string
          _note?: string
          _other_account?: string
        }
        Returns: undefined
      }
      bank_rec_set_line_status: {
        Args: { _line: string; _status: string }
        Returns: undefined
      }
      bank_rec_start: {
        Args: {
          _account: string
          _closing: number
          _end: string
          _opening: number
          _start: string
        }
        Returns: string
      }
      bank_rec_update_header: {
        Args: {
          _closing: number
          _notes: string
          _opening: number
          _rec: string
        }
        Returns: undefined
      }
      bank_rec_view: { Args: { _rec: string }; Returns: Json }
      business_day_state: { Args: { p_date?: string }; Returns: Json }
      church_convert_visitor: {
        Args: {
          p_membership_date?: string
          p_visitor_id: string
          p_year_joined?: number
        }
        Returns: string
      }
      church_display_name: { Args: never; Returns: string }
      church_find_duplicates: {
        Args: { p_full_name: string; p_phone?: string }
        Returns: {
          full_name: string
          match_reason: string
          person_id: string
          person_number: string
          phone: string
        }[]
      }
      church_get_person_notes: {
        Args: { p_person_id: string }
        Returns: string
      }
      church_register_baptism: {
        Args: {
          p_address?: string
          p_baptism_date: string
          p_full_name?: string
          p_location?: string
          p_minister?: string
          p_notes?: string
          p_person_id?: string
          p_phone?: string
        }
        Returns: string
      }
      church_register_member: {
        Args: {
          p_address?: string
          p_full_name: string
          p_membership_date?: string
          p_notes?: string
          p_person_id?: string
          p_phone?: string
          p_year_joined?: number
        }
        Returns: string
      }
      church_register_visitor: {
        Args: {
          p_address?: string
          p_first_visit_date?: string
          p_full_name: string
          p_invited_by?: string
          p_person_id?: string
          p_phone?: string
          p_year_first_visited?: number
        }
        Returns: string
      }
      church_report: { Args: { p_from: string; p_to: string }; Returns: Json }
      church_reports_catchup: { Args: never; Returns: Json }
      church_set_member_status: {
        Args: { p_member_id: string; p_status: string }
        Returns: undefined
      }
      church_set_role: {
        Args: { _grant: boolean; _role: string; _user: string }
        Returns: undefined
      }
      church_set_setlist_ready: {
        Args: { _ready: boolean; _service: string }
        Returns: undefined
      }
      church_update_baptism: {
        Args: {
          p_baptism_date: string
          p_baptism_id: string
          p_location?: string
          p_minister?: string
          p_notes?: string
        }
        Returns: undefined
      }
      church_update_member: {
        Args: {
          p_address?: string
          p_full_name: string
          p_membership_date?: string
          p_notes?: string
          p_person_id: string
          p_phone?: string
          p_year_joined?: number
        }
        Returns: undefined
      }
      church_update_visitor: {
        Args: {
          p_first_visit_date?: string
          p_follow_up_status?: string
          p_invited_by?: string
          p_visitor_id: string
          p_year_first_visited?: number
        }
        Returns: undefined
      }
      construction_cost_account: {
        Args: { p_business_id: string }
        Returns: string
      }
      construction_progress: { Args: { p_project_id: string }; Returns: number }
      construction_project_report: {
        Args: { p_project_id: string }
        Returns: Json
      }
      coop_add_member_document: {
        Args: { p_member_id: string; p_note?: string; p_title: string }
        Returns: string
      }
      coop_register_member: {
        Args: {
          p_address?: string
          p_full_name: string
          p_membership_date?: string
          p_national_id?: string
          p_notes?: string
          p_phone?: string
          p_role_label?: string
        }
        Returns: string
      }
      coop_set_member_status: {
        Args: { p_member_id: string; p_reason?: string; p_status: string }
        Returns: undefined
      }
      coop_update_member: {
        Args: {
          p_address?: string
          p_full_name: string
          p_member_id: string
          p_national_id?: string
          p_notes?: string
          p_phone?: string
          p_role_label?: string
        }
        Returns: undefined
      }
      correct_batch_adjustment: {
        Args: {
          p_actual_quantity: number
          p_adjustment_id: string
          p_note?: string
          p_reason: string
        }
        Returns: string
      }
      correct_buffet_reconciliation: {
        Args: {
          p_cost_adjustment?: number
          p_expenses_total?: number
          p_reason?: string
          p_revenue_adjustment?: number
          p_session_id: string
        }
        Returns: string
      }
      correct_buffet_waste: {
        Args: {
          p_actual_quantity: number
          p_event_id: string
          p_note?: string
          p_reason: string
        }
        Returns: string
      }
      correct_payroll: {
        Args: { p_lines?: Json; p_reason: string; p_run: string }
        Returns: string
      }
      create_buffet_session: {
        Args: {
          p_chef_id?: string
          p_department_id?: string
          p_name: string
          p_note?: string
          p_price_per_plate?: number
          p_session_date?: string
          p_shift?: string
        }
        Returns: string
      }
      create_payroll: { Args: { p_month: string }; Returns: string }
      current_actor_name: { Args: never; Returns: string }
      current_business_id: { Args: never; Returns: string }
      current_org_type: {
        Args: never
        Returns: Database["public"]["Enums"]["org_type"]
      }
      current_staff_role: {
        Args: never
        Returns: Database["public"]["Enums"]["staff_role"]
      }
      day_sales_activity: {
        Args: { p_date?: string }
        Returns: {
          amount: number
          department: string
          item_name: string
          payment_method: string
          quantity: number
          sold_at: string
          unit: string
        }[]
      }
      day_stock_position: {
        Args: { p_date?: string }
        Returns: {
          name: string
          product_id: string
          quantity: number
          unit: string
          value: number
        }[]
      }
      edit_buffet_plate: {
        Args: {
          p_amount: number
          p_note?: string
          p_payment_account_id?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
          p_reason: string
          p_sale_id: string
          p_selections: Json
        }
        Returns: string
      }
      edit_sale: {
        Args: {
          p_department_id?: string
          p_items: Json
          p_note?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
          p_reason: string
          p_sale_id: string
        }
        Returns: string
      }
      edit_universal_sale: {
        Args: {
          p_customer_id?: string
          p_note?: string
          p_payment_account_id?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
          p_reason: string
          p_sale_id: string
        }
        Returns: string
      }
      fin_balances: { Args: { p_asof: string; p_biz: string }; Returns: Json }
      fin_flows: {
        Args: { p_biz: string; p_from: string; p_to: string }
        Returns: Json
      }
      financial_health: {
        Args: { p_period?: string; p_ref?: string }
        Returns: Json
      }
      gl_account: {
        Args: {
          p_business_id: string
          p_code: string
          p_is_cash?: boolean
          p_name: string
          p_payment_account_id?: string
          p_type: Database["public"]["Enums"]["gl_account_type"]
        }
        Returns: string
      }
      gl_backfill: { Args: { p_business_id?: string }; Returns: number }
      gl_cash_account: {
        Args: {
          p_business_id: string
          p_is_credit: boolean
          p_method: string
          p_payment_account_id: string
        }
        Returns: string
      }
      gl_cash_flow: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          bucket: string
          inflow: number
          outflow: number
        }[]
      }
      gl_cash_position: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          accounts_total: number
          closing: number
          inflow: number
          opening: number
          outflow: number
        }[]
      }
      gl_ensure_accounts: {
        Args: { p_business_id: string }
        Returns: undefined
      }
      gl_journal: {
        Args: { p_from?: string; p_limit?: number; p_to?: string }
        Returns: {
          entry_date: string
          entry_id: string
          lines: Json
          memo: string
          source_type: string
          total: number
        }[]
      }
      gl_ledger: {
        Args: { p_account_id: string; p_from?: string; p_to?: string }
        Returns: {
          credit: number
          debit: number
          entry_date: string
          entry_id: string
          line_memo: string
          memo: string
          source_type: string
        }[]
      }
      gl_opening_position: {
        Args: never
        Returns: {
          account_id: string
          basis: string
          code: string
          existing_opening: number
          is_cash: boolean
          known_now: number
          movements: number
          name: string
          opening_date: string
          status: string
          suggested_opening: number
          type: Database["public"]["Enums"]["gl_account_type"]
        }[]
      }
      gl_owner_business_id: { Args: never; Returns: string }
      gl_post: {
        Args: {
          p_business_id: string
          p_date: string
          p_lines: Json
          p_memo: string
          p_source_id: string
          p_source_type: string
        }
        Returns: string
      }
      gl_post_asset: { Args: { p_id: string }; Returns: undefined }
      gl_post_asset_disposal: { Args: { p_id: string }; Returns: undefined }
      gl_post_customer_payment: { Args: { p_id: string }; Returns: undefined }
      gl_post_expense: { Args: { p_id: string }; Returns: undefined }
      gl_post_opening_balances: {
        Args: { p_lines: Json; p_note?: string }
        Returns: string
      }
      gl_post_purchase: { Args: { p_id: string }; Returns: undefined }
      gl_post_restaurant_sale: { Args: { p_id: string }; Returns: undefined }
      gl_post_sale: { Args: { p_sale_id: string }; Returns: undefined }
      gl_post_stock_adjustment: { Args: { p_id: string }; Returns: undefined }
      gl_reverse: {
        Args: {
          p_business_id: string
          p_memo: string
          p_reason: string
          p_source_id: string
          p_source_type: string
        }
        Returns: string
      }
      gl_trial_balance: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          account_id: string
          balance: number
          code: string
          credit: number
          debit: number
          is_cash: boolean
          name: string
          type: Database["public"]["Enums"]["gl_account_type"]
        }[]
      }
      has_church_role: { Args: { _role: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_manager: { Args: never; Returns: boolean }
      my_church_roles: { Args: never; Returns: string[] }
      parent_child_account: { Args: { _student_id: string }; Returns: Json }
      parent_complete_activation: {
        Args: { _parent_id: string; _user_id: string }
        Returns: undefined
      }
      parent_is_parent: { Args: never; Returns: boolean }
      parent_issue_code: {
        Args: { _parent_id: string; _valid_hours?: number }
        Returns: string
      }
      parent_login_result: {
        Args: { _ok: boolean; _phone: string }
        Returns: undefined
      }
      parent_login_state: {
        Args: { _phone: string }
        Returns: {
          locked: boolean
          user_id: string
        }[]
      }
      parent_my_children: {
        Args: never
        Returns: {
          balance: number
          class_name: string
          currency: string
          full_name: string
          school_name: string
          student_code: string
          student_id: string
        }[]
      }
      parent_reset_pin: {
        Args: { _parent_id: string; _valid_hours?: number }
        Returns: string
      }
      parent_revoke_code: { Args: { _parent_id: string }; Returns: undefined }
      parent_set_language: {
        Args: { _lang: Database["public"]["Enums"]["language_code"] }
        Returns: undefined
      }
      parent_verify_code: {
        Args: { _code: string; _phone: string }
        Returns: {
          existing_user: string
          parent_id: string
        }[]
      }
      pay_payroll: {
        Args: {
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_paid_on?: string
          p_payment_account_id?: string
          p_run: string
        }
        Returns: undefined
      }
      pay_staff_advance: {
        Args: {
          p_id: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_paid_on?: string
          p_payment_account_id?: string
        }
        Returns: undefined
      }
      payroll_refresh_totals: { Args: { p_run: string }; Returns: undefined }
      post_asset_depreciation: { Args: { p_as_of?: string }; Returns: number }
      produce_recipe: {
        Args: {
          p_department_id?: string
          p_note?: string
          p_quantity: number
          p_recipe_id: string
          p_wasted?: number
        }
        Returns: string
      }
      recipe_production_scale: {
        Args: {
          p_produced_quantity: number
          p_produced_unit: string
          p_yield_quantity: number
          p_yield_unit: string
        }
        Returns: number
      }
      reconcile_buffet_session: {
        Args: {
          p_expenses_total?: number
          p_items: Json
          p_note?: string
          p_session_id: string
        }
        Returns: string
      }
      record_asset_payment: {
        Args: {
          p_amount: number
          p_asset_id: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_paid_on?: string
          p_payment_account_id?: string
        }
        Returns: string
      }
      record_batch_adjustment: {
        Args: {
          p_batch_id: string
          p_note?: string
          p_quantity: number
          p_reason: Database["public"]["Enums"]["batch_adjustment_reason"]
        }
        Returns: string
      }
      record_beverage_batch: {
        Args: {
          p_department_id?: string
          p_label?: string
          p_note?: string
          p_produced: number
          p_recipe_id: string
          p_unit: string
        }
        Returns: string
      }
      record_beverage_cart: {
        Args: {
          p_customer_id?: string
          p_department_id?: string
          p_lines: Json
          p_note?: string
          p_override?: boolean
          p_override_reason?: string
          p_payment_account_id?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
        }
        Returns: string[]
      }
      record_buffet_plate: {
        Args: {
          p_amount: number
          p_customer_id?: string
          p_note?: string
          p_payment_account_id?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
          p_selections: Json
          p_session_id: string
        }
        Returns: string
      }
      record_buffet_waste: {
        Args: {
          p_note?: string
          p_quantity: number
          p_reason: string
          p_session_item_id: string
        }
        Returns: string
      }
      record_collection: {
        Args: {
          p_note?: string
          p_override?: boolean
          p_quantity?: number
          p_subscription_id: string
        }
        Returns: string
      }
      record_construction_attendance: {
        Args: {
          p_arrival?: string
          p_departure?: string
          p_note?: string
          p_status?: Database["public"]["Enums"]["attendance_status"]
          p_work_date?: string
          p_worker_id: string
        }
        Returns: string
      }
      record_construction_expense: {
        Args: {
          p_amount: number
          p_category?: string
          p_description: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_payee?: string
          p_payment_account_id?: string
          p_project_id: string
          p_receipt_url?: string
          p_spent_on?: string
        }
        Returns: string
      }
      record_construction_purchase: {
        Args: {
          p_amount_paid?: number
          p_description: string
          p_material_id?: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_payment_account_id?: string
          p_project_id: string
          p_purchase_date?: string
          p_quantity?: number
          p_receipt_url?: string
          p_supplier_id?: string
          p_unit?: string
          p_unit_price?: number
        }
        Returns: string
      }
      record_construction_supplier_payment: {
        Args: {
          p_amount: number
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_paid_on?: string
          p_payment_account_id?: string
          p_purchase_id: string
        }
        Returns: string
      }
      record_credit_sale: {
        Args: {
          p_customer_id: string
          p_department_id?: string
          p_due_date?: string
          p_items: Json
          p_note?: string
        }
        Returns: string
      }
      record_internal_transfer: {
        Args: {
          p_from_department_id?: string
          p_note?: string
          p_product_id: string
          p_quantity: number
          p_to_department_id?: string
        }
        Returns: string
      }
      record_inventory_purchase: {
        Args: {
          p_items: Json
          p_note?: string
          p_payment_account_id?: string
          p_payment_method?: string
          p_purchase_date?: string
          p_supplier?: string
        }
        Returns: string
      }
      record_money_transfer: {
        Args: {
          _amount: number
          _date?: string
          _from: string
          _note?: string
          _to: string
        }
        Returns: string
      }
      record_payment: {
        Args: {
          p_amount: number
          p_customer_id: string
          p_note?: string
          p_payment_account_id?: string
        }
        Returns: string
      }
      record_production: {
        Args: {
          p_date?: string
          p_department_id?: string
          p_given_away?: number
          p_note?: string
          p_produced: number
          p_product_id: string
          p_wasted?: number
        }
        Returns: string
      }
      record_sale: {
        Args: {
          p_department_id?: string
          p_items: Json
          p_note?: string
          p_payment_account_id?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
        }
        Returns: string
      }
      record_school_purchase: {
        Args: {
          p_amount: number
          p_amount_paid?: number
          p_category_name?: string
          p_description: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_payment_account_id?: string
          p_purchase_date?: string
          p_supplier_id?: string
          p_supplier_name?: string
        }
        Returns: string
      }
      record_school_supplier_payment: {
        Args: {
          p_amount: number
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_paid_on?: string
          p_payment_account_id?: string
          p_purchase_id: string
        }
        Returns: string
      }
      record_student_fee: {
        Args: {
          p_amount: number
          p_description: string
          p_due_date?: string
          p_kind?: string
          p_note?: string
          p_student_id: string
          p_term?: string
        }
        Returns: string
      }
      record_student_payment: {
        Args: {
          p_amount: number
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_paid_on?: string
          p_payment_account_id?: string
          p_receipt_no?: string
          p_student_id: string
        }
        Returns: string
      }
      record_universal_sale: {
        Args: {
          p_customer_id?: string
          p_department_id?: string
          p_due_date?: string
          p_lines: Json
          p_note?: string
          p_override?: boolean
          p_override_reason?: string
          p_payment_account_id?: string
          p_payment_method?: Database["public"]["Enums"]["payment_method"]
        }
        Returns: string
      }
      recurring_daily_amount: {
        Args: {
          p_amount: number
          p_day: string
          p_period: Database["public"]["Enums"]["recurrence_period"]
        }
        Returns: number
      }
      recurring_period_days: {
        Args: {
          p_day: string
          p_period: Database["public"]["Enums"]["recurrence_period"]
        }
        Returns: number
      }
      renew_subscription: {
        Args: {
          p_period_days?: number
          p_prepaid_amount: number
          p_subscription_id: string
        }
        Returns: undefined
      }
      repay_staff_advance_cash: {
        Args: {
          p_amount: number
          p_id: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_paid_on?: string
          p_payment_account_id?: string
        }
        Returns: undefined
      }
      set_advance_status: {
        Args: { p_id: string; p_status: string }
        Returns: undefined
      }
      set_buffet_status: {
        Args: { p_reason?: string; p_session_id: string; p_status: string }
        Returns: undefined
      }
      set_payroll_status: {
        Args: { p_run: string; p_status: string }
        Returns: undefined
      }
      staff_advance_outstanding: { Args: { p_staff: string }; Returns: number }
      staff_business_id: { Args: never; Returns: string }
      to_ml: { Args: { p_qty: number; p_unit: string }; Returns: number }
      to_ml_strict: { Args: { p_qty: number; p_unit: string }; Returns: number }
      unit_conversion_factor: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      unit_family: { Args: { p_unit: string }; Returns: string }
      unit_size: { Args: { p_unit: string }; Returns: number }
      void_transaction: {
        Args: { p_id: string; p_kind: string; p_reason: string }
        Returns: string
      }
      volume_factor_ml: { Args: { p_unit: string }; Returns: number }
      write_audit: {
        Args: {
          p_action: string
          p_after: Json
          p_before: Json
          p_business_id: string
          p_entity_id: string
          p_entity_type: string
          p_reason: string
        }
        Returns: undefined
      }
    }
    Enums: {
      activity_kind:
        | "sale"
        | "product_added"
        | "product_updated"
        | "stock_adjustment"
        | "expense"
        | "price_change"
        | "payment"
        | "collection"
        | "purchase"
        | "production"
        | "transfer"
        | "staff"
        | "day_close"
      adjustment_reason: "damaged" | "expired" | "stolen" | "recount" | "other"
      app_role: "admin" | "owner"
      asset_category:
        | "equipment"
        | "furniture"
        | "utensils"
        | "vehicle"
        | "electronics"
        | "building"
        | "other"
      attendance_status: "present" | "late" | "absent" | "leave"
      batch_adjustment_reason:
        | "spillage"
        | "spoilage"
        | "staff_consumption"
        | "incorrect_preparation"
        | "other_waste"
        | "manual"
      buffet_session_status:
        | "draft"
        | "open"
        | "closing"
        | "closed"
        | "reconciled"
      business_type:
        | "retail_shop"
        | "restaurant"
        | "bakery"
        | "canteen"
        | "pharmacy"
        | "grocery"
        | "hardware"
        | "salon"
        | "other"
        | "school"
        | "construction"
        | "church"
        | "cooperative"
      construction_status: "planning" | "active" | "on_hold" | "completed"
      country_code: "RW" | "BI"
      currency_code: "RWF" | "BIF"
      expense_category:
        | "rent"
        | "electricity"
        | "water"
        | "salaries"
        | "transport"
        | "other"
      gl_account_type: "asset" | "liability" | "equity" | "revenue" | "expense"
      language_code: "en" | "fr" | "rw" | "sw"
      org_type:
        | "business"
        | "school"
        | "construction"
        | "church"
        | "cooperative"
      payment_method: "cash" | "mtn_momo" | "airtel_money" | "bank" | "credit"
      product_type: "resale" | "ingredient" | "produced"
      production_batch_status:
        | "planned"
        | "in_progress"
        | "completed"
        | "cancelled"
      recurrence_period: "daily" | "weekly" | "monthly"
      restaurant_sale_kind: "buffet" | "a_la_carte"
      staff_role:
        | "owner"
        | "manager"
        | "cashier"
        | "bakery_staff"
        | "kitchen_staff"
        | "canteen_staff"
        | "general_staff"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      activity_kind: [
        "sale",
        "product_added",
        "product_updated",
        "stock_adjustment",
        "expense",
        "price_change",
        "payment",
        "collection",
        "purchase",
        "production",
        "transfer",
        "staff",
        "day_close",
      ],
      adjustment_reason: ["damaged", "expired", "stolen", "recount", "other"],
      app_role: ["admin", "owner"],
      asset_category: [
        "equipment",
        "furniture",
        "utensils",
        "vehicle",
        "electronics",
        "building",
        "other",
      ],
      attendance_status: ["present", "late", "absent", "leave"],
      batch_adjustment_reason: [
        "spillage",
        "spoilage",
        "staff_consumption",
        "incorrect_preparation",
        "other_waste",
        "manual",
      ],
      buffet_session_status: [
        "draft",
        "open",
        "closing",
        "closed",
        "reconciled",
      ],
      business_type: [
        "retail_shop",
        "restaurant",
        "bakery",
        "canteen",
        "pharmacy",
        "grocery",
        "hardware",
        "salon",
        "other",
        "school",
        "construction",
        "church",
        "cooperative",
      ],
      construction_status: ["planning", "active", "on_hold", "completed"],
      country_code: ["RW", "BI"],
      currency_code: ["RWF", "BIF"],
      expense_category: [
        "rent",
        "electricity",
        "water",
        "salaries",
        "transport",
        "other",
      ],
      gl_account_type: ["asset", "liability", "equity", "revenue", "expense"],
      language_code: ["en", "fr", "rw", "sw"],
      org_type: ["business", "school", "construction", "church", "cooperative"],
      payment_method: ["cash", "mtn_momo", "airtel_money", "bank", "credit"],
      product_type: ["resale", "ingredient", "produced"],
      production_batch_status: [
        "planned",
        "in_progress",
        "completed",
        "cancelled",
      ],
      recurrence_period: ["daily", "weekly", "monthly"],
      restaurant_sale_kind: ["buffet", "a_la_carte"],
      staff_role: [
        "owner",
        "manager",
        "cashier",
        "bakery_staff",
        "kitchen_staff",
        "canteen_staff",
        "general_staff",
      ],
    },
  },
} as const
