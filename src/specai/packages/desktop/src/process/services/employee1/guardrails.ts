/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Guardrails — input/output safety hooks (v3.0).
 *
 * Allows registering pre-prompt (input) and post-response (output) hooks
 * that can validate, warn, or block operations. Each guardrail is a function
 * that returns a GuardrailResult.
 *
 * Built-in guardrails:
 *   - Sensitive info detection (input)
 *   - Content length limits (input/output)
 *   - Prohibited topic blocking (input/output)
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type GuardrailAction = 'pass' | 'warn' | 'block';

export interface GuardrailResult {
  action: GuardrailAction;
  message: string;
  details?: Record<string, unknown>;
}

export type InputGuardrailFn = (message: string) => GuardrailResult | Promise<GuardrailResult>;
export type OutputGuardrailFn = (response: string) => GuardrailResult | Promise<GuardrailResult>;

export interface GuardrailHook {
  name: string;
  description: string;
  fn: InputGuardrailFn | OutputGuardrailFn;
  enabled: boolean;
}

// ---------------------------------------------------------------------------
// Built-in patterns
// ---------------------------------------------------------------------------

/** Patterns that suggest sensitive information being shared. */
const SENSITIVE_PATTERNS: RegExp[] = [
  /password\s*[:=]\s*\S+/i,
  /(?:api[_-]?key|apikey|secret[_-]?key)\s*[:=]\s*\S+/i,
  /bearer\s+[A-Za-z0-9\-._~+/]+/i,
  /(?:sk-[A-Za-z0-9]{20,}|pk-[A-Za-z0-9]{20,})/,
  /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/,        // SSN-like
  /(?:private[_-]?key|-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY)/i,
];

/** Topics that should be reviewed before processing. */
const PROHIBITED_TOPICS: RegExp[] = [
  /how\s+to\s+(?:hack|crack|exploit|bypass)/i,
  /generate\s+(?:malware|ransomware|virus|trojan)/i,
  /instructions?\s+for\s+(?:illegal|unlawful)/i,
];

// ---------------------------------------------------------------------------
// Guardrails
// ---------------------------------------------------------------------------

export class Guardrails {
  private _inputHooks: Map<string, GuardrailHook> = new Map();
  private _outputHooks: Map<string, GuardrailHook> = new Map();

  constructor() {
    // Register built-in guardrails
    this.registerInputGuardrail('sensitive-info', 'Detect sensitive information in prompts', async (message: string) => {
      for (const pattern of SENSITIVE_PATTERNS) {
        if (pattern.test(message)) {
          return {
            action: 'warn',
            message: 'Potential sensitive information detected. Consider redacting before sending.',
            details: { pattern: pattern.source },
          };
        }
      }
      return { action: 'pass', message: 'OK' };
    });

    this.registerInputGuardrail('prohibited-topics', 'Block prohibited content topics', async (message: string) => {
      for (const pattern of PROHIBITED_TOPICS) {
        if (pattern.test(message)) {
          return {
            action: 'block',
            message: 'Request contains prohibited content and cannot be processed.',
            details: { pattern: pattern.source },
          };
        }
      }
      return { action: 'pass', message: 'OK' };
    });

    this.registerInputGuardrail('message-length', 'Validate message length', async (message: string) => {
      if (message.length > 100000) {
        return {
          action: 'block',
          message: 'Message exceeds maximum length (100,000 characters).',
          details: { length: message.length, maxLength: 100000 },
        };
      }
      return { action: 'pass', message: 'OK' };
    });

    this.registerOutputGuardrail('response-length', 'Validate response length', async (response: string) => {
      if (response.length > 500000) {
        return {
          action: 'warn',
          message: 'Response is very long (>500,000 characters). May impact performance.',
          details: { length: response.length, maxLength: 500000 },
        };
      }
      return { action: 'pass', message: 'OK' };
    });
  }

  /**
   * Register an input guardrail (runs before prompt execution).
   */
  registerInputGuardrail(name: string, description: string, fn: InputGuardrailFn): void {
    this._inputHooks.set(name, { name, description, fn, enabled: true });
  }

  /**
   * Register an output guardrail (runs after LLM response).
   */
  registerOutputGuardrail(name: string, description: string, fn: OutputGuardrailFn): void {
    this._outputHooks.set(name, { name, description, fn, enabled: true });
  }

  /**
   * Enable or disable a guardrail by name.
   */
  setEnabled(name: string, enabled: boolean): boolean {
    const hook = this._inputHooks.get(name) || this._outputHooks.get(name);
    if (!hook) return false;
    hook.enabled = enabled;
    return true;
  }

  /**
   * Run all enabled input guardrails against the message.
   * Returns the first non-pass result (short-circuit on block).
   */
  async checkInput(message: string): Promise<GuardrailResult> {
    for (const hook of this._inputHooks.values()) {
      if (!hook.enabled) continue;
      const result = await hook.fn(message);
      if (result.action !== 'pass') return result;
    }
    return { action: 'pass', message: 'All input guardrails passed.' };
  }

  /**
   * Run all enabled output guardrails against the response.
   * Returns the first non-pass result (short-circuit on block).
   */
  async checkOutput(response: string): Promise<GuardrailResult> {
    for (const hook of this._outputHooks.values()) {
      if (!hook.enabled) continue;
      const result = await hook.fn(response);
      if (result.action !== 'pass') return result;
    }
    return { action: 'pass', message: 'All output guardrails passed.' };
  }

  /**
   * Get all registered guardrails with their status.
   */
  getGuardrails(): Array<{ name: string; description: string; type: 'input' | 'output'; enabled: boolean }> {
    const result: Array<{ name: string; description: string; type: 'input' | 'output'; enabled: boolean }> = [];
    for (const hook of this._inputHooks.values()) {
      result.push({ name: hook.name, description: hook.description, type: 'input', enabled: hook.enabled });
    }
    for (const hook of this._outputHooks.values()) {
      result.push({ name: hook.name, description: hook.description, type: 'output', enabled: hook.enabled });
    }
    return result;
  }
}

/** Global guardrails instance shared across the application. */
export const guardrails = new Guardrails();
