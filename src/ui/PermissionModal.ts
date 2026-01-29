/**
 * Permission Modal - Tool permission request UI
 *
 * Displays permission prompts when Claude sessions run without
 * --dangerously-skip-permissions and need user approval for tools.
 *
 * Flow on denial:
 * 1. User clicks denial option → denial sent immediately to tmux
 * 2. Modal transforms to show corrective input (buttons hidden)
 * 3. Send button stays disabled until `permission_resolved` event received
 * 4. After permission_resolved + small delay, Send button enables
 * 5. User enters corrective prompt, clicks Send
 * 6. Corrective prompt sent, modal closes, session stays working
 *
 * Note: The transition from permission menu to text input in Claude is very
 * fast, but if the 200ms delay proves insufficient, implement smarter detection
 * by watching for actual tmux output changes.
 */

import { soundManager } from '../audio'
import { escapeHtml } from './FeedManager'
import type { WorkshopScene } from '../scene/WorkshopScene'
import type { AttentionSystem } from '../systems/AttentionSystem'
import type { ManagedSession } from '../../shared/types'

// ============================================================================
// Types
// ============================================================================

export interface PermissionOption {
  number: string
  label: string
}

export interface PermissionData {
  sessionId: string
  tool: string
  context: string
  options: PermissionOption[]
  /** For hook-based permissions - used for response routing */
  requestId?: string
  /** Tool input for hook-based permissions */
  toolInput?: Record<string, unknown>
}

export interface PermissionModalContext {
  scene: WorkshopScene | null
  soundEnabled: boolean
  apiUrl: string
  attentionSystem: AttentionSystem | null
  getManagedSessions: () => ManagedSession[]
}

// ============================================================================
// State
// ============================================================================

let currentPermission: PermissionData | null = null
let permissionQueue: PermissionData[] = []
let context: PermissionModalContext | null = null

/** Whether we're in corrective input mode (after denial) */
let inCorrectiveMode = false

/** The denial option that was selected (for context display) */
let denialLabel: string | null = null

/** Delay after permission_resolved before enabling Send (ms) */
const PERMISSION_RESOLVED_DELAY_MS = 200

// ============================================================================
// Public API
// ============================================================================

/**
 * Initialize the permission modal with dependencies
 */
export function setupPermissionModal(ctx: PermissionModalContext): void {
  context = ctx

  const buttonsContainer = document.getElementById('permission-buttons')
  const correctiveInput = document.getElementById('corrective-input') as HTMLTextAreaElement
  const correctiveSendBtn = document.getElementById('corrective-send')

  // Event delegation for dynamic buttons
  buttonsContainer?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.permission-btn') as HTMLElement
    if (btn) {
      const optionNumber = btn.dataset.option
      if (optionNumber) {
        const option = currentPermission?.options.find(o => o.number === optionNumber)
        handlePermissionChoice(optionNumber, option?.label || '')
      }
    }
  })

  // Corrective Send button
  correctiveSendBtn?.addEventListener('click', () => {
    sendCorrectivePrompt()
  })

  // Enter to send corrective prompt (when enabled)
  correctiveInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !correctiveSendBtn?.hasAttribute('disabled')) {
      e.preventDefault()
      sendCorrectivePrompt()
    }
  })

  // Keyboard shortcuts - press the number key to select that option
  document.addEventListener('keydown', (e) => {
    if (!currentPermission) return
    if (inCorrectiveMode) return // Don't handle number keys in corrective mode

    // Number keys 1-9 to select options
    if (/^[1-9]$/.test(e.key)) {
      const option = currentPermission.options.find(o => o.number === e.key)
      if (option) {
        e.preventDefault()
        handlePermissionChoice(option.number, option.label)
      }
    }

    // NOTE: No Escape-to-close - user MUST select an option or the session stays hung
  })

  // NOTE: No click-outside-to-close - user MUST select an option
}

/**
 * Show the permission modal (or queue if one is already showing)
 * @param requestId - For hook-based permissions, the request ID for response routing
 * @param toolInput - For hook-based permissions, the tool input parameters
 */
