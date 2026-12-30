import type { SupportReport } from "@/lib/support/types";
import type { OperationsDatabaseFunctions } from "@/lib/operations/types";
import type {
  AgentDatabaseFunctions,
  AgentDatabaseTables,
} from "@/lib/agent/database-types";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];
export const units = {
  kg: "Quilograma (kg)",
  g: "Grama (g)",
  l: "Litro (l)",
  un: "Unidade (un)",
  pct: "Pacote (pct)",
  cx: "Caixa (cx)",
} as const;
export type Unit = keyof typeof units;
export const movementKinds = {
  receipt: "Recebimento",
  dispatch: "Saída anterior",
  external_dispatch: "Saída externa",
  loss: "Perda / descarte",
  production_input: "Envio à produção",
  production_output: "Produção finalizada",
  preparation_input: "Enviado ao preparo",
  preparation_return: "Devolvido do preparo",
  preparation_output: "Balde preparado",
  note: "Registro histórico",
} as const;
export type MovementKind = keyof typeof movementKinds;
export const lotOperations = {
  preparation: "Enviar para preparação",
  external_dispatch: "Registrar saída externa",
  loss: "Registrar perda / descarte",
} as const;
export type LotOperation = keyof typeof lotOperations;

export function isFruitCategory(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return normalized === "frutas" || normalized === "frutas recebidas";
}

export const externalDestinations = {
  supplier_return: "Devolução ao fornecedor",
  donation: "Doação",
  internal_use: "Uso interno",
  other: "Outra saída",
} as const;
type BaseCatalog = {
  id: string;
  name: string;
  active: boolean;
  created_at: string;
};
export type Category = BaseCatalog;
export type Product = BaseCatalog & {
  category_id: string;
  requires_expiry: boolean;
  has_variants: boolean;
  frozen_shelf_life_days: number | null;
  frozen_shelf_life_months: number | null;
  default_purchase_unit: Unit | null;
};
export type Variant = BaseCatalog & {
  product_id: string | null;
  category_id: string | null;
  inherited_from_variant_id: string | null;
  sku: string;
  unit_weight_kg: number | null;
  is_default: boolean;
};
export type Supplier = BaseCatalog & {
  cnpj: string;
  phone: string;
  address: string;
  contact_name: string;
};
export type Customer = BaseCatalog & {
  document: string;
  phone: string;
  email: string;
  notes: string;
  updated_at: string;
};
export type FinancialAccount = BaseCatalog & {
  kind: "cash" | "bank" | "wallet";
  institution: string;
  pix_key: string;
  notes: string;
  created_by: string;
  updated_at: string;
};
export type PaymentMethod = BaseCatalog & {
  kind: "pix" | "cash" | "debit" | "credit" | "boleto" | "transfer" | "other";
  default_account_id: string | null;
  notes: string;
  updated_at: string;
};
export type Location = BaseCatalog & { description: string };
export type ProductInput = {
  id: string;
  product_id: string;
  variant_id: string | null;
  input_variant_id: string;
  quantity_per_unit: number;
  active: boolean;
  created_at: string;
  updated_at: string;
};
export type ProductInputDraft = {
  variant_id: string | null;
  input_variant_id: string;
  quantity_per_unit: number;
};
export type ProductionInputNeed = {
  productId: string;
  variantId: string | null;
  inputVariantId: string;
  inputName: string;
  quantityPerUnit: number;
  unit: Unit | null;
  available: number;
};
export type InventoryVariant = Variant & {
  product_id: string;
  product_name: string;
  requires_expiry: boolean;
  has_variants: boolean;
  product_active: boolean;
  category_name: string;
  category_active: boolean;
  search_text: string;
  default_purchase_unit: Unit | null;
};
export type Lot = {
  id: string;
  receipt_id: string | null;
  code: string;
  variant_id: string;
  location_id: string;
  supplier_id: string | null;
  production_run_id: string | null;
  supplier_lot: string;
  reference: string;
  received_at: string;
  manufactured_on: string | null;
  expires_on: string | null;
  expiry_source: "supplier" | "internal" | "not_applicable";
  unit: Unit;
  initial_quantity: number;
  initial_weight_kg: number | null;
  total_cost: number;
  unit_cost: number;
  quantity: number;
  inspection_notes: string;
  created_by: string;
  created_at: string;
};
export type Movement = {
  id: string;
  request_id: string;
  lot_id: string;
  kind: MovementKind;
  quantity: number;
  balance_after: number;
  reason: string;
  operated_at: string;
  created_by: string;
  actor_name: string;
  created_at: string;
};
export type AuditEvent = {
  id: string;
  entity: string;
  record_id: string;
  action: string;
  before_data: Json;
  after_data: Json;
  reason: string;
  created_by: string | null;
  actor_name: string;
  created_at: string;
  channel: "app" | "agent" | "whatsapp" | "voice";
  agent_run_id: string | null;
};
export type InventoryLot = Lot & {
  product_name: string;
  category_name: string;
  variant_name: string;
  sku: string;
  is_default: boolean;
  has_variants: boolean;
  location_name: string;
  supplier_name: string;
  origin: "supplier" | "production" | "preparation";
  preparation_batch_id: string | null;
  remaining_weight_kg: number | null;
  search_text: string;
  sealer_lot_code?: string | null;
  received_by_name?: string | null;
};
export type InventoryMovement = Movement & {
  lot_code: string;
  product_name: string;
  variant_name: string;
  sku: string;
  is_default: boolean;
  has_variants: boolean;
  unit: Unit;
  location_name: string;
  search_text: string;
  sealer_lot_code?: string | null;
};
export type Overview = {
  products_count: number;
  lots_count: number;
  expiring_count: number;
  expired_count: number;
};
export type ProductionStatus = "in_progress" | "completed";
export type ProductionRun = {
  id: string;
  request_id: string;
  completion_request_id: string | null;
  code: string;
  status: ProductionStatus;
  operational_status?:
    | "preparing"
    | "configured"
    | "in_progress"
    | "paused"
    | "awaiting_review"
    | "completed"
    | "cancelled";
  started_at: string;
  completed_at: string | null;
  output_lot_id: string | null;
  created_by: string;
  completed_by: string | null;
  created_at: string;
  workflow_version: 1;
  workflow_phase: number;
  workflow_step: number;
  workflow_data: Json;
  workflow_updated_at: string;
  sealer_lot_code?: string | null;
  manufactured_on?: string | null;
  expires_on?: string | null;
};
export type InventoryProductionRun = ProductionRun & {
  input_count: number;
  total_input_cost: number;
  input_summary: string;
  output_lot_code: string | null;
  output_quantity: number | null;
  output_unit: Unit | null;
  output_product_name: string | null;
  output_variant_name: string | null;
  output_is_default: boolean | null;
  output_location_name: string | null;
  sealer_lot_code: string | null;
  manufactured_on: string | null;
  expires_on: string | null;
};
export type ProductionInput = {
  id: string;
  production_run_id: string;
  source_lot_id: string;
  movement_id: string;
  quantity: number;
  unit: Unit;
  input_cost: number;
  created_at: string;
};
export type InventoryProductionInput = ProductionInput & {
  source_lot_code: string;
  product_name: string;
  variant_name: string;
  sku: string;
  is_default: boolean;
  source_location_name: string;
  source_sealer_lot_code?: string | null;
};
export type ActionState = {
  error?: string;
  success?: string;
  values?: Record<string, string>;
  catalogId?: string;
  catalogName?: string;
  catalogVariantId?: string;
  lotId?: string;
  receiptId?: string;
  dispatchId?: string;
  productionId?: string;
  successId?: string;
};
export type SearchParams = Record<string, string | string[] | undefined>;
export type CatalogEntity =
  | "products"
  | "variants"
  | "suppliers"
  | "customers"
  | "locations"
  | "categories"
  | "financial_accounts"
  | "payment_methods";
