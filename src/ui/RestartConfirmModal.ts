/**
 * Restart Confirm Modal - Confirmation UI for zone restarts
 *
 * Shows session details and permissions warning before restarting
 * a Claude session with --resume to preserve conversation context.
 */

import { escapeHtml } from './FeedManager'
import type { ManagedSession } from '../../shared/types'

// ============================================================================
// Types
// ============================================================================

export interface RestartConfirmData {
  session: ManagedSession
  onConfirm: () => void
  onCancel: () => void
}

// ============================================================================
// State
// ============================================================================

let currentRestart: RestartConfirmData | null = null

// ============================================================================
// Public API
// ============================================================================

/**
 * Initialize the restart confirm modal
 */
export function setupRestartConfirmModal(): void {
  const confirmBtn = document.getElementById('restart-confirm-btn')
  const cancelBtn = document.getElementById('restart-cancel-btn')
  const modal = document.getElementById('restart-confirm-modal')

  confirmBtn?.addEventListener('click', () => {
    if (currentRestart) {
      currentRestart.onConfirm()
      hideRestartConfirmModal()
    }
  })

  cancelBtn?.addEventListener('click', () => {
    if (currentRestart) {
      currentRestart.onCancel()
      hideRestartConfirmModal()
    }
  })

  // Allow Escape to cancel
  document.addEventListener('keydown', (e) => {
    if (!currentRestart) return
    if (e.key === 'Escape') {
      e.preventDefault()
      currentRestart.onCancel()
      hideRestartConfirmModal()
    }
    // Enter to confirm
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      currentRestart.onConfirm()
      hideRestartConfirmModal()
    }
  })

  // Click outside to cancel
  modal?.addEventListener('click', (e) => {
    if (e.target === modal && currentRestart) {
      currentRestart.onCancel()
      hideRestartConfirmModal()
    }
  })
}

/**
 * Show the restart confirmation modal
 */
export function showRestartConfirmModal(data: RestartConfirmData): void {
  const modal = document.getElementById('restart-confirm-modal')
  const zoneName = document.getElementById('restart-zone-name')
  const sessionId = document.getElementById('restart-session-id')

  if (!modal) return

  currentRestart = data

  if (zoneName) zoneName.textContent = data.session.name
  if (sessionId) {
    const shortId = data.session.claudeSessionId?.slice(0, 8) || 'unknown'
    sessionId.textContent = shortId
  }

  modal.classList.add('visible')
}

/**
 * Hide the restart confirmation modal
 */
export function hideRestartConfirmModal(): void {
  const modal = document.getElementById('restart-confirm-modal')
  modal?.classList.remove('visible')
  currentRestart = null
}

/**
 * Check if modal is visible
 */
export function isRestartConfirmModalVisible(): boolean {
  return currentRestart !== null
}
