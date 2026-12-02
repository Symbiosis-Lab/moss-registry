/**
 * Utility functions for the Matters Syndicator Plugin
 *
 * This module wraps SDK utilities with plugin-specific functionality
 * and provides Matters-specific helper functions.
 */

import {
  setMessageContext,
  sendMessage as sdkSendMessage,
  reportError as sdkReportError,
  type PluginMessage,
} from "@symbiosis-lab/moss-api";

// ============================================================================
// Plugin Configuration
// ============================================================================

const PLUGIN_NAME = "matters";

// Initialize message context on load
setMessageContext(PLUGIN_NAME, "");

// ============================================================================
// Re-exports from SDK (with plugin context)
// ============================================================================

/**
 * Set the current hook name for message routing
 */
export function setCurrentHookName(name: string): void {
  setMessageContext(PLUGIN_NAME, name);
}

/**
 * Get the current hook name (for compatibility)
 */
let _currentHookName = "";
export function getCurrentHookName(): string {
  return _currentHookName;
}

// Override setCurrentHookName to also track locally
const originalSetCurrentHookName = setCurrentHookName;
export { originalSetCurrentHookName };

/**
 * Send a message to moss (logs, progress, errors)
 */
export async function sendMessage(message: PluginMessage): Promise<void> {
  await sdkSendMessage(message);
}

/**
 * Report an error to moss during hook execution
 */
export async function reportError(
  error: string,
  context?: string,
  fatal = false
): Promise<void> {
  await sdkReportError(error, context, fatal);
}

// ============================================================================
// String Utilities
// ============================================================================

/**
 * Simple hash function for generating filenames
 */
export function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16);
}

// ============================================================================
// Filename Utilities
// ============================================================================

// ============================================================================
// Async Utilities
// ============================================================================

/**
 * Sleep for specified milliseconds
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================================
// HTTP Utilities (using moss-api)
// ============================================================================

// ============================================================================
// Sync receipt formatting
// ============================================================================

// ============================================================================
// Binary Utilities
// ============================================================================
