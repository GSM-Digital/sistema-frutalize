import type { Json } from "@/lib/inventory/types";
import type { AgentReminder, ReminderDelivery } from "./reminders";

type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export type AgentActionTool =
  | "receive_delivery"
  | "move_stock"
  | "save_catalog"
  | "preparation_start"
  | "preparation_finish";

export type AgentActionStatus =
  "pending" | "confirmed" | "cancelled" | "failed";

export type AgentSession = {
  id: string;
  user_id: string;
  title: string;
  channel: "app" | "whatsapp" | "voice";
  created_at: string;
  updated_at: string;
};

export type AgentMessage = {
  id: string;
  session_id: string;
  user_id: string;
  role: "user" | "assistant" | "tool";
  content: Json;
  created_at: string;
};

export type AgentAction = {
  id: string;
  session_id: string | null;
  user_id: string;
  request_id: string;
  tool: AgentActionTool;
  args: Json;
  summary: Json;
  status: AgentActionStatus;
  execution_mode: "confirmation" | "direct";
  result: Json | null;
  error: string | null;
  created_at: string;
  expires_at: string;
  confirmed_at: string | null;
  cancelled_at: string | null;
};

export type AgentActionOutcome = {
  ok: boolean;
  status: AgentActionStatus;
  result?: Json;
  error?: string;
};

export type AgentDatabaseTables = {
  agent_sessions: Table<AgentSession>;
  agent_messages: Table<AgentMessage>;
  agent_actions: Table<AgentAction>;
  agent_reminders: Table<AgentReminder>;
  agent_reminder_deliveries: Table<ReminderDelivery>;
};

export type AgentDatabaseFunctions = {
  agent_propose_action: {
    Args: {
      p_session_id: string | null;
      p_tool: AgentActionTool;
      p_args: Json;
      p_summary: Json;
    };
    Returns: Json;
  };
  agent_execute_action: {
    Args: {
      p_session_id: string | null;
      p_tool: AgentActionTool;
      p_args: Json;
      p_summary: Json;
    };
    Returns: Json;
  };
  agent_confirm_action: {
    Args: { p_action_id: string; p_pin?: string | null };
    Returns: Json;
  };
  agent_cancel_action: {
    Args: { p_action_id: string; p_reason?: string | null };
    Returns: Json;
  };
};