export function showPermissionModal(
  sessionId: string,
  tool: string,
  permContext: string,
  options: PermissionOption[],
  requestId?: string,
  toolInput?: Record<string, unknown>
): void {
  const permData: PermissionData = { sessionId, tool, context: permContext, options, requestId, toolInput }

  // If a modal is already showing, queue this one
  if (currentPermission !== null) {
    // Don't queue duplicates for the same session
    if (currentPermission.sessionId === sessionId) return
    if (permissionQueue.some(p => p.sessionId === sessionId)) return

    permissionQueue.push(permData)
    console.log(`[PermissionModal] Queued permission for ${sessionId}, queue length: ${permissionQueue.length}`)

    // Still set attention on the zone even though modal isn't showing yet
    if (context) {
      const managed = context.getManagedSessions().find(s => s.id === sessionId)
      if (managed?.claudeSessionId && context.scene) {
        context.scene.setZoneAttention(managed.claudeSessionId, 'question')
        context.scene.setZoneStatus(managed.claudeSessionId, 'attention')
      }
      context.attentionSystem?.add(sessionId)
    }
    return
  }

  displayPermission(permData)
}

/**
 * Show permission modal for hook-based permission request
 * Creates standard Allow/Deny options since hook only supports allow/deny behavior
 */
export function showHookPermissionModal(
  sessionId: string,
  tool: string,
  toolInput: Record<string, unknown>,
  requestId: string
): void {
  // Build context from tool input
  let context = ''
  if (tool === 'Bash' && toolInput.command) {
    context = String(toolInput.command)
  } else if ((tool === 'Read' || tool === 'Write' || tool === 'Edit') && toolInput.file_path) {
    context = String(toolInput.file_path)
  } else if (toolInput.description) {
    context = String(toolInput.description)
  } else {
    context = JSON.stringify(toolInput, null, 2).slice(0, 500)
  }

  // Create standard Allow/Deny options
  const options: PermissionOption[] = [
    { number: '1', label: 'Allow' },
    { number: '2', label: 'Deny' },
  ]

  showPermissionModal(sessionId, tool, context, options, requestId, toolInput)
}

/**
 * Internal: Actually display a permission in the modal
 */
function displayPermission(permData: PermissionData): void {
  const modal = document.getElementById('permission-modal')
  const toolName = document.getElementById('permission-tool')
  const zoneName = document.getElementById('permission-zone')
  const contextEl = document.getElementById('permission-context')
  const buttonsContainer = document.getElementById('permission-buttons')

  if (!modal || !buttonsContainer || !context) return

  currentPermission = permData

  // Show which zone is requesting permission
  if (zoneName) {
    const managed = context.getManagedSessions().find(s => s.id === permData.sessionId)
    zoneName.textContent = managed?.name || 'Unknown Zone'
  }

  if (toolName) toolName.textContent = permData.tool
  if (contextEl) contextEl.textContent = permData.context

  // Generate buttons dynamically
  buttonsContainer.innerHTML = permData.options.map(opt => `
    <button type="button" class="permission-btn" data-option="${opt.number}">
      <span class="permission-btn-num">${opt.number}</span>
      ${escapeHtml(opt.label)}
    </button>
  `).join('')

  // Show modal
  modal.classList.add('visible')

  // Set attention on the session's zone
  const managed = context.getManagedSessions().find(s => s.id === permData.sessionId)
  if (managed?.claudeSessionId && context.scene) {
    context.scene.setZoneAttention(managed.claudeSessionId, 'question')
    context.scene.setZoneStatus(managed.claudeSessionId, 'attention')
  }

  // Add to attention queue
  context.attentionSystem?.add(permData.sessionId)

  // Play notification sound
  if (context.soundEnabled) {
    soundManager.play('notification')
  }
}

/**
 * Hide the permission modal and show next queued permission if any
 */
