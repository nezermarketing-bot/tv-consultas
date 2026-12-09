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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: string
          metadata: NonNullable<Json>
          org_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: NonNullable<Json>
          org_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: NonNullable<Json>
          org_id?: string | null
        }
        Relationships: []
      }
      consultation_requests: {
        Row: {
          authorization_id: string | null
          autorizacao_enviada: boolean
          catalog_id: string
          completed_at: string | null
          cost_cents: number
          created_at: string
          created_by: string
          customer_id: string
          document_masked: string
          document_type: string
          environment: Database["public"]["Enums"]["provider_env"]
          finalidade: string
          finalidade_descricao: string | null
          http_status: number | null
          id: string
          idempotency_key: string
          last_polled_at: string | null
          org_id: string
          partner_account_id: string | null
          poll_deadline: string | null
          price_cents: number
          product_name: string
          product_slug: string
          provider: string
          provider_message: string | null
          provider_protocol: string | null
          provider_situacao: string | null
          reconsulta_of: string | null
          status: Database["public"]["Enums"]["consultation_status"]
          submitted_at: string | null
          updated_at: string
          wallet_id: string | null
        }
        ComputedFields: never
        Insert: {
          authorization_id?: string | null
          autorizacao_enviada?: boolean
          catalog_id: string
          completed_at?: string | null
          cost_cents?: number
          created_at?: string
          created_by: string
          customer_id: string
          document_masked: string
          document_type: string
          environment: Database["public"]["Enums"]["provider_env"]
          finalidade: string
          finalidade_descricao?: string | null
          http_status?: number | null
          id?: string
          idempotency_key: string
          last_polled_at?: string | null
          org_id: string
          partner_account_id?: string | null
          poll_deadline?: string | null
          price_cents: number
          product_name: string
          product_slug: string
          provider?: string
          provider_message?: string | null
          provider_protocol?: string | null
          provider_situacao?: string | null
          reconsulta_of?: string | null
          status?: Database["public"]["Enums"]["consultation_status"]
          submitted_at?: string | null
          updated_at?: string
          wallet_id?: string | null
        }
        Update: {
          authorization_id?: string | null
          autorizacao_enviada?: boolean
          catalog_id?: string
          completed_at?: string | null
          cost_cents?: number
          created_at?: string
          created_by?: string
          customer_id?: string
          document_masked?: string
          document_type?: string
          environment?: Database["public"]["Enums"]["provider_env"]
          finalidade?: string
          finalidade_descricao?: string | null
          http_status?: number | null
          id?: string
          idempotency_key?: string
          last_polled_at?: string | null
          org_id?: string
          partner_account_id?: string | null
          poll_deadline?: string | null
          price_cents?: number
          product_name?: string
          product_slug?: string
          provider?: string
          provider_message?: string | null
          provider_protocol?: string | null
          provider_situacao?: string | null
          reconsulta_of?: string | null
          status?: Database["public"]["Enums"]["consultation_status"]
          submitted_at?: string | null
          updated_at?: string
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consultation_requests_authorization_id_fkey"
            columns: ["authorization_id"]
            isOneToOne: false
            referencedRelation: "customer_authorizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "provider_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_reconsulta_of_fkey"
            columns: ["reconsulta_of"]
            isOneToOne: false
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_requests_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      consultation_results: {
        Row: {
          created_at: string
          diagnostico: Json | null
          id: string
          indicadores: NonNullable<Json>
          org_id: string
          partner_account_id: string | null
          request_id: string
          retention_until: string | null
          score: Json | null
          tabelas: NonNullable<Json>
          teste: boolean
          titular: string | null
          veredito: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          diagnostico?: Json | null
          id?: string
          indicadores?: NonNullable<Json>
          org_id: string
          partner_account_id?: string | null
          request_id: string
          retention_until?: string | null
          score?: Json | null
          tabelas?: NonNullable<Json>
          teste: boolean
          titular?: string | null
          veredito?: Json | null
        }
        Update: {
          created_at?: string
          diagnostico?: Json | null
          id?: string
          indicadores?: NonNullable<Json>
          org_id?: string
          partner_account_id?: string | null
          request_id?: string
          retention_until?: string | null
          score?: Json | null
          tabelas?: NonNullable<Json>
          teste?: boolean
          titular?: string | null
          veredito?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "consultation_results_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultation_results_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_authorizations: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          evidence: string
          expires_at: string | null
          granted_at: string
          id: string
          org_id: string
          purpose: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          evidence: string
          expires_at?: string | null
          granted_at?: string
          id?: string
          org_id: string
          purpose: string
          revoked_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          evidence?: string
          expires_at?: string | null
          granted_at?: string
          id?: string
          org_id?: string
          purpose?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_authorizations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_authorizations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_records: {
        Row: {
          created_at: string
          created_by: string | null
          document_canonical: string
          document_masked: string
          document_type: string
          email: string | null
          id: string
          is_sandbox: boolean
          name: string
          org_id: string
          partner_account_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          document_canonical: string
          document_masked: string
          document_type: string
          email?: string | null
          id?: string
          is_sandbox?: boolean
          name: string
          org_id: string
          partner_account_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_canonical?: string
          document_masked?: string
          document_type?: string
          email?: string | null
          id?: string
          is_sandbox?: boolean
          name?: string
          org_id?: string
          partner_account_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_records_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_records_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_settings: {
        Row: {
          active_environment: Database["public"]["Enums"]["provider_env"]
          id: string
          org_id: string
          production_enabled: boolean
          provider: string
          retention_days: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active_environment?: Database["public"]["Enums"]["provider_env"]
          id?: string
          org_id: string
          production_enabled?: boolean
          provider?: string
          retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active_environment?: Database["public"]["Enums"]["provider_env"]
          id?: string
          org_id?: string
          production_enabled?: boolean
          provider?: string
          retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integration_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          active: boolean
          created_at: string
          id: string
          org_id: string
          partner_account_id: string | null
          revoked_at: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          org_id: string
          partner_account_id?: string | null
          revoked_at?: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          org_id?: string
          partner_account_id?: string | null
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      org_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          org_id: string
          partner_account_id: string | null
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id: string
          partner_account_id?: string | null
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id?: string
          partner_account_id?: string | null
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "org_invites_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_invites_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      orgs: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
        }
        Relationships: []
      }
      partner_accounts: {
        Row: {
          active: boolean
          created_at: string
          document_canonical: string | null
          id: string
          name: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          document_canonical?: string | null
          id?: string
          name: string
          org_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          document_canonical?: string | null
          id?: string
          name?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_accounts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      private_reports: {
        Row: {
          created_at: string
          id: string
          org_id: string
          partner_account_id: string | null
          request_id: string
          sha256: string
          size_bytes: number
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          partner_account_id?: string | null
          request_id: string
          sha256: string
          size_bytes: number
          storage_path: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          partner_account_id?: string | null
          request_id?: string
          sha256?: string
          size_bytes?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "private_reports_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      product_prices: {
        Row: {
          approved_for_production: boolean
          catalog_id: string
          categoria: string | null
          id: string
          org_id: string
          partner_account_id: string | null
          sale_price_cents: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_for_production?: boolean
          catalog_id: string
          categoria?: string | null
          id?: string
          org_id: string
          partner_account_id?: string | null
          sale_price_cents: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_for_production?: boolean
          catalog_id?: string
          categoria?: string | null
          id?: string
          org_id?: string
          partner_account_id?: string | null
          sale_price_cents?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_prices_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "provider_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_prices_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_prices_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
        }
        Relationships: []
      }
      provider_catalog: {
        Row: {
          active: boolean
          categoria: string | null
          cost_cents: number
          descricao: string | null
          documentos: string[]
          environment: Database["public"]["Enums"]["provider_env"]
          id: string
          nome: string
          pede_autorizacao: boolean
          provider: string
          slug: string
          synced_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          categoria?: string | null
          cost_cents: number
          descricao?: string | null
          documentos?: string[]
          environment: Database["public"]["Enums"]["provider_env"]
          id?: string
          nome: string
          pede_autorizacao?: boolean
          provider: string
          slug: string
          synced_at?: string
        }
        Update: {
          active?: boolean
          categoria?: string | null
          cost_cents?: number
          descricao?: string | null
          documentos?: string[]
          environment?: Database["public"]["Enums"]["provider_env"]
          id?: string
          nome?: string
          pede_autorizacao?: boolean
          provider?: string
          slug?: string
          synced_at?: string
        }
        Relationships: []
      }
      reconciliation_cases: {
        Row: {
          candidate_protocols: NonNullable<Json>
          created_at: string
          id: string
          org_id: string
          reason: string
          request_id: string
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          candidate_protocols?: NonNullable<Json>
          created_at?: string
          id?: string
          org_id: string
          reason: string
          request_id: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          candidate_protocols?: NonNullable<Json>
          created_at?: string
          id?: string
          org_id?: string
          reason?: string
          request_id?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reconciliation_cases_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_accounts: {
        Row: {
          balance_cents: number
          created_at: string
          environment: Database["public"]["Enums"]["provider_env"]
          id: string
          is_fictitious: boolean
          org_id: string
          partner_account_id: string | null
          reserved_cents: number
        }
        ComputedFields: never
        Insert: {
          balance_cents?: number
          created_at?: string
          environment: Database["public"]["Enums"]["provider_env"]
          id?: string
          is_fictitious?: boolean
          org_id: string
          partner_account_id?: string | null
          reserved_cents?: number
        }
        Update: {
          balance_cents?: number
          created_at?: string
          environment?: Database["public"]["Enums"]["provider_env"]
          id?: string
          is_fictitious?: boolean
          org_id?: string
          partner_account_id?: string | null
          reserved_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "wallet_accounts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_accounts_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_ledger: {
        Row: {
          actor_id: string | null
          amount_cents: number
          balance_after: number
          created_at: string
          entry_type: string
          id: string
          note: string | null
          org_id: string
          request_id: string | null
          reserved_after: number
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents: number
          balance_after: number
          created_at?: string
          entry_type: string
          id?: string
          note?: string | null
          org_id: string
          request_id?: string | null
          reserved_after: number
          wallet_id: string
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          balance_after?: number
          created_at?: string
          entry_type?: string
          id?: string
          note?: string | null
          org_id?: string
          request_id?: string | null
          reserved_after?: number
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_ledger_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_ledger_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_reservations: {
        Row: {
          amount_cents: number
          closed_at: string | null
          created_at: string
          id: string
          request_id: string
          status: string
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          closed_at?: string | null
          created_at?: string
          id?: string
          request_id: string
          status?: string
          wallet_id: string
        }
        Update: {
          amount_cents?: number
          closed_at?: string | null
          created_at?: string
          id?: string
          request_id?: string
          status?: string
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_reservations_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_reservations_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallet_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      staff_org_ids: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] }
        Returns: string[]
      }
      user_org_roles: {
        Args: Record<PropertyKey, never>
        Returns: {
          org_id: string
          partner_account_id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      user_partner_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      wallet_close: {
        Args: { _action: string; _actor: string; _request_id: string }
        Returns: Json
      }
      wallet_credit_test: {
        Args: {
          _actor: string
          _amount: number
          _note: string
          _wallet_id: string
        }
        Returns: Json
      }
      wallet_reserve: {
        Args: { _actor: string; _request_id: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "financeiro" | "operador" | "parceiro"
      consultation_status:
        | "draft"
        | "reserved"
        | "submitted"
        | "processing"
        | "success"
        | "no_records"
        | "failed"
        | "ambiguous"
        | "reconciliation_required"
      provider_env: "test" | "production"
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
      app_role: ["admin", "financeiro", "operador", "parceiro"],
      consultation_status: [
        "draft",
        "reserved",
        "submitted",
        "processing",
        "success",
        "no_records",
        "failed",
        "ambiguous",
        "reconciliation_required",
      ],
      provider_env: ["test", "production"],
    },
  },
} as const
