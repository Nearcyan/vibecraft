/**
 * Character Movement Event Handlers
 *
 * Handles Claude character movement in response to tool use events.
 * Moves character to appropriate stations and sets context labels.
 */

import { eventBus } from '../EventBus'
import { soundManager } from '../../audio'
import { getToolContext } from '../../utils/ToolUtils'
import { getStationForTool } from '../../../shared/types'
import type {
  PreToolUseEvent,
  PostToolUseEvent,
  StopEvent,
  UserPromptSubmitEvent,
  PreCompactEvent,
  SessionStartEvent,
} from '../../../shared/types'

// Track which sessions are currently compacting
const compactingSessions = new Set<string>()

/**
 * Register character movement event handlers
 */
export function registerCharacterHandlers(): void {
  // Move character to station when tool starts
  eventBus.on('pre_tool_use', (event: PreToolUseEvent, ctx) => {
    if (!ctx.session) return

    const station = getStationForTool(event.tool)

    // Move character to station (skip 'center' - those are MCP browser tools)
    if (station !== 'center') {
      const zoneStation = ctx.session.zone.stations.get(station)
      if (zoneStation) {
        ctx.session.claude.moveToPosition(zoneStation.position, station)
        // Play walking sound
        if (ctx.soundEnabled) {
          soundManager.play('walking')
        }
      }
    }

    // Set context text above station
    if (ctx.scene && station !== 'center') {
      const context = getToolContext(event.tool, event.toolInput)
      if (context) {
        ctx.scene.setStationContext(station, context, event.sessionId)
      }

      // Pulse station ring to highlight activity
      ctx.scene.pulseStation(event.sessionId, station)
    }
  })

  // Set idle state when tool completes (if not walking)
  eventBus.on('post_tool_use', (_event: PostToolUseEvent, ctx) => {
    if (!ctx.session) return

    // Only set idle if character isn't walking
    if (ctx.session.claude.state !== 'walking') {
      ctx.session.claude.setState('idle')
    }
  })

  // Move character back to center when stopped
  eventBus.on('stop', (event: StopEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return

    // Move to zone center
    const centerStation = ctx.session.zone.stations.get('center')
    if (centerStation) {
      ctx.session.claude.moveToPosition(centerStation.position, 'center')
    }

    // Clear station context labels
    ctx.scene.clearAllContexts(event.sessionId)
  })

  // Set thinking state when user submits prompt
  eventBus.on('user_prompt_submit', (_event: UserPromptSubmitEvent, ctx) => {
    if (!ctx.session) return
    ctx.session.claude.setState('thinking')
  })

  // Move to bookshelf when context compaction starts
  eventBus.on('pre_compact', (event: PreCompactEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return

    // Track that this session is compacting
    compactingSessions.add(event.sessionId)

    // Move to bookshelf station
    const bookshelfStation = ctx.session.zone.stations.get('bookshelf')
    if (bookshelfStation) {
      ctx.session.claude.moveToPosition(bookshelfStation.position, 'bookshelf')
      if (ctx.soundEnabled) {
        soundManager.play('walking')
      }
    }

    // Set "compacting" context on bookshelf
    ctx.scene.setStationContext('bookshelf', 'compacting...', event.sessionId)

    // Set thinking state during compaction
    ctx.session.claude.setState('thinking')

    console.log(`[PreCompact] Session ${event.sessionId.slice(0, 8)} started compacting (trigger: ${event.trigger})`)
  })

  // Clear compacting state when session resumes after compact
  eventBus.on('session_start', (event: SessionStartEvent, ctx) => {
    if (!ctx.session || !ctx.scene) return

    // Only handle compact-triggered session starts
    if (event.source !== 'compact') return

    // Check if this session was compacting
    if (!compactingSessions.has(event.sessionId)) return

    // Clear compacting state
    compactingSessions.delete(event.sessionId)

    // Clear bookshelf context
    ctx.scene.setStationContext('bookshelf', null, event.sessionId)

    // Move back to center
    const centerStation = ctx.session.zone.stations.get('center')
    if (centerStation) {
      ctx.session.claude.moveToPosition(centerStation.position, 'center')
    }

    // Set idle state
    ctx.session.claude.setState('idle')

    console.log(`[PreCompact] Session ${event.sessionId.slice(0, 8)} finished compacting`)
  })
}