export function hidePermissionModal(): void {
  const modal = document.getElementById('permission-modal')

  // Clear attention for current permission
  if (currentPermission && context) {
    const managed = context.getManagedSessions().find(s => s.id === currentPermission!.sessionId)
    if (managed?.claudeSessionId && context.scene) {
      context.scene.clearZoneAttention(managed.claudeSessionId)
      context.scene.setZoneStatus(managed.claudeSessionId, 'working')
    }
    context.attentionSystem?.remove(currentPermission.sessionId)
  }

  // Reset corrective mode state
  resetCorrectiveMode()

  currentPermission = null

  // Check if there are more permissions in the queue
  if (permissionQueue.length > 0) {
    const next = permissionQueue.shift()!
    console.log(`[PermissionModal] Showing next queued permission for ${next.sessionId}, ${permissionQueue.length} remaining`)
    displayPermission(next)
  } else {
    // No more in queue, actually hide the modal
    modal?.classList.remove('visible')
  }
}

/**
 * Resolve a specific session's permission (called when server detects resolution)
 * This handles cases where permission was resolved outside the modal (e.g., in terminal)
 */
export function resolvePermission(sessionId: string): void {
  // If this is the current permission, hide the modal
  if (currentPermission?.sessionId === sessionId) {
    hidePermissionModal()
    return
  }

  // Otherwise, remove from queue if present
  const queueIndex = permissionQueue.findIndex(p => p.sessionId === sessionId)
  if (queueIndex !== -1) {
    const removed = permissionQueue.splice(queueIndex, 1)[0]
    console.log(`[PermissionModal] Removed resolved permission for ${sessionId} from queue`)

    // Clear attention for that session
    if (context) {
      const managed = context.getManagedSessions().find(s => s.id === removed.sessionId)
      if (managed?.claudeSessionId && context.scene) {
        context.scene.clearZoneAttention(managed.claudeSessionId)
        context.scene.setZoneStatus(managed.claudeSessionId, 'working')
      }
      context.attentionSystem?.remove(removed.sessionId)
    }
  }
}

/**
 * Check if permission modal is currently shown
 */
export function isPermissionModalVisible(): boolean {
  return currentPermission !== null
}

/**
 * Called when server broadcasts permission_resolved for a session
 * This enables the corrective Send button after a small delay
 */
export function onPermissionResolved(sessionId: string): void {
  // Only handle if this is the current permission in corrective mode
  if (!inCorrectiveMode || currentPermission?.sessionId !== sessionId) {
    return
  }

  console.log(`[PermissionModal] Permission resolved for ${sessionId}, enabling Send after ${PERMISSION_RESOLVED_DELAY_MS}ms`)

  const statusEl = document.getElementById('corrective-status')
  if (statusEl) {
    statusEl.textContent = 'Ready for input'
    statusEl.classList.add('ready')
  }

  // Small delay to ensure Claude is truly ready for input
  setTimeout(() => {
    const sendBtn = document.getElementById('corrective-send')
    if (sendBtn && inCorrectiveMode) {
      sendBtn.removeAttribute('disabled')
      console.log(`[PermissionModal] Send button enabled`)

      // Focus the input for convenience
      const input = document.getElementById('corrective-input') as HTMLTextAreaElement
      input?.focus()
    }
  }, PERMISSION_RESOLVED_DELAY_MS)
}

// ============================================================================
// Internal
// ============================================================================

/**
 * Check if an option label indicates a denial
 */
function isDenialOption(label: string): boolean {
  const lowerLabel = label.toLowerCase()
  return lowerLabel.includes("don't") ||
         lowerLabel.includes('deny') ||
         lowerLabel.includes('reject') ||
         lowerLabel.includes('no,') ||
         lowerLabel === 'no'
}

/**
 * Handle user's permission choice - either approve (hide modal) or deny (transition to corrective)
 */
