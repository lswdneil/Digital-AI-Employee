/**
 * Shared types for the provider/model system.
 * Extracted to avoid circular imports between provider-registry.ts
 * and model-discovery.ts.
 */

/** A model entry with provider info for logo matching. */
export interface DiscoveredModel {
  id: string;
  name: string;
  /** Provider ID used for logo matching via getProviderLogo(). */
  provider: string;
}
