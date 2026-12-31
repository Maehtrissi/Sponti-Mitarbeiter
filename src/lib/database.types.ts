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
      course_reviews: {
        Row: {id:string;name:string;course:string;review:string;status:string;created_at:string;reply:string;replied_at:string|null;rating:number|null;course_id:string|null;provider_id:string|null;provider_name:string;subject:string;provider_reply:string;provider_replied_at:string|null}
        Insert: {id?:string;name:string;course:string;review:string;status?:string;created_at?:string;reply?:string;replied_at?:string|null}
        Update: {status?:string;reply?:string;provider_reply?:string;provider_replied_at?:string|null}
        Relationships: []
      }
      crm_prospects: {
        Row: { id: string; company: string; contact_name: string; email: string; phone: string; location: string; website: string; stage: string; next_contact: string | null; notes: string; course: string; category: string; source: string; assignee: string; no_ads: boolean; provider_id: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; company: string; contact_name?: string; email?: string; phone?: string; location?: string; website?: string; stage?: string; next_contact?: string | null; notes?: string; course?: string; category?: string; source?: string; assignee?: string; no_ads?: boolean; provider_id?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; company?: string; contact_name?: string; email?: string; phone?: string; location?: string; website?: string; stage?: string; next_contact?: string | null; notes?: string; course?: string; category?: string; source?: string; assignee?: string; no_ads?: boolean; provider_id?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      crm_prospect_log: {
        Row: { id: string; prospect_id: string; kind: string; body: string; happened_on: string; author: string; created_at: string }
        Insert: { prospect_id: string; kind: string; body?: string; happened_on?: string }
        Update: { body?: string }
        Relationships: []
      }
      homepage_featured_course: {
        Row: { id: number; course_id: string | null; updated_at: string }
        Insert: { id?: number; course_id?: string | null; updated_at?: string }
        Update: { id?: number; course_id?: string | null; updated_at?: string }
        Relationships: []
      }
      crm_provider_document_register: {
        Row: { id: string; provider_id: string; title: string; document_type: string; availability: string; progress: string; storage_location: string; responsible_person: string; prepared_by: string; notes: string; updated_at: string; created_at: string }
        Insert: { id?: string; provider_id: string; title: string; document_type?: string; availability?: string; progress?: string; storage_location?: string; responsible_person?: string; prepared_by?: string; notes?: string; updated_at?: string; created_at?: string }
        Update: { id?: string; provider_id?: string; title?: string; document_type?: string; availability?: string; progress?: string; storage_location?: string; responsible_person?: string; prepared_by?: string; notes?: string; updated_at?: string; created_at?: string }
        Relationships: []
      }
      guest_course_requests: {
        Row: { id: string; course_id: string; guest_name: string; guest_email: string; guest_phone: string; quantity: number; status: string; created_at: string }
        Insert: { id?: string; course_id: string; guest_name: string; guest_email: string; guest_phone?: string; quantity?: number; status?: string; created_at?: string }
        Update: { id?: string; course_id?: string; guest_name?: string; guest_email?: string; guest_phone?: string; quantity?: number; status?: string; created_at?: string }
        Relationships: []
      }
      course_waitlist: {
        Row: { id: string; course_id: string; guest_name: string; guest_email: string; guest_phone: string; quantity: number; status: string; offer_token: string | null; offered_at: string | null; offer_expires_at: string | null; held_quantity: number; leave_token: string; booking_id: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; course_id: string; guest_name: string; guest_email: string; guest_phone?: string; quantity: number; status?: string; offer_token?: string | null; offered_at?: string | null; offer_expires_at?: string | null; held_quantity?: number; leave_token?: string; booking_id?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; course_id?: string; guest_name?: string; guest_email?: string; guest_phone?: string; quantity?: number; status?: string; offer_token?: string | null; offered_at?: string | null; offer_expires_at?: string | null; held_quantity?: number; leave_token?: string; booking_id?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      homepage_news: {
        Row: {
          id: string
          title: string
          body: string
          label: string
          link_url: string
          status: string
          priority: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          title: string
          body?: string
          label?: string
          link_url?: string
          status?: string
          priority?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          body?: string
          label?: string
          link_url?: string
          status?: string
          priority?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      bookings: {
        Row: {
          course_id: string | null
          course_title: string
          created_at: string
          id: string
          price: number
          quantity: number
          starts_at: string
          status: string
          user_id: string
          venue: string
        }
        Insert: {
          course_id?: string | null
          course_title: string
          created_at?: string
          id?: string
          price?: number
          quantity?: number
          starts_at: string
          status?: string
          user_id: string
          venue?: string
        }
        Update: {
          course_id?: string | null
          course_title?: string
          created_at?: string
          id?: string
          price?: number
          quantity?: number
          starts_at?: string
          status?: string
          user_id?: string
          venue?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          archived_at: string | null
          cancelled_at: string | null
          booking_url: string
          payment_link: string
          category: string
          created_at: string
          description: string
          ends_at: string | null
          id: string
          price: number
          provider_id: string | null
          region: string
          seats: number
          starts_at: string
          status: string
          title: string
          venue: string
          similar_experiences: string
          help_info: string
          accessibility: string
          for_kids: boolean
          for_two: boolean
          additional_info: string
          cancellation_policy: string
          meeting_point: string
          ticket_type: string
          featured_rank: number | null
        }
        Insert: {
          archived_at?: string | null
          cancelled_at?: string | null
          booking_url?: string
          payment_link?: string
          category: string
          created_at?: string
          description?: string
          id?: string
          price?: number
          provider_id?: string | null
          region: string
          seats?: number
          starts_at: string
          status?: string
          title: string
          venue: string
        }
        Update: {
          archived_at?: string | null
          cancelled_at?: string | null
          booking_url?: string
          payment_link?: string
          category?: string
          created_at?: string
          description?: string
          id?: string
          price?: number
          provider_id?: string | null
          region?: string
          seats?: number
          starts_at?: string
          status?: string
          title?: string
          venue?: string
          similar_experiences?: string
          help_info?: string
          accessibility?: string
          for_kids?: boolean
          for_two?: boolean
          additional_info?: string
          cancellation_policy?: string
          meeting_point?: string
          ticket_type?: string
          featured_rank?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "courses_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "Kursanbieter"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_employees: {
        Row: {
          active: boolean
          user_id: string
        }
        Insert: {
          active?: boolean
          user_id: string
        }
        Update: {
          active?: boolean
          user_id?: string
        }
        Relationships: []
      }
      crm_notes: {
        Row: {
          author: string
          author_id: string
          body: string
          created_at: string
          customer_id: number | null
          id: string
          provider_id: string | null
        }
        Insert: {
          author?: string
          author_id?: string
          body: string
          created_at?: string
          customer_id?: number | null
          id?: string
          provider_id?: string | null
        }
        Update: {
          author?: string
          author_id?: string
          body?: string
          created_at?: string
          customer_id?: number | null
          id?: string
          provider_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_notes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "Kunden - Users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_notes_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "Kursanbieter"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_provider_documents: {
        Row: {
          created_at: string
          document_type: string
          file_name: string
          file_size: number
          id: string
          mime_type: string
          provider_id: string
          storage_path: string
          valid_until: string | null
        }
        Insert: {
          created_at?: string
          document_type: string
          file_name: string
          file_size: number
          id?: string
          mime_type: string
          provider_id: string
          storage_path: string
          valid_until?: string | null
        }
        Update: {
          created_at?: string
          document_type?: string
          file_name?: string
          file_size?: number
          id?: string
          mime_type?: string
          provider_id?: string
          storage_path?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_provider_documents_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "Kursanbieter"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_tasks: {
        Row: {
          created_at: string
          created_by: string
          customer_id: number | null
          done: boolean
          due_date: string
          id: string
          provider_id: string | null
          title: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          customer_id?: number | null
          done?: boolean
          due_date: string
          id?: string
          provider_id?: string | null
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string
          customer_id?: number | null
          done?: boolean
          due_date?: string
          id?: string
          provider_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_tasks_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "Kunden - Users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_tasks_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "Kursanbieter"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_preferences: {
        Row: {
          categories: string[]
          locality: string
          preferred_days: string[]
          preferred_times: string[]
          radius_km: number | null
          region: string
          user_id: string
        }
        Insert: {
          categories?: string[]
          locality?: string
          preferred_days?: string[]
          preferred_times?: string[]
          radius_km?: number | null
          region?: string
          user_id: string
        }
        Update: {
          categories?: string[]
          locality?: string
          preferred_days?: string[]
          preferred_times?: string[]
          radius_km?: number | null
          region?: string
          user_id?: string
        }
        Relationships: []
      }
      "Kunden - Users": {
        Row: {
          archived_at: string | null
          ContactChannel: string | null
          created_at: string
          crm_message: string
          crm_source: string
          crm_status: string
          Email: string | null
          id: number
          Interest: string | null
          member_user_id: string | null
          Name: string | null
          Phone: string | null
        }
        Insert: {
          archived_at?: string | null
          ContactChannel?: string | null
          created_at?: string
          crm_message?: string
          crm_source?: string
          crm_status?: string
          Email?: string | null
          id?: number
          Interest?: string | null
          member_user_id?: string | null
          Name?: string | null
          Phone?: string | null
        }
        Update: {
          archived_at?: string | null
          ContactChannel?: string | null
          created_at?: string
          crm_message?: string
          crm_source?: string
          crm_status?: string
          Email?: string | null
          id?: number
          Interest?: string | null
          member_user_id?: string | null
          Name?: string | null
          Phone?: string | null
        }
        Relationships: []
      }
      Kursanbieter: {
        Row: {
          agb_accepted: boolean | null
          agb_accepted_at: string | null
          agb_version: string | null
          archived_at: string | null
          category: string
          company: string
          contact: string
          created_at: string
          crm_source: string
          crm_status: string
          email: string
          id: string
          location: string
          message: string
          offer_type: string | null
          phone: string
          website_url: string
        }
        Insert: {
          agb_accepted?: boolean | null
          agb_accepted_at?: string | null
          agb_version?: string | null
          archived_at?: string | null
          category: string
          company: string
          contact: string
          created_at?: string
          crm_source?: string
          crm_status?: string
          email: string
          id?: string
          location?: string
          message?: string
          offer_type?: string | null
          phone?: string
          website_url?: string
        }
        Update: {
          agb_accepted?: boolean | null
          agb_accepted_at?: string | null
          agb_version?: string | null
          archived_at?: string | null
          category?: string
          company?: string
          contact?: string
          created_at?: string
          crm_source?: string
          crm_status?: string
          email?: string
          id?: string
          location?: string
          message?: string
          offer_type?: string | null
          phone?: string
          website_url?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      crm_log_prospect: { Args: { p_id: string; p_kind: string; p_body: string; p_happened_on: string; p_stage: string; p_next_contact: string | null }; Returns: undefined }
      crm_prospect_to_provider: { Args: { p_id: string; p_company: string; p_contact: string; p_email: string; p_phone: string; p_location: string; p_website: string; p_category: string; p_offer_type: string }; Returns: Json }
      crm_delete_archived_course: { Args: { p_course_id: string }; Returns: Json }
      crm_set_course_featured: { Args: { p_course_id: string; p_rank: number | null }; Returns: undefined }
      crm_delete_booking: { Args: { p_booking_id: string }; Returns: Json }
      crm_cancel_free_booking: { Args: { p_booking_id: string }; Returns: boolean }
      crm_cancel_booking_without_refund: { Args: { p_booking_id: string }; Returns: boolean }
      crm_auto_refund_status: { Args: never; Returns: { booking_id: string; reason: string; status: string; last_error: string | null; updated_at: string }[] }
      crm_email_log: {
        Args: { p_limit?: number }
        Returns: { source: string; kind: string; recipient: string | null; status: string; attempts: number; created_at: string; sent_at: string | null; last_error: string | null }[]
      }
      crm_provider_consents: {
        Args: never
        Returns: { provider_id: string; commission_consented_at: string | null; commission_policy_version: string | null; tariff_accepted_at: string | null; live_at: string | null; billing_status: string | null; billing_card_on_file: boolean | null; billing_active: boolean | null; stripe_customer_id: string | null; free_phase_ends_at: string | null; billing_paused_at: string | null; billing_cancel_at: string | null; billing_next_at: string | null }[]
      }
      crm_end_free_phase: { Args: { p_provider_id: string }; Returns: string }
      crm_set_provider_hidden: { Args: { p_provider_id: string; p_hidden: boolean }; Returns: string | null }
      crm_extend_free_phase: { Args: { p_provider_id: string }; Returns: string }
      crm_resume_free_phase: { Args: { p_provider_id: string }; Returns: undefined }
      crm_set_provider_tariff: { Args: { p_provider_id: string; p_accepted: boolean }; Returns: string | null }
      crm_account_deletion_requests: {
        Args: never
        Returns: {
          id: string
          user_id: string
          email: string
          kind: string
          reason: string
          status: string
          created_at: string
          resolved_at: string | null
          company: string
          upcoming_booked_courses: number
        }[]
      }
      crm_resolve_account_deletion: {
        Args: { p_id: string; p_status: string }
        Returns: boolean
      }
      crm_course_bookings: {
        Args: never
        Returns: {
          id: string
          course_id: string
          course_title: string
          guest_name: string
          guest_email: string
          guest_phone: string
          quantity: number
          total_chf: number
          booking_status: string
          payment_status: string
          created_at: string
          starts_at: string
          venue: string
        }[]
      }
      crm_is_employee: { Args: never; Returns: boolean }
      crm_profile_editor: { Args: { p_kind: string; p_contact_id: string; p_changes?: Json | null }; Returns: Json }
      customer_profile: { Args: { profile?: Json }; Returns: Json }
      save_course_preferences: { Args: { settings: Json }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
