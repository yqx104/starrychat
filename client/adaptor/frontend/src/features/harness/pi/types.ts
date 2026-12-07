export const thinkingLevels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ThinkingLevel = (typeof thinkingLevels)[number];
export interface PiConfig {
  provider?: string;
  model?: string;
  system_prompt: string;
  thinking_level: ThinkingLevel;
}
export interface ModelOption {
  id: string;
  name: string;
  api: string;
  base_url: string;
  builtin: boolean;
  thinking_levels: ThinkingLevel[];
}
export interface ProviderOption {
  id: string;
  builtin?: boolean;
  base_url: string;
  api: string;
  has_api_key: boolean;
  has_oauth: boolean;
  models: ModelOption[];
}
export interface PiOptions {
  model_options: ProviderOption[];
  // Present only while the instance is running.
  available_models?: {
    provider: string;
    id: string;
    name: string;
    thinking_levels: ThinkingLevel[];
  }[];
}
export interface PiConfigInput {
  provider: string;
  model: string;
  system_prompt?: string;
  thinking_level: ThinkingLevel;
}
