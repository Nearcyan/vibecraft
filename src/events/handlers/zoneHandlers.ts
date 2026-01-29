/**
 * Zone Status Event Handlers
 *
 * Handles zone status updates (working, attention, etc.)
 * and attention states for questions and completion.
 * Also handles tool failure emote visualization.
 */

import { eventBus } from '../EventBus'
import type {
  StopEvent,
  UserPromptSubmitEvent,
  PostToolUseEvent,
  PostToolUseFailureEvent,
} from '../../../shared/types'
import { getStationForTool } from '../../../shared/types'

/**
 * Register zone status event handlers
 */
export function registerZoneHandlers(): void {
  // Set attention state when Claude stops (finished work)
  // Skip attention if response was addressed (has @mentions) - zone is communicating properly
  eventBus.on('stop', (event: StopEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return

    // If response was addressed to someone via @mention, no attention needed
    if (event.hasAddressedResponse) {
      ctx.scene.setZoneStatus(event.sessionId, 'idle')  // Normal idle state
      return
    }

    // Unaddressed response - zone needs attention (may be stalled)
    ctx.scene.setZoneAttention(event.sessionId, 'finished')
    ctx.scene.setZoneStatus(event.sessionId, 'attention')  // Red glow
  })

  // Clear attention and set working when user submits prompt
  eventBus.on('user_prompt_submit', (event: UserPromptSubmitEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return

    // Clear attention - user is now engaged
    ctx.scene.clearZoneAttention(event.sessionId)
    ctx.scene.setZoneStatus(event.sessionId, 'working')  // Cyan glow
  })

  // Clear failure emotes when tool succeeds
  eventBus.on('post_tool_use', (event: PostToolUseEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return
    if (!event.success) return  // Don't clear on failure

    const station = getStationForTool(event.tool)
    ctx.scene.toolFailureEmotes.clearForStation(ctx.session.zone.id, station)
  })

  // Show failure emote when tool fails (via PostToolUseFailure hook)
  eventBus.on('post_tool_use_failure', (event: PostToolUseFailureEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return

    const zone = ctx.scene.getZone(ctx.session.zone.id)
    if (!zone) return

    const station = getStationForTool(event.tool)
    ctx.scene.toolFailureEmotes.addFailure(ctx.session.zone.id, zone.position, station)
  })
}