async function handlePermissionChoice(optionNumber: string, label: string): Promise<void> {
  if (!currentPermission || !context) return

  const sessionId = currentPermission.sessionId
  const requestId = currentPermission.requestId

  // Determine if this is allow or deny
  const isDenial = isDenialOption(label)
  const behavior = isDenial ? 'deny' : 'allow'

  try {
    if (requestId) {
      // Hook-based permission - use dedicated endpoint
      console.log(`[PermissionModal] Sending hook response: ${behavior} for request ${requestId}`)
      await fetch(`${context.apiUrl}/permission-request/${requestId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ behavior, reason: label }),
      })
    } else {
      // Legacy tmux-based permission - use old endpoint with keypress
      console.log(`[PermissionModal] Sending legacy response: ${optionNumber} for session ${sessionId}`)
      await fetch(`${context.apiUrl}/sessions/${sessionId}/permission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: optionNumber }),
      })
    }
  } catch (e) {
    console.error('Failed to send permission response:', e)
    // Even on error, continue with UI flow
  }

  // If this is a denial AND it's a legacy permission, transition to corrective input mode
  // Hook-based denials are handled by the hook returning deny behavior
  if (isDenial && !requestId) {
    console.log(`[PermissionModal] Denial selected: "${label}" - transitioning to corrective mode`)
    transitionToCorrectiveMode(label)
  } else {
    // Approval or hook-based denial - just hide the modal
    hidePermissionModal()
  }
}

/**
 * Transition the modal to corrective input mode after denial
 */
function transitionToCorrectiveMode(deniedLabel: string): void {
  inCorrectiveMode = true
  denialLabel = deniedLabel

  // Hide the buttons
  const buttonsContainer = document.getElementById('permission-buttons')
  if (buttonsContainer) {
    buttonsContainer.style.display = 'none'
  }

  // Show the corrective input section
  const correctiveSection = document.getElementById('permission-corrective')
  if (correctiveSection) {
    correctiveSection.classList.remove('hidden')
  }

  // Update status - waiting for permission_resolved
  const statusEl = document.getElementById('corrective-status')
  if (statusEl) {
    statusEl.textContent = 'Waiting for Claude...'
    statusEl.classList.remove('ready')
  }

  // Ensure send button is disabled
  const sendBtn = document.getElementById('corrective-send')
  if (sendBtn) {
    sendBtn.setAttribute('disabled', '')
  }

  // Clear any previous input
  const input = document.getElementById('corrective-input') as HTMLTextAreaElement
  if (input) {
    input.value = ''
  }

  // Update modal header to reflect denial
  const badge = document.querySelector('.permission-badge') as HTMLElement
  if (badge) {
    badge.textContent = 'Permission Denied'
    badge.style.background = 'rgba(239, 68, 68, 0.2)'
    badge.style.color = '#ef4444'
  }

  const header = document.querySelector('.permission-modal-content h3') as HTMLElement
  if (header) {
    header.textContent = 'What should Claude do instead?'
  }
}

/**
 * Reset corrective mode UI state
 */
function resetCorrectiveMode(): void {
  inCorrectiveMode = false
  denialLabel = null

  // Show the buttons again
  const buttonsContainer = document.getElementById('permission-buttons')
  if (buttonsContainer) {
    buttonsContainer.style.display = ''
  }

  // Hide the corrective input section
  const correctiveSection = document.getElementById('permission-corrective')
  if (correctiveSection) {
    correctiveSection.classList.add('hidden')
  }

  // Reset header styling
  const badge = document.querySelector('.permission-badge') as HTMLElement
  if (badge) {
    badge.textContent = 'Permission Required'
    badge.style.background = ''
    badge.style.color = ''
  }

  // Reset send button state
  const sendBtn = document.getElementById('corrective-send')
  if (sendBtn) {
    sendBtn.setAttribute('disabled', '')
  }
}

/**
 * Send the corrective prompt to the session
 */
async function sendCorrectivePrompt(): Promise<void> {
  if (!currentPermission || !context || !inCorrectiveMode) return

  const input = document.getElementById('corrective-input') as HTMLTextAreaElement
  const prompt = input?.value.trim()

  if (!prompt) {
    // Don't send empty prompts
    return
  }

  const sessionId = currentPermission.sessionId

  console.log(`[PermissionModal] Sending corrective prompt to ${sessionId}: "${prompt.substring(0, 50)}..."`)

  try {
    await fetch(`${context.apiUrl}/sessions/${sessionId}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    })
  } catch (e) {
    console.error('Failed to send corrective prompt:', e)
  }

  // Hide the modal - session stays 'working' (server handles status)
  hidePermissionModal()
}