export type CatalogRecord = {
  id: string;
  name: string;
  active: boolean;
  [key: string]: Json | undefined;
};
export type CatalogOptions = {
  categories: Category[];
  products: Product[];
  variants: InventoryVariant[];
  suppliers: Supplier[];
  locations: Location[];
  productInputs: ProductInput[];
  accounts?: FinancialAccount[];
};
type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};
type View<Row> = { Row: Row; Relationships: [] };
export type Database = {
  public: {
    Tables: {
      support_reports: Table<SupportReport>;
      staff_members: Table<{
        user_id: string;
        display_name: string;
        role: "admin" | "manager" | "collaborator";
        active: boolean;
        created_at: string;
        onboarding_completed_at: string | null;
        department: string | null;
        job_title: string | null;
        onboarding_state: Json;
      }>;
      categories: Table<Category>;
      products: Table<Product>;
      item_variants: Table<Variant>;
      suppliers: Table<Supplier>;
      customers: Table<Customer>;
      financial_accounts: Table<FinancialAccount>;
      payment_methods: Table<PaymentMethod>;
      storage_locations: Table<Location>;
      product_inputs: Table<ProductInput>;
      finance_product_prices: Table<{
        variant_id: string;
        target_margin_pct: number | null;
        sale_price: number | null;
        updated_by: string;
        updated_at: string;
      }>;
      finance_cost_settings: Table<{
        id: boolean;
        labor_hourly_cost: number | null;
        monthly_salary: number | null;
        hours_per_month: number | null;
        minutes_per_pack: number | null;
        packs_per_hour: number | null;
        energy_hourly_cost: number | null;
        monthly_energy: number | null;
        monthly_fixed_costs: number | null;
        monthly_pack_volume: number | null;
        updated_by: string;
        updated_at: string;
      }>;
      receipts: Table<{
        id: string;
        request_id: string;
        supplier_id: string;
        reference: string;
        received_at: string;
        item_count: number;
        total_cost: number;
        created_by: string;
        created_at: string;
      }>;
      lots: Table<Lot>;
      stock_movements: Table<Movement>;
      merchandise_dispatches: Table<{
        id: string;
        request_id: string;
        customer_id: string | null;
        destination: string;
        dispatched_on: string;
        notes: string | null;
        paid: boolean;
        paid_on: string | null;
        due_on: string;
        payment_method: string | null;
        payment_notes: string | null;
        item_count: number;
        total_amount: number;
        created_by: string;
        created_at: string;
      }>;
      merchandise_dispatch_lines: Table<{
        id: string;
        dispatch_id: string;
        variant_id: string;
        quantity: number;
        unit: string;
        unit_price: number;
        amount: number;
        title_id: string | null;
      }>;
      merchandise_dispatch_allocations: Table<{
        id: string;
        dispatch_id: string;
        line_id: string;
        lot_id: string;
        quantity: number;
        movement_id: string;
      }>;
      production_runs: Table<ProductionRun>;
      production_inputs: Table<ProductionInput>;
      audit_events: Table<AuditEvent>;
      time_clock_settings: Table<{
        id: boolean;
        location_name: string;
        latitude: number | null;
        longitude: number | null;
        radius_meters: number;
        updated_at: string;
        updated_by: string | null;
      }>;
      time_clock_entries: Table<{
        id: string;
        staff_member_id: string;
        entry_type: "entrada" | "saida_intervalo" | "volta_intervalo" | "saida";
        recorded_at: string;
        latitude: number;
        longitude: number;
        accuracy_meters: number | null;
        distance_meters: number;
        within_radius: boolean;
        photo_url: string;
        notes: string | null;
        created_at: string;
      }>;
      staff_work_schedules: Table<{
        staff_member_id: string;
        weekday: number;
        works: boolean;
        start_time: string | null;
        end_time: string | null;
        break_minutes: number;
        updated_at: string;
        updated_by: string | null;
      }>;
    } & AgentDatabaseTables;
    Views: {
      inventory_variants: View<InventoryVariant>;
      inventory_lots: View<InventoryLot>;
      available_inventory_lots: View<InventoryLot>;
      inventory_movements: View<InventoryMovement>;
      inventory_production_runs: View<InventoryProductionRun>;
      inventory_production_inputs: View<InventoryProductionInput>;
    };
    Functions: OperationsDatabaseFunctions &
      AgentDatabaseFunctions & {
        record_staff_presence: {
          Args: Record<string, never>;
          Returns: undefined;
        };
        admin_staff_activity: {
          Args: { p_user_id: string; p_offset?: number };
          Returns: Json;
        };
        admin_staff_directory: { Args: Record<string, never>; Returns: Json };
        staff_invite_email_status: {
          Args: { p_email: string };
          Returns: Json;
        };
        save_own_onboarding_state: {
          Args: { p_state: Json };
          Returns: Json;
        };
        remove_staff_access: {
          Args: { p_user_id: string; p_first_name: string };
          Returns: undefined;
        };
        admin_set_production_pin: {
          Args: { p_user_id: string; p_pin: string };
          Returns: undefined;
        };
        admin_record_auth_change: {
          Args: { p_user_id: string; p_field: string };
          Returns: undefined;
        };
        inspect_staff_invite: {
          Args: { p_token_hash: string };
          Returns: boolean;
        };
        register_staff_invite: {
          Args: { p_user_id: string; p_token_hash: string };
          Returns: undefined;
        };
        accept_staff_invite: {
          Args: { p_user_id: string; p_token_hash: string };
          Returns: undefined;
        };
        complete_staff_invite: {
          Args: { p_user_id: string };
          Returns: undefined;
        };
        preparation_snapshot: { Args: Record<string, never>; Returns: Json };
        verify_preparation_pin: { Args: { p_pin: string }; Returns: Json };
        update_preparation_guide: {
          Args: { p_guide_id: string; p_steps: Json };
          Returns: Json;
        };
        preparation_command: {
          Args: {
            p_command_id: string;
            p_batch_id: string | null;
            p_kind: string;
            p_payload: Json;
          };
          Returns: Json;
        };
        production_terminal_snapshot: {
          Args: Record<string, never>;
          Returns: Json;
        };
        production_admin_snapshot: {
          Args: Record<string, never>;
          Returns: Json;
        };
        production_command: {
          Args: {
            p_command_id: string;
            p_run_id: string | null;
            p_expected_revision: number;
            p_kind: string;
            p_payload: Json;
          };
          Returns: Json;
        };
        production_admin_command: {
          Args: { p_command_id: string; p_kind: string; p_payload: Json };
          Returns: Json;
        };
        can_manage_inventory: { Args: Record<string, never>; Returns: boolean };
        can_read_inventory: { Args: Record<string, never>; Returns: boolean };
        update_own_display_name: {
          Args: { p_name: string };
          Returns: undefined;
        };
        inventory_attachment_for_read: {
          Args: { p_id: string };
          Returns: Json;
        };
        inventory_overview: {
          Args: Record<string, never>;
          Returns: Overview[];
        };
        save_catalog: {
          Args: {
            p_entity: CatalogEntity;
            p_id: string | null;
            p_values: Json;
            p_reason: string;
          };
          Returns: string;
        };
        save_product_inputs: {
          Args: {
            p_product_id: string;
            p_inputs: Json;
            p_reason: string;
          };
          Returns: undefined;
        };
        receive_lot: {
          Args: { p_request_id: string; p_data: Json };
          Returns: string;
        };
        receive_delivery: {
          Args: { p_request_id: string; p_data: Json };
          Returns: string;
        };
        receive_delivery_with_photos: {
          Args: { p_request_id: string; p_data: Json };
          Returns: string;
        };
        receive_delivery_with_photos_many: {
          Args: { p_request_id: string; p_data: Json };
          Returns: string;
        };
        dispatch_merchandise: {
          Args: {
            p_request_id: string;
            p_data: Json;
            p_customer_id?: string | null;
          };
          Returns: string;
        };
        production_board_snapshot: {
          Args: Record<string, never>;
          Returns: Json;
        };
        production_board_history: { Args: { p_lot_id: string }; Returns: Json };
        save_production_board_column: {
          Args: {
            p_column_id: string | null;
            p_title: string | null;
            p_stage: number | null;
            p_target_id: string | null;
          };
          Returns: undefined;
        };
        move_production_board_card: {
          Args: {
            p_request_id: string;
            p_card_id: string;
            p_from_column: string;
            p_to_column: string | null;
            p_expected_quantity: number | null;
            p_output: Json;
          };
          Returns: Json;
        };
        move_stock_board: {
          Args: {
            p_request_id: string;
            p_lot_id: string;
            p_production_id: string | null;
            p_from_stage: number;
            p_to_stage: number;
            p_expected_quantity: number | null;
            p_output: Json;
          };
          Returns: string;
        };
        receipt_quality_photo: {
          Args: { p_lot_id: string };
          Returns: string | null;
        };
        receipt_quality_photos: {
          Args: { p_lot_id: string };
          Returns: string[];
        };
        receipt_invoice_photo: {
          Args: { p_lot_id: string };
          Returns: string | null;
        };
        preparation_completion_photos: {
          Args: { p_lot_id: string };
          Returns: string[];
        };
        move_stock: {
          Args: {
            p_request_id: string;
            p_lot_id: string;
            p_kind: "external_dispatch" | "loss";
            p_quantity: number;
            p_reason: string;
            p_operated_at: string;
          };
          Returns: string;
        };
        start_production: {
          Args: {
            p_request_id: string;
            p_lot_id: string;
            p_quantity: number;
            p_operated_at: string;
          };
          Returns: string;
        };
        complete_production: {
          Args: {
            p_request_id: string;
            p_production_id: string;
            p_data: Json;
          };
          Returns: string;
        };
        record_time_clock_entry: {
          Args: { p_data: Json };
          Returns: string;
        };
        save_time_clock_settings: {
          Args: { p_data: Json };
          Returns: undefined;
        };
        save_staff_work_schedule: {
          Args: { p_user_id: string; p_days: Json };
          Returns: undefined;
        };
        save_production_progress: {
          Args: {
            p_production_id: string;
            p_phase: number;
            p_step: number;
            p_data: Json;
          };
          Returns: undefined;
        };
        set_own_production_pin: {
          Args: { p_pin: string };
          Returns: undefined;
        };
        claim_production_run: {
          Args: { p_production_id: string; p_pin: string };
          Returns: {
            operator_id: string | null;
            operator_name: string | null;
            responsibility_started_at: string | null;
            error_code: "invalid" | "locked" | null;
          }[];
        };
      };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
