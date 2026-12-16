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
      bundle_components: {
        Row: {
          cost_cents: number
          label: string
          protocol: string | null
          request_id: string
          result: Json | null
          slug: string
          status: string
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_cents: number
          label: string
          protocol?: string | null
          request_id: string
          result?: Json | null
          slug: string
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          cost_cents?: number
          label?: string
          protocol?: string | null
          request_id?: string
          result?: Json | null
          slug?: string
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bundle_components_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "consultation_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_presentations: {
        Row: {
          archived_at: string | null
          catalog_id: string
          category: string | null
          created_at: string
          deleted_at: string | null
          description: string | null
          display_name: string | null
          featured: boolean
          icon: string | null
          org_id: string
          sales_enabled: boolean
          sort_order: number | null
          updated_at: string
          updated_by: string | null
          visible_internal: boolean
          visible_partner: boolean
          visible_retail: boolean
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          catalog_id: string
          category?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          display_name?: string | null
          featured?: boolean
          icon?: string | null
          org_id: string
          sales_enabled?: boolean
          sort_order?: number | null
          updated_at?: string
          updated_by?: string | null
          visible_internal?: boolean
          visible_partner?: boolean
          visible_retail?: boolean
        }
        Update: {
          archived_at?: string | null
          catalog_id?: string
          category?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          display_name?: string | null
          featured?: boolean
          icon?: string | null
          org_id?: string
          sales_enabled?: boolean
          sort_order?: number | null
          updated_at?: string
          updated_by?: string | null
          visible_internal?: boolean
          visible_partner?: boolean
          visible_retail?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "catalog_presentations_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "provider_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_presentations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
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
      crm_partner_links: {
        Row: {
          created_at: string
          crm_partner_id: string
          crm_user_id: string
          local_user_id: string
          org_id: string
          partner_account_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          crm_partner_id: string
          crm_user_id: string
          local_user_id: string
          org_id: string
          partner_account_id: string
        }
        Update: {
          created_at?: string
          crm_partner_id?: string
          crm_user_id?: string
          local_user_id?: string
          org_id?: string
          partner_account_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_partner_links_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_partner_links_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: true
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_sso_consumed: {
        Row: {
          expires_at: string
          nonce: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          nonce: string
        }
        Update: {
          expires_at?: string
          nonce?: string
        }
        Relationships: []
      }
      crm_sso_sessions: {
        Row: {
          expires_at: string
          local_user_id: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          local_user_id: string
          session_id: string
        }
        Update: {
          expires_at?: string
          local_user_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_sso_sessions_local_user_id_fkey"
            columns: ["local_user_id"]
            isOneToOne: false
            referencedRelation: "crm_partner_links"
            referencedColumns: ["local_user_id"]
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
      retail_email_outbox: {
        Row: {
          attempts: number
          order_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          order_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          order_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "retail_email_outbox_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "retail_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      retail_order_components: {
        Row: {
          cost_cents: number
          label: string
          order_id: string
          protocol: string | null
          result: Json | null
          slug: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_cents: number
          label: string
          order_id: string
          protocol?: string | null
          result?: Json | null
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          cost_cents?: number
          label?: string
          order_id?: string
          protocol?: string | null
          result?: Json | null
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "retail_order_components_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "retail_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      retail_orders: {
        Row: {
          attempt: string
          catalog_id: string
          completed_at: string | null
          cost_cents: number
          created_at: string
          document_canonical: string
          document_masked: string
          email: string
          id: string
          org_id: string
          paid_at: string | null
          price_cents: number
          product_name: string
          product_slug: string
          result: Json | null
          retention_until: string | null
          status: string
          stripe_payment: string | null
          stripe_session: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt: string
          catalog_id: string
          completed_at?: string | null
          cost_cents: number
          created_at?: string
          document_canonical: string
          document_masked: string
          email: string
          id?: string
          org_id: string
          paid_at?: string | null
          price_cents: number
          product_name: string
          product_slug: string
          result?: Json | null
          retention_until?: string | null
          status?: string
          stripe_payment?: string | null
          stripe_session?: string | null
          user_id: string
        }
        Update: {
          attempt?: string
          catalog_id?: string
          completed_at?: string | null
          cost_cents?: number
          created_at?: string
          document_canonical?: string
          document_masked?: string
          email?: string
          id?: string
          org_id?: string
          paid_at?: string | null
          price_cents?: number
          product_name?: string
          product_slug?: string
          result?: Json | null
          retention_until?: string | null
          status?: string
          stripe_payment?: string | null
          stripe_session?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "retail_orders_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "provider_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retail_orders_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      retail_product_prices: {
        Row: {
          catalog_id: string
          enabled: boolean
          org_id: string
          price_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          catalog_id: string
          enabled?: boolean
          org_id: string
          price_cents: number
          updated_at?: string
        }
        Update: {
          catalog_id?: string
          enabled?: boolean
          org_id?: string
          price_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "retail_product_prices_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "provider_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retail_product_prices_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_cost_events: {
        Row: {
          channel: string
          created_at: string
          environment: Database["public"]["Enums"]["provider_env"]
          expected_cost_cents: number
          id: string
          org_id: string
          product_slug: string
          provider_protocol: string | null
          reference_id: string
          reference_type: string
          reported_cost_cents: number | null
          settlement_status: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          created_at?: string
          environment: Database["public"]["Enums"]["provider_env"]
          expected_cost_cents: number
          id?: string
          org_id: string
          product_slug: string
          provider_protocol?: string | null
          reference_id: string
          reference_type: string
          reported_cost_cents?: number | null
          settlement_status?: string
        }
        Update: {
          channel?: string
          created_at?: string
          environment?: Database["public"]["Enums"]["provider_env"]
          expected_cost_cents?: number
          id?: string
          org_id?: string
          product_slug?: string
          provider_protocol?: string | null
          reference_id?: string
          reference_type?: string
          reported_cost_cents?: number | null
          settlement_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_cost_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_controls: {
        Row: {
          kill_reason: string | null
          kill_switch: boolean
          org_id: string
          partner_enabled: boolean
          retail_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          kill_reason?: string | null
          kill_switch?: boolean
          org_id: string
          partner_enabled?: boolean
          retail_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          kill_reason?: string | null
          kill_switch?: boolean
          org_id?: string
          partner_enabled?: boolean
          retail_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_controls_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_gates: {
        Row: {
          confirmed: boolean
          confirmed_at: string | null
          confirmed_by: string | null
          evidence_ref: string | null
          gate: string
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confirmed?: boolean
          confirmed_at?: string | null
          confirmed_by?: string | null
          evidence_ref?: string | null
          gate: string
          org_id: string
          updated_at?: string
        }
        Update: {
          confirmed?: boolean
          confirmed_at?: string | null
          confirmed_by?: string | null
          evidence_ref?: string | null
          gate?: string
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_gates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_ledger: {
        Row: {
          actor_id: string | null
          amount_cents: number
          balance_after: number
          created_at: string
          deficit_after: number
          entry_type: string
          id: string
          org_id: string
          payment_id: string | null
          reserved_after: number
          stripe_event: string | null
          usage_id: string | null
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents: number
          balance_after: number
          created_at?: string
          deficit_after: number
          entry_type: string
          id?: string
          org_id: string
          payment_id?: string | null
          reserved_after: number
          stripe_event?: string | null
          usage_id?: string | null
          wallet_id: string
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          balance_after?: number
          created_at?: string
          deficit_after?: number
          entry_type?: string
          id?: string
          org_id?: string
          payment_id?: string | null
          reserved_after?: number
          stripe_event?: string | null
          usage_id?: string | null
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_ledger_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_ledger_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "tv_live_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_ledger_usage_id_fkey"
            columns: ["usage_id"]
            isOneToOne: false
            referencedRelation: "tv_live_usages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_ledger_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "tv_live_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_payments: {
        Row: {
          actor_id: string
          amount_cents: number
          attempt_key: string
          created_at: string
          environment: Database["public"]["Enums"]["provider_env"]
          id: string
          kind: string
          org_id: string
          paid_at: string | null
          partner_account_id: string | null
          reversed_cents: number
          status: string
          stripe_payment: string | null
          stripe_session: string | null
          wallet_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          amount_cents: number
          attempt_key: string
          created_at?: string
          environment?: Database["public"]["Enums"]["provider_env"]
          id?: string
          kind: string
          org_id: string
          paid_at?: string | null
          partner_account_id?: string | null
          reversed_cents?: number
          status?: string
          stripe_payment?: string | null
          stripe_session?: string | null
          wallet_id?: string | null
        }
        Update: {
          actor_id?: string
          amount_cents?: number
          attempt_key?: string
          created_at?: string
          environment?: Database["public"]["Enums"]["provider_env"]
          id?: string
          kind?: string
          org_id?: string
          paid_at?: string | null
          partner_account_id?: string | null
          reversed_cents?: number
          status?: string
          stripe_payment?: string | null
          stripe_session?: string | null
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_payments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_payments_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_payments_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "tv_live_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_products: {
        Row: {
          blocked_reason: string | null
          cost_cents: number | null
          homologated: boolean
          homologation_ref: string | null
          org_id: string
          partner_enabled: boolean
          partner_price_cents: number | null
          product_name: string
          retail_enabled: boolean
          retail_price_cents: number | null
          slug: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_reason?: string | null
          cost_cents?: number | null
          homologated?: boolean
          homologation_ref?: string | null
          org_id: string
          partner_enabled?: boolean
          partner_price_cents?: number | null
          product_name: string
          retail_enabled?: boolean
          retail_price_cents?: number | null
          slug: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          blocked_reason?: string | null
          cost_cents?: number | null
          homologated?: boolean
          homologation_ref?: string | null
          org_id?: string
          partner_enabled?: boolean
          partner_price_cents?: number | null
          product_name?: string
          retail_enabled?: boolean
          retail_price_cents?: number | null
          slug?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_products_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_retail_orders: {
        Row: {
          completed_at: string | null
          consent_at: string
          cost_cents: number
          created_at: string
          document_canonical: string | null
          document_masked: string
          email: string
          environment: Database["public"]["Enums"]["provider_env"]
          holder_verification_ref: string | null
          holder_verified_at: string | null
          holder_verified_by: string | null
          id: string
          legal_basis: string
          org_id: string
          payment_id: string
          price_cents: number
          product_name: string
          product_slug: string
          result: Json | null
          retention_until: string | null
          status: string
          terms_version: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          consent_at?: string
          cost_cents: number
          created_at?: string
          document_canonical?: string | null
          document_masked: string
          email: string
          environment?: Database["public"]["Enums"]["provider_env"]
          holder_verification_ref?: string | null
          holder_verified_at?: string | null
          holder_verified_by?: string | null
          id?: string
          legal_basis: string
          org_id: string
          payment_id: string
          price_cents: number
          product_name: string
          product_slug: string
          result?: Json | null
          retention_until?: string | null
          status?: string
          terms_version: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          consent_at?: string
          cost_cents?: number
          created_at?: string
          document_canonical?: string | null
          document_masked?: string
          email?: string
          environment?: Database["public"]["Enums"]["provider_env"]
          holder_verification_ref?: string | null
          holder_verified_at?: string | null
          holder_verified_by?: string | null
          id?: string
          legal_basis?: string
          org_id?: string
          payment_id?: string
          price_cents?: number
          product_name?: string
          product_slug?: string
          result?: Json | null
          retention_until?: string | null
          status?: string
          terms_version?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_retail_orders_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_retail_orders_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "tv_live_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_stripe_events: {
        Row: {
          event_id: string
          event_type: string
          outcome: string
          payment_id: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          event_type: string
          outcome: string
          payment_id: string
          received_at?: string
        }
        Update: {
          event_id?: string
          event_type?: string
          outcome?: string
          payment_id?: string
          received_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_stripe_events_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "tv_live_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_usages: {
        Row: {
          actor_id: string
          attempt_key: string
          closed_at: string | null
          cost_cents: number
          created_at: string
          id: string
          org_id: string
          partner_account_id: string
          price_cents: number
          slug: string
          status: string
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          attempt_key: string
          closed_at?: string | null
          cost_cents: number
          created_at?: string
          id?: string
          org_id: string
          partner_account_id: string
          price_cents: number
          slug: string
          status?: string
          wallet_id: string
        }
        Update: {
          actor_id?: string
          attempt_key?: string
          closed_at?: string | null
          cost_cents?: number
          created_at?: string
          id?: string
          org_id?: string
          partner_account_id?: string
          price_cents?: number
          slug?: string
          status?: string
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_usages_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_usages_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_usages_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "tv_live_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_live_wallets: {
        Row: {
          balance_cents: number
          created_at: string
          deficit_cents: number
          environment: Database["public"]["Enums"]["provider_env"]
          frozen_at: string | null
          frozen_reason: string | null
          id: string
          org_id: string
          partner_account_id: string
          reserved_cents: number
        }
        ComputedFields: never
        Insert: {
          balance_cents?: number
          created_at?: string
          deficit_cents?: number
          environment?: Database["public"]["Enums"]["provider_env"]
          frozen_at?: string | null
          frozen_reason?: string | null
          id?: string
          org_id: string
          partner_account_id: string
          reserved_cents?: number
        }
        Update: {
          balance_cents?: number
          created_at?: string
          deficit_cents?: number
          environment?: Database["public"]["Enums"]["provider_env"]
          frozen_at?: string | null
          frozen_reason?: string | null
          id?: string
          org_id?: string
          partner_account_id?: string
          reserved_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "tv_live_wallets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tv_live_wallets_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_real_pilot_components: {
        Row: {
          cost_cents: number
          order_id: string
          protocol: string | null
          result: Json | null
          slug: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_cents: number
          order_id: string
          protocol?: string | null
          result?: Json | null
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          cost_cents?: number
          order_id?: string
          protocol?: string | null
          result?: Json | null
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_real_pilot_components_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "tv_real_pilot_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      tv_real_pilot_orders: {
        Row: {
          actor_id: string
          attempt: string
          authorization_ref: string
          completed_at: string | null
          cost_cents: number
          created_at: string
          crm_actor_id: string | null
          document_canonical: string | null
          document_masked: string
          document_type: string
          id: string
          org_id: string
          retention_until: string | null
          slug: string
          status: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          attempt: string
          authorization_ref: string
          completed_at?: string | null
          cost_cents: number
          created_at?: string
          crm_actor_id?: string | null
          document_canonical?: string | null
          document_masked: string
          document_type: string
          id?: string
          org_id: string
          retention_until?: string | null
          slug: string
          status?: string
        }
        Update: {
          actor_id?: string
          attempt?: string
          authorization_ref?: string
          completed_at?: string | null
          cost_cents?: number
          created_at?: string
          crm_actor_id?: string | null
          document_canonical?: string | null
          document_masked?: string
          document_type?: string
          id?: string
          org_id?: string
          retention_until?: string | null
          slug?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "tv_real_pilot_orders_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_accounts: {
        Row: {
          balance_cents: number
          created_at: string
          environment: Database["public"]["Enums"]["provider_env"]
          frozen_at: string | null
          frozen_reason: string | null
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
          frozen_at?: string | null
          frozen_reason?: string | null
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
          frozen_at?: string | null
          frozen_reason?: string | null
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
          topup_id: string | null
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
          topup_id?: string | null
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
          topup_id?: string | null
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
            foreignKeyName: "wallet_ledger_topup_id_fkey"
            columns: ["topup_id"]
            isOneToOne: false
            referencedRelation: "wallet_topups"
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
      wallet_stripe_reversals: {
        Row: {
          created_at: string
          event_id: string
          kind: string
          payment_id: string
          topup_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          kind: string
          payment_id: string
          topup_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          kind?: string
          payment_id?: string
          topup_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_stripe_reversals_topup_id_fkey"
            columns: ["topup_id"]
            isOneToOne: false
            referencedRelation: "wallet_topups"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_topups: {
        Row: {
          actor_id: string
          amount_cents: number
          attempt_key: string
          created_at: string
          id: string
          org_id: string
          paid_at: string | null
          partner_account_id: string
          status: string
          stripe_payment: string | null
          stripe_session: string | null
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          amount_cents: number
          attempt_key: string
          created_at?: string
          id?: string
          org_id: string
          paid_at?: string | null
          partner_account_id: string
          status?: string
          stripe_payment?: string | null
          stripe_session?: string | null
          wallet_id: string
        }
        Update: {
          actor_id?: string
          amount_cents?: number
          attempt_key?: string
          created_at?: string
          id?: string
          org_id?: string
          paid_at?: string | null
          partner_account_id?: string
          status?: string
          stripe_payment?: string | null
          stripe_session?: string | null
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_topups_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_topups_partner_account_id_fkey"
            columns: ["partner_account_id"]
            isOneToOne: false
            referencedRelation: "partner_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_topups_wallet_id_fkey"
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
      tv_bundle_claim: { Args: { _id: string }; Returns: Json }
      tv_bundle_save: {
        Args: {
          _id: string
          _protocol: string
          _result: Json
          _slug: string
          _status: string
        }
        Returns: undefined
      }
      tv_catalog_is_admin: {
        Args: { _actor: string; _org: string }
        Returns: boolean
      }
      tv_catalog_presentation_apply: {
        Args: {
          _action: string
          _actor: string
          _catalog: string
          _org: string
          _patch: Json
        }
        Returns: Json
      }
      tv_catalog_reorder: {
        Args: { _actor: string; _ids: string[]; _org: string }
        Returns: number
      }
      tv_consult_finalize: {
        Args: {
          _actor: string
          _id: string
          _next: Database["public"]["Enums"]["consultation_status"]
          _patch: Json
          _result: Json
        }
        Returns: Json
      }
      tv_crm_sso_consume: {
        Args: { _expires: string; _nonce: string }
        Returns: boolean
      }
      tv_crm_sso_provision: {
        Args: {
          _crm_partner: string
          _crm_user: string
          _local_user: string
          _name: string
        }
        Returns: Json
      }
      tv_live_can_sell: {
        Args: { _channel: string; _org: string; _slug: string }
        Returns: boolean
      }
      tv_live_control_set: {
        Args: {
          _actor: string
          _kill: boolean
          _org: string
          _partner: boolean
          _reason: string
          _retail: boolean
        }
        Returns: Json
      }
      tv_live_gate_set: {
        Args: {
          _actor: string
          _confirmed: boolean
          _evidence: string
          _gate: string
          _org: string
        }
        Returns: Json
      }
      tv_live_gates_ok: { Args: { _org: string }; Returns: boolean }
      tv_live_pay_confirm: {
        Args: {
          _amount: number
          _event: string
          _id: string
          _payment: string
          _session: string
        }
        Returns: Json
      }
      tv_live_pay_expire: {
        Args: { _event: string; _id: string; _session: string }
        Returns: Json
      }
      tv_live_pay_link: {
        Args: { _id: string; _session: string }
        Returns: undefined
      }
      tv_live_pay_load: { Args: { _id: string }; Returns: Json }
      tv_live_pay_reverse: {
        Args: {
          _disputed: boolean
          _event: string
          _id: string
          _kind: string
          _payment: string
          _refunded_total: number
        }
        Returns: Json
      }
      tv_live_product_set: {
        Args: {
          _actor: string
          _cost: number
          _homologated: boolean
          _org: string
          _partner: boolean
          _partner_price: number
          _retail: boolean
          _retail_price: number
          _slug: string
        }
        Returns: Json
      }
      tv_live_readiness: { Args: { _org: string }; Returns: Json }
      tv_live_reserve: {
        Args: {
          _actor: string
          _attempt: string
          _org: string
          _partner: string
          _slug: string
        }
        Returns: Json
      }
      tv_live_retail_begin: {
        Args: {
          _attempt: string
          _document: string
          _email: string
          _legal: string
          _masked: string
          _price: number
          _slug: string
          _terms: string
          _user: string
        }
        Returns: Json
      }
      tv_live_retail_verify_holder: {
        Args: { _actor: string; _id: string; _org: string; _ref: string }
        Returns: undefined
      }
      tv_live_topup_begin: {
        Args: {
          _actor: string
          _amount: number
          _attempt: string
          _org: string
          _partner: string
        }
        Returns: Json
      }
      tv_live_usage_close: {
        Args: { _action: string; _id: string }
        Returns: Json
      }
      tv_office_begin_for_crm: {
        Args: {
          _actor: string
          _attempt: string
          _auth: string
          _cost: number
          _crm_actor: string
          _doc: string
          _items: Json
          _mask: string
          _org: string
          _slug: string
          _type: string
        }
        Returns: string
      }
      tv_office_review_exposure: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      tv_real_pilot_assert_admin: {
        Args: { _actor: string; _org: string }
        Returns: undefined
      }
      tv_real_pilot_begin: {
        Args: {
          _actor: string
          _attempt: string
          _auth: string
          _cost: number
          _doc: string
          _items: Json
          _mask: string
          _org: string
          _slug: string
          _type: string
        }
        Returns: string
      }
      tv_real_pilot_claim: {
        Args: { _actor: string; _id: string; _org: string }
        Returns: Json
      }
      tv_real_pilot_save: {
        Args: {
          _actor: string
          _id: string
          _org: string
          _protocol: string
          _result: Json
          _slug: string
          _status: string
        }
        Returns: undefined
      }
      tv_retail_begin: {
        Args: {
          _attempt: string
          _document: string
          _email: string
          _masked: string
          _price: number
          _slug: string
          _user: string
        }
        Returns: Json
      }
      tv_retail_claim: { Args: { _id: string }; Returns: Json }
      tv_retail_email_claim: { Args: { _id: string }; Returns: Json }
      tv_retail_email_finish: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      tv_retail_finish: {
        Args: { _id: string; _report: Json }
        Returns: undefined
      }
      tv_retail_link: {
        Args: { _id: string; _session: string }
        Returns: undefined
      }
      tv_retail_payment: {
        Args: {
          _action: string
          _amount: number
          _id: string
          _payment: string
          _session: string
        }
        Returns: undefined
      }
      tv_retail_reverse: {
        Args: { _id: string; _payment: string }
        Returns: undefined
      }
      tv_retail_save: {
        Args: {
          _id: string
          _protocol: string
          _result: Json
          _slug: string
          _status: string
        }
        Returns: undefined
      }
      tv_sales_channels_snapshot: { Args: { _org: string }; Returns: Json }
      tv_sync_five_bases: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      tv_topup_begin: {
        Args: {
          _actor: string
          _amount: number
          _attempt: string
          _org: string
          _partner: string
        }
        Returns: Json
      }
      tv_topup_confirm: {
        Args: {
          _amount: number
          _id: string
          _org: string
          _partner: string
          _payment: string
          _session: string
        }
        Returns: Json
      }
      tv_topup_expire: {
        Args: { _id: string; _session: string }
        Returns: Json
      }
      tv_topup_link: { Args: { _id: string; _session: string }; Returns: Json }
      tv_topup_list: { Args: { _org: string; _partner: string }; Returns: Json }
      tv_topup_load: { Args: { _id: string }; Returns: Json }
      tv_topup_reverse: {
        Args: { _event: string; _id: string; _kind: string; _payment: string }
        Returns: Json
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
