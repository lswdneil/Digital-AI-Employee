/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Tracing — call chain, latency, and token usage tracking (v3.0).
 *
 * Records every prompt, tool call, and handoff as a trace span.
 * Spans form a tree via parentId, enabling full call chain reconstruction.
 * Keeps the last {@link MAX_SPANS} spans in memory for querying via API.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TraceSpanType = 'prompt' | 'tool_call' | 'handoff' | 'guardrail';

export interface TraceSpan {
  /** Unique span ID (UUID v4). */
  id: string;
  /** Type of operation being traced. */
  type: TraceSpanType;
  /** Parent span ID for reconstructing call chains. */
  parentId: string | null;
  /** Human-readable label for this span. */
  label: string;
  /** Timestamp when the operation started (performance.now()). */
  startTime: number;
  /** Timestamp when the operation ended (performance.now()). */
  endTime: number;
  /** Duration in milliseconds. */
  durationMs: number;
  /** Estimated token usage (0 if unknown). */
  tokens: number;
  /** Error message if the span ended with an error. */
  error: string | null;
  /** Additional metadata (tool name, target agent, etc.). */
  metadata: Record<string, unknown>;
}

export interface TraceSummary {
  /** Total number of spans recorded since start. */
  totalSpans: number;
  /** Total estimated token usage. */
  totalTokens: number;
  /** Total prompt latency in ms. */
  totalLatencyMs: number;
  /** Number of failed spans. */
  errorCount: number;
  /** Average span duration in ms. */
  avgDurationMs: number;
  /** Latest spans (up to 50). */
  recentSpans: TraceSpan[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum number of spans kept in memory. Older spans are evicted. */
const MAX_SPANS = 1000;

// ---------------------------------------------------------------------------
// Tracer
// ---------------------------------------------------------------------------

export class Tracer {
  private _spans: TraceSpan[] = [];
  private _totalTokens: number = 0;
  private _totalLatencyMs: number = 0;
  private _errorCount: number = 0;

  /**
   * Start a new trace span. Returns the span ID.
   * Call {@link endSpan} with the returned ID to close the span.
   */
  startSpan(type: TraceSpanType, label: string, options?: {
    parentId?: string | null;
    metadata?: Record<string, unknown>;
  }): string {
    const id = crypto.randomUUID();
    const span: TraceSpan = {
      id,
      type,
      label,
      parentId: options?.parentId ?? null,
      startTime: performance.now(),
      endTime: 0,
      durationMs: 0,
      tokens: 0,
      error: null,
      metadata: options?.metadata ?? {},
    };
    this._spans.push(span);
    return id;
  }

  /**
   * End a trace span by ID. Records timing and optional error.
   */
  endSpan(id: string, options?: {
    tokens?: number;
    error?: string | null;
    metadata?: Record<string, unknown>;
  }): void {
    const span = this._findSpan(id);
    if (!span) return;

    const now = performance.now();
    span.endTime = now;
    span.durationMs = now - span.startTime;
    span.tokens = options?.tokens ?? 0;
    span.error = options?.error ?? null;
    if (options?.metadata) {
      Object.assign(span.metadata, options.metadata);
    }

    this._totalTokens += span.tokens;
    this._totalLatencyMs += span.durationMs;
    if (span.error) this._errorCount++;

    // Evict oldest spans if over limit
    if (this._spans.length > MAX_SPANS) {
      this._spans = this._spans.slice(-MAX_SPANS);
    }
  }

  /**
   * Execute an async operation with automatic tracing.
   * Creates a span, runs the fn, ends the span, and returns the result.
   */
  async trace<T>(
    type: TraceSpanType,
    label: string,
    fn: () => Promise<T>,
    options?: {
      parentId?: string | null;
      metadata?: Record<string, unknown>;
      estimateTokens?: number;
    },
  ): Promise<T> {
    const spanId = this.startSpan(type, label, {
      parentId: options?.parentId,
      metadata: options?.metadata,
    });

    try {
      const result = await fn();
      this.endSpan(spanId, {
        tokens: options?.estimateTokens ?? 0,
        metadata: { success: true },
      });
      return result;
    } catch (err) {
      this.endSpan(spanId, {
        error: String(err),
        tokens: options?.estimateTokens ?? 0,
        metadata: { success: false },
      });
      throw err;
    }
  }

  /**
   * Return a summary of all recorded traces.
   */
  getSummary(): TraceSummary {
    const recent = this._spans.slice(-50).reverse();
    const total = this._spans.length;
    const totalDuration = this._spans.reduce((sum, s) => sum + s.durationMs, 0);

    return {
      totalSpans: total,
      totalTokens: this._totalTokens,
      totalLatencyMs: this._totalLatencyMs,
      errorCount: this._errorCount,
      avgDurationMs: total > 0 ? Math.round(totalDuration / total) : 0,
      recentSpans: recent,
    };
  }

  /**
   * Get the call chain (root → children) for a given span ID.
   * Returns an array of spans ordered by start time.
   */
  getCallChain(spanId: string): TraceSpan[] {
    const span = this._findSpan(spanId);
    if (!span) return [];

    const chain: TraceSpan[] = [];
    // Walk up to the root
    let current: TraceSpan | undefined = span;
    const ancestors: TraceSpan[] = [];
    while (current) {
      ancestors.unshift(current);
      current = current.parentId ? this._findSpan(current.parentId) : undefined;
    }
    chain.push(...ancestors);

    // Walk down to children (one level)
    const children = this._spans.filter(s => s.parentId === spanId);
    chain.push(...children);

    return chain;
  }

  /**
   * Find a span by ID.
   */
  private _findSpan(id: string): TraceSpan | undefined {
    return this._spans.find(s => s.id === id);
  }

  /**
   * Clear all recorded spans.
   */
  clear(): void {
    this._spans = [];
    this._totalTokens = 0;
    this._totalLatencyMs = 0;
    this._errorCount = 0;
  }

  /**
   * Get all spans (for testing/debugging).
   */
  getSpans(): TraceSpan[] {
    return [...this._spans];
  }
}

/** Global tracer instance shared across the application. */
export const tracer = new Tracer();
