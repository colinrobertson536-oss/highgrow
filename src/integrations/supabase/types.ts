export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      activity_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          detail: string | null;
          id: string;
          lead_id: string | null;
          metadata: Json;
          org_id: string;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          detail?: string | null;
          id?: string;
          lead_id?: string | null;
          metadata?: Json;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          detail?: string | null;
          id?: string;
          lead_id?: string | null;
          metadata?: Json;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "activity_logs_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activity_logs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      app_user_connections: {
        Row: {
          account_email: string | null;
          connection_key_ciphertext: string;
          connector_id: string;
          created_at: string;
          id: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          account_email?: string | null;
          connection_key_ciphertext: string;
          connector_id: string;
          created_at?: string;
          id?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_email?: string | null;
          connection_key_ciphertext?: string;
          connector_id?: string;
          created_at?: string;
          id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      attachments: {
        Row: {
          created_at: string;
          created_by: string | null;
          file_name: string;
          file_size: number | null;
          file_type: string | null;
          id: string;
          lead_id: string;
          org_id: string;
          storage_path: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          file_name: string;
          file_size?: number | null;
          file_type?: string | null;
          id?: string;
          lead_id: string;
          org_id: string;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          file_name?: string;
          file_size?: number | null;
          file_type?: string | null;
          id?: string;
          lead_id?: string;
          org_id?: string;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attachments_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attachments_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      contacts: {
        Row: {
          created_at: string;
          created_by: string | null;
          email: string | null;
          id: string;
          is_demo: boolean;
          is_primary: boolean;
          lead_id: string | null;
          name: string;
          org_id: string;
          phone: string | null;
          role: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          email?: string | null;
          id?: string;
          is_demo?: boolean;
          is_primary?: boolean;
          lead_id?: string | null;
          name: string;
          org_id: string;
          phone?: string | null;
          role?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          email?: string | null;
          id?: string;
          is_demo?: boolean;
          is_primary?: boolean;
          lead_id?: string | null;
          name?: string;
          org_id?: string;
          phone?: string | null;
          role?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "contacts_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contacts_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      creator_interactions: {
        Row: {
          body: string | null;
          channel: string | null;
          collaborator_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          occurred_at: string;
          org_id: string;
          updated_at: string;
        };
        Insert: {
          body?: string | null;
          channel?: string | null;
          collaborator_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          occurred_at?: string;
          org_id: string;
          updated_at?: string;
        };
        Update: {
          body?: string | null;
          channel?: string | null;
          collaborator_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          occurred_at?: string;
          org_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "creator_interactions_collaborator_id_fkey";
            columns: ["collaborator_id"];
            isOneToOne: false;
            referencedRelation: "social_collaborators";
            referencedColumns: ["id"];
          },
        ];
      };
      affiliates: {
        Row: {
          commission_rate: number | null;
          created_at: string;
          created_by: string | null;
          description: string | null;
          discount_code: string | null;
          email: string | null;
          followers: number | null;
          handle: string | null;
          id: string;
          link_check: string;
          link_checked_at: string | null;
          name: string;
          org_id: string;
          platform: string | null;
          profile_url: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          commission_rate?: number | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          discount_code?: string | null;
          email?: string | null;
          followers?: number | null;
          handle?: string | null;
          id?: string;
          link_check?: string;
          link_checked_at?: string | null;
          name: string;
          org_id: string;
          platform?: string | null;
          profile_url: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          commission_rate?: number | null;
          description?: string | null;
          discount_code?: string | null;
          email?: string | null;
          followers?: number | null;
          handle?: string | null;
          link_check?: string;
          link_checked_at?: string | null;
          name?: string;
          platform?: string | null;
          profile_url?: string;
          status?: string;
        };
        Relationships: [];
      };
      discovered_creators: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          created_by: string | null;
          description: string | null;
          email: string | null;
          followers: string | null;
          handle: string | null;
          id: string;
          name: string;
          org_id: string;
          platform: string | null;
          profile_url: string | null;
          socials: Json;
          status: string;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          email?: string | null;
          followers?: string | null;
          handle?: string | null;
          id?: string;
          name: string;
          org_id: string;
          platform?: string | null;
          profile_url?: string | null;
          socials?: Json;
          status?: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          email?: string | null;
          followers?: string | null;
          handle?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          platform?: string | null;
          profile_url?: string | null;
          socials?: Json;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      email_events: {
        Row: {
          created_at: string;
          detail: string | null;
          event: string;
          id: string;
          identity_id: string | null;
          lead_id: string | null;
          occurred_at: string;
          org_id: string;
          provider_message_id: string | null;
          recipient: string;
        };
        Insert: {
          created_at?: string;
          detail?: string | null;
          event: string;
          id?: string;
          identity_id?: string | null;
          lead_id?: string | null;
          occurred_at?: string;
          org_id: string;
          provider_message_id?: string | null;
          recipient: string;
        };
        Update: {
          created_at?: string;
          detail?: string | null;
          event?: string;
          id?: string;
          identity_id?: string | null;
          lead_id?: string | null;
          occurred_at?: string;
          org_id?: string;
          provider_message_id?: string | null;
          recipient?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_events_identity_id_fkey";
            columns: ["identity_id"];
            isOneToOne: false;
            referencedRelation: "sending_identities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_events_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      email_provider_keys: {
        Row: {
          api_key_ciphertext: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          org_id: string;
          provider: string;
          region: string | null;
          updated_at: string;
        };
        Insert: {
          api_key_ciphertext: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          org_id: string;
          provider: string;
          region?: string | null;
          updated_at?: string;
        };
        Update: {
          api_key_ciphertext?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          org_id?: string;
          provider?: string;
          region?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_provider_keys_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      email_suppressions: {
        Row: {
          created_at: string;
          detail: string | null;
          email: string;
          id: string;
          lead_id: string | null;
          org_id: string;
          reason: string;
          unsubscribe_token: string | null;
        };
        Insert: {
          created_at?: string;
          detail?: string | null;
          email: string;
          id?: string;
          lead_id?: string | null;
          org_id: string;
          reason?: string;
          unsubscribe_token?: string | null;
        };
        Update: {
          created_at?: string;
          detail?: string | null;
          email?: string;
          id?: string;
          lead_id?: string | null;
          org_id?: string;
          reason?: string;
          unsubscribe_token?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "email_suppressions_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_suppressions_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      email_templates: {
        Row: {
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_demo: boolean;
          name: string;
          org_id: string;
          subject: string;
          updated_at: string;
        };
        Insert: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_demo?: boolean;
          name: string;
          org_id: string;
          subject?: string;
          updated_at?: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_demo?: boolean;
          name?: string;
          org_id?: string;
          subject?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_templates_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      leads: {
        Row: {
          address: string | null;
          business_name: string;
          business_type: Database["public"]["Enums"]["business_type"];
          buyer_name: string | null;
          city: string | null;
          created_at: string;
          created_by: string | null;
          custom_fields: Json;
          deleted_at: string | null;
          email: string | null;
          email_scanned_at: string | null;
          estimated_revenue: number;
          facebook: string | null;
          google_place_id: string | null;
          id: string;
          instagram: string | null;
          is_demo: boolean;
          last_contact_at: string | null;
          latitude: number | null;
          license_number: string | null;
          linkedin: string | null;
          logo_url: string | null;
          longitude: number | null;
          manager_name: string | null;
          next_follow_up: string | null;
          notes: string | null;
          org_id: string;
          owner_name: string | null;
          phone: string | null;
          priority: Database["public"]["Enums"]["lead_priority"];
          products_sold: string | null;
          rating: number | null;
          review_count: number | null;
          source: string | null;
          state: string | null;
          status: Database["public"]["Enums"]["lead_status"];
          tags: string[];
          updated_at: string;
          website: string | null;
          zip: string | null;
        };
        Insert: {
          address?: string | null;
          business_name: string;
          business_type?: Database["public"]["Enums"]["business_type"];
          buyer_name?: string | null;
          city?: string | null;
          created_at?: string;
          created_by?: string | null;
          custom_fields?: Json;
          deleted_at?: string | null;
          email?: string | null;
          email_scanned_at?: string | null;
          estimated_revenue?: number;
          facebook?: string | null;
          google_place_id?: string | null;
          id?: string;
          instagram?: string | null;
          is_demo?: boolean;
          last_contact_at?: string | null;
          latitude?: number | null;
          license_number?: string | null;
          linkedin?: string | null;
          logo_url?: string | null;
          longitude?: number | null;
          manager_name?: string | null;
          next_follow_up?: string | null;
          notes?: string | null;
          org_id: string;
          owner_name?: string | null;
          phone?: string | null;
          priority?: Database["public"]["Enums"]["lead_priority"];
          products_sold?: string | null;
          rating?: number | null;
          review_count?: number | null;
          source?: string | null;
          state?: string | null;
          status?: Database["public"]["Enums"]["lead_status"];
          tags?: string[];
          updated_at?: string;
          website?: string | null;
          zip?: string | null;
        };
        Update: {
          address?: string | null;
          business_name?: string;
          business_type?: Database["public"]["Enums"]["business_type"];
          buyer_name?: string | null;
          city?: string | null;
          created_at?: string;
          created_by?: string | null;
          custom_fields?: Json;
          deleted_at?: string | null;
          email?: string | null;
          email_scanned_at?: string | null;
          estimated_revenue?: number;
          facebook?: string | null;
          google_place_id?: string | null;
          id?: string;
          instagram?: string | null;
          is_demo?: boolean;
          last_contact_at?: string | null;
          latitude?: number | null;
          license_number?: string | null;
          linkedin?: string | null;
          logo_url?: string | null;
          longitude?: number | null;
          manager_name?: string | null;
          next_follow_up?: string | null;
          notes?: string | null;
          org_id?: string;
          owner_name?: string | null;
          phone?: string | null;
          priority?: Database["public"]["Enums"]["lead_priority"];
          products_sold?: string | null;
          rating?: number | null;
          review_count?: number | null;
          source?: string | null;
          state?: string | null;
          status?: Database["public"]["Enums"]["lead_status"];
          tags?: string[];
          updated_at?: string;
          website?: string | null;
          zip?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "leads_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      notes: {
        Row: {
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_demo: boolean;
          is_pinned: boolean;
          lead_id: string;
          org_id: string;
          updated_at: string;
        };
        Insert: {
          body: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_demo?: boolean;
          is_pinned?: boolean;
          lead_id: string;
          org_id: string;
          updated_at?: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_demo?: boolean;
          is_pinned?: boolean;
          lead_id?: string;
          org_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notes_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notes_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_members: {
        Row: {
          created_at: string;
          id: string;
          org_id: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          org_id: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          org_id?: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_members_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          id: string;
          industry: Database["public"]["Enums"]["business_type"];
          name: string;
          slug: string | null;
          subscription_tier: Database["public"]["Enums"]["subscription_tier"];
          updated_at: string;
          usage_limits: Json;
        };
        Insert: {
          created_at?: string;
          id?: string;
          industry?: Database["public"]["Enums"]["business_type"];
          name: string;
          slug?: string | null;
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"];
          updated_at?: string;
          usage_limits?: Json;
        };
        Update: {
          created_at?: string;
          id?: string;
          industry?: Database["public"]["Enums"]["business_type"];
          name?: string;
          slug?: string | null;
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"];
          updated_at?: string;
          usage_limits?: Json;
        };
        Relationships: [];
      };
      pipeline_stages: {
        Row: {
          created_at: string;
          id: string;
          key: string;
          label: string;
          org_id: string;
          position: number;
        };
        Insert: {
          created_at?: string;
          id?: string;
          key: string;
          label: string;
          org_id: string;
          position?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          key?: string;
          label?: string;
          org_id?: string;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          email: string | null;
          full_name: string | null;
          id: string;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      send_guard: {
        Row: {
          cooldown_until: string | null;
          created_at: string;
          daily_cap: number;
          org_id: string;
          reason: string | null;
          updated_at: string;
          weekly_cap: number;
        };
        Insert: {
          cooldown_until?: string | null;
          created_at?: string;
          daily_cap?: number;
          org_id: string;
          reason?: string | null;
          updated_at?: string;
          weekly_cap?: number;
        };
        Update: {
          cooldown_until?: string | null;
          created_at?: string;
          daily_cap?: number;
          org_id?: string;
          reason?: string | null;
          updated_at?: string;
          weekly_cap?: number;
        };
        Relationships: [
          {
            foreignKeyName: "send_guard_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      sending_identities: {
        Row: {
          created_at: string;
          created_by: string | null;
          daily_cap: number;
          domain: string;
          from_email: string;
          from_name: string;
          id: string;
          is_active: boolean;
          org_id: string;
          provider: string;
          reply_to: string | null;
          updated_at: string;
          warmup_started_on: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          daily_cap?: number;
          domain: string;
          from_email: string;
          from_name?: string;
          id?: string;
          is_active?: boolean;
          org_id: string;
          provider?: string;
          reply_to?: string | null;
          updated_at?: string;
          warmup_started_on?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          daily_cap?: number;
          domain?: string;
          from_email?: string;
          from_name?: string;
          id?: string;
          is_active?: boolean;
          org_id?: string;
          provider?: string;
          reply_to?: string | null;
          updated_at?: string;
          warmup_started_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sending_identities_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      social_collaborators: {
        Row: {
          avatar_url: string | null;
          campaigns: string[];
          content_count: number;
          created_at: string;
          created_by: string | null;
          discord: string | null;
          email: string | null;
          follow_status: string;
          follower_count: number;
          id: string;
          instagram: string | null;
          interactions: number;
          last_interaction_at: string | null;
          name: string;
          notes: string | null;
          org_id: string;
          other_social: string | null;
          source: string;
          tiktok_account: string | null;
          tiktok_handle: string | null;
          tiktok_url: string | null;
          twitter: string | null;
          updated_at: string;
          website: string | null;
          youtube: string | null;
        };
        Insert: {
          avatar_url?: string | null;
          campaigns?: string[];
          content_count?: number;
          created_at?: string;
          created_by?: string | null;
          discord?: string | null;
          email?: string | null;
          follow_status?: string;
          follower_count?: number;
          id?: string;
          instagram?: string | null;
          interactions?: number;
          last_interaction_at?: string | null;
          name: string;
          notes?: string | null;
          org_id: string;
          other_social?: string | null;
          source?: string;
          tiktok_account?: string | null;
          tiktok_handle?: string | null;
          tiktok_url?: string | null;
          twitter?: string | null;
          updated_at?: string;
          website?: string | null;
          youtube?: string | null;
        };
        Update: {
          avatar_url?: string | null;
          campaigns?: string[];
          content_count?: number;
          created_at?: string;
          created_by?: string | null;
          discord?: string | null;
          email?: string | null;
          follow_status?: string;
          follower_count?: number;
          id?: string;
          instagram?: string | null;
          interactions?: number;
          last_interaction_at?: string | null;
          name?: string;
          notes?: string | null;
          org_id?: string;
          other_social?: string | null;
          source?: string;
          tiktok_account?: string | null;
          tiktok_handle?: string | null;
          tiktok_url?: string | null;
          twitter?: string | null;
          updated_at?: string;
          website?: string | null;
          youtube?: string | null;
        };
        Relationships: [];
      };
      tasks: {
        Row: {
          completed_at: string | null;
          created_at: string;
          created_by: string | null;
          due_date: string | null;
          id: string;
          is_demo: boolean;
          lead_id: string | null;
          notes: string | null;
          org_id: string;
          priority: Database["public"]["Enums"]["lead_priority"];
          reminder_at: string | null;
          status: Database["public"]["Enums"]["task_status"];
          task_type: Database["public"]["Enums"]["task_type"];
          title: string;
          updated_at: string;
        };
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          due_date?: string | null;
          id?: string;
          is_demo?: boolean;
          lead_id?: string | null;
          notes?: string | null;
          org_id: string;
          priority?: Database["public"]["Enums"]["lead_priority"];
          reminder_at?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          task_type?: Database["public"]["Enums"]["task_type"];
          title: string;
          updated_at?: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          due_date?: string | null;
          id?: string;
          is_demo?: boolean;
          lead_id?: string | null;
          notes?: string | null;
          org_id?: string;
          priority?: Database["public"]["Enums"]["lead_priority"];
          reminder_at?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          task_type?: Database["public"]["Enums"]["task_type"];
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      check_scorecard_token: { Args: { _token: string }; Returns: boolean };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      is_org_admin: {
        Args: { _org_id: string; _user_id: string };
        Returns: boolean;
      };
      is_org_member: {
        Args: { _org_id: string; _user_id: string };
        Returns: boolean;
      };
      seed_demo_leads: {
        Args: { _org_id: string; _user_id: string };
        Returns: undefined;
      };
      seed_org_defaults: {
        Args: { _org_id: string; _user_id: string };
        Returns: undefined;
      };
      show_limit: { Args: never; Returns: number };
      show_trgm: { Args: { "": string }; Returns: string[] };
    };
    Enums: {
      app_role: "admin" | "member";
      business_type:
        | "dispensary"
        | "smoke_shop"
        | "cultivator"
        | "processor"
        | "manufacturer"
        | "distributor"
        | "other";
      lead_priority: "low" | "medium" | "high";
      lead_status:
        | "new_lead"
        | "researching"
        | "contacted"
        | "waiting"
        | "interested"
        | "meeting_scheduled"
        | "sample_sent"
        | "negotiating"
        | "customer"
        | "closed_lost"
        | "ready_to_contact"
        | "replied"
        | "archived"
        | "bounced";
      org_role: "owner" | "admin" | "member";
      subscription_tier: "free" | "pro" | "business" | "enterprise";
      task_status: "open" | "completed" | "cancelled";
      task_type:
        "call" | "email" | "meeting" | "visit_store" | "send_sample" | "check_in" | "other";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "member"],
      business_type: [
        "dispensary",
        "smoke_shop",
        "cultivator",
        "processor",
        "manufacturer",
        "distributor",
        "other",
      ],
      lead_priority: ["low", "medium", "high"],
      lead_status: [
        "new_lead",
        "researching",
        "contacted",
        "waiting",
        "interested",
        "meeting_scheduled",
        "sample_sent",
        "negotiating",
        "customer",
        "closed_lost",
        "ready_to_contact",
        "replied",
        "archived",
        "bounced",
      ],
      org_role: ["owner", "admin", "member"],
      subscription_tier: ["free", "pro", "business", "enterprise"],
      task_status: ["open", "completed", "cancelled"],
      task_type: ["call", "email", "meeting", "visit_store", "send_sample", "check_in", "other"],
    },
  },
} as const;
