/**
 * Message Handlers - Inter-instance messaging event handling
 *
 * Handles:
 * - Zone notifications for sent/received messages
 * - Sound effects for message events
 */

import { eventBus } from '../EventBus'
import type { InterInstanceMessageEvent } from '../../../shared/types'
import { soundManager } from '../../audio/SoundManager'

/**
 * Register message-related event handlers
 */
export function registerMessageHandlers(): void {
  eventBus.on('inter_instance_message', (event: InterInstanceMessageEvent, ctx) => {
    // Session context not required for messaging - messages can flow between any sessions
    const { scene } = ctx
    if (!scene) return

    // Show notification at source zone (sent)
    scene.zoneNotifications.show(event.sourceSessionId, {
      text: `→ ${event.targetSessionName}: ${event.message.slice(0, 50)}${event.message.length > 50 ? '...' : ''}`,
      style: event.delivered ? 'info' : 'error',
      icon: '📤',
      duration: 3,
    })

    // Show notification at target zone (received) - only if delivered
    if (event.delivered && event.targetSessionId) {
      scene.zoneNotifications.show(event.targetSessionId, {
        text: `← ${event.sourceSessionName}: ${event.message.slice(0, 50)}${event.message.length > 50 ? '...' : ''}`,
        style: 'success',
        icon: '📨',
        duration: 4,
      })
    }

    // Play message sounds
    if (soundManager.isReady()) {
      if (event.delivered) {
        // Play send sound at source
        soundManager.play('message_send', { zoneId: event.sourceSessionId })
        // Play receive sound at target after a brief delay
        setTimeout(() => {
          soundManager.play('message_receive', { zoneId: event.targetSessionId })
        }, 300)
      } else {
        // Play error sound for failed delivery
        soundManager.play('error', { zoneId: event.sourceSessionId })
      }
    }
  })
}
