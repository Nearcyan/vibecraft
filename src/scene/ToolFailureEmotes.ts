/**
 * Tool Failure Emotes
 *
 * Displays escalating emotes above workstations when tools fail.
 * Emotes stack and escalate with repeated failures.
 *
 * Escalation sequence:
 * 1. First failure: !
 * 2. Second failure: !!
 * 3. Third failure: #
 * 4. Fourth+ failures: Stack previous emotes in random order
 *
 * Emotes clear when a tool succeeds at that station.
 */

import * as THREE from 'three'
import type { StationType } from '../../shared/types'

// Station offsets (same as StationPanels)
const STATION_OFFSETS: Record<StationType, [number, number, number]> = {
  center: [0, 0, 0],
  bookshelf: [0, 0, -4],
  desk: [4, 0, 0],
  workbench: [-4, 0, 0],
  terminal: [0, 0, 4],
  scanner: [3, 0, -3],
  antenna: [-3, 0, -3],
  portal: [-3, 0, 3],
  taskboard: [3, 0, 3],
}

// Emote configuration
const EMOTE_Y_OFFSET = 4.5  // Above station but below orbs (orbs at 5.5)
const EMOTE_DISPLAY_DURATION = 3000  // ms before fading if no new failures
const EMOTE_FONT_SIZE = 64
const EMOTE_COLOR = '#ef4444'  // Red
const CANVAS_SIZE = 128

interface EmoteState {
  sprite: THREE.Sprite
  zoneId: string
  station: StationType
  failureCount: number
  lastFailureTime: number
  emoteHistory: string[]  // History of emotes for stacking
}

export class ToolFailureEmotes {
  private scene: THREE.Scene
  private emotes: Map<string, EmoteState> = new Map()  // key: zoneId-station

  constructor(scene: THREE.Scene) {
    this.scene = scene
  }

  /**
   * Get map key for zone+station
   */
  private getKey(zoneId: string, station: StationType): string {
    return `${zoneId}-${station}`
  }

  /**
   * Get emote text for failure count
   */
  private getEmoteText(failureCount: number, emoteHistory: string[]): string {
    if (failureCount === 1) return '!'
    if (failureCount === 2) return '!!'
    if (failureCount === 3) return '#'

    // 4+ failures: Stack previous emotes in random order
    const emotes = ['!', '!!', '#']
    // Shuffle and pick
    const shuffled = [...emotes].sort(() => Math.random() - 0.5)
    return shuffled.slice(0, Math.min(failureCount - 1, 3)).join(' ')
  }

  /**
   * Record a tool failure and show/update emote
   */
  addFailure(
    zoneId: string,
    zonePosition: THREE.Vector3,
    station: StationType
  ): void {
    const key = this.getKey(zoneId, station)
    const existing = this.emotes.get(key)

    if (existing) {
      // Increment failure count
      existing.failureCount++
      existing.lastFailureTime = Date.now()
      existing.emoteHistory.push(this.getEmoteText(existing.failureCount, existing.emoteHistory))

      // Update sprite
      this.updateEmoteSprite(existing)
    } else {
      // Create new emote
      const sprite = this.createEmoteSprite('!')
      const offset = STATION_OFFSETS[station]

      sprite.position.set(
        zonePosition.x + offset[0] * 0.7,
        zonePosition.y + EMOTE_Y_OFFSET,
        zonePosition.z + offset[2] * 0.7
      )

      this.scene.add(sprite)

      this.emotes.set(key, {
        sprite,
        zoneId,
        station,
        failureCount: 1,
        lastFailureTime: Date.now(),
        emoteHistory: ['!'],
      })
    }

    console.log(`[ToolFailureEmotes] Failure at ${station}: ${this.emotes.get(key)?.failureCount} failures`)
  }

  /**
   * Clear emote when tool succeeds at station
   */
  clearForStation(zoneId: string, station: StationType): void {
    const key = this.getKey(zoneId, station)
    const emote = this.emotes.get(key)

    if (emote) {
      this.scene.remove(emote.sprite)
      emote.sprite.material.map?.dispose()
      ;(emote.sprite.material as THREE.SpriteMaterial).dispose()
      this.emotes.delete(key)
      console.log(`[ToolFailureEmotes] Cleared failures at ${station}`)
    }
  }

  /**
   * Clear all emotes for a zone
   */
  clearForZone(zoneId: string): void {
    for (const [key, emote] of this.emotes) {
      if (emote.zoneId === zoneId) {
        this.scene.remove(emote.sprite)
        emote.sprite.material.map?.dispose()
        ;(emote.sprite.material as THREE.SpriteMaterial).dispose()
        this.emotes.delete(key)
      }
    }
  }

  /**
   * Update emote positions when zone moves
   */
  updateZonePosition(zoneId: string, zonePosition: THREE.Vector3): void {
    for (const emote of this.emotes.values()) {
      if (emote.zoneId !== zoneId) continue

      const offset = STATION_OFFSETS[emote.station]
      emote.sprite.position.set(
        zonePosition.x + offset[0] * 0.7,
        zonePosition.y + EMOTE_Y_OFFSET,
        zonePosition.z + offset[2] * 0.7
      )
    }
  }

  /**
   * Update animation (bounce/shake effect)
   */
  update(deltaTime: number): void {
    const time = Date.now()

    for (const [key, emote] of this.emotes) {
      // Shake animation for recent failures
      const timeSinceFailure = time - emote.lastFailureTime
      if (timeSinceFailure < 500) {
        const shake = Math.sin(timeSinceFailure * 0.05) * 0.1 * (1 - timeSinceFailure / 500)
        emote.sprite.position.x += shake
      }

      // Fade out after display duration (if not replaced)
      if (timeSinceFailure > EMOTE_DISPLAY_DURATION) {
        const fadeProgress = (timeSinceFailure - EMOTE_DISPLAY_DURATION) / 1000
        const opacity = Math.max(0.3, 1 - fadeProgress * 0.5)  // Don't fully fade, keep at 0.3
        ;(emote.sprite.material as THREE.SpriteMaterial).opacity = opacity
      }
    }
  }

  /**
   * Create emote sprite
   */
  private createEmoteSprite(text: string): THREE.Sprite {
    const canvas = document.createElement('canvas')
    canvas.width = CANVAS_SIZE
    canvas.height = CANVAS_SIZE
    const ctx = canvas.getContext('2d')!

    this.renderEmoteToCanvas(ctx, text)

    const texture = new THREE.CanvasTexture(canvas)
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    })

    const sprite = new THREE.Sprite(material)
    sprite.scale.set(2, 2, 1)

    return sprite
  }

  /**
   * Update emote sprite texture
   */
  private updateEmoteSprite(emote: EmoteState): void {
    const text = this.getEmoteText(emote.failureCount, emote.emoteHistory)
    const material = emote.sprite.material as THREE.SpriteMaterial
    const texture = material.map as THREE.CanvasTexture
    const canvas = texture.image as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!

    this.renderEmoteToCanvas(ctx, text)
    texture.needsUpdate = true

    // Reset opacity for new failure
    material.opacity = 1
  }

  /**
   * Render emote text to canvas
   */
  private renderEmoteToCanvas(ctx: CanvasRenderingContext2D, text: string): void {
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)

    // Drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetX = 2
    ctx.shadowOffsetY = 2

    // Text
    ctx.fillStyle = EMOTE_COLOR
    ctx.font = `bold ${EMOTE_FONT_SIZE}px system-ui, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, CANVAS_SIZE / 2, CANVAS_SIZE / 2)
  }

  /**
   * Get failure count for a station
   */
  getFailureCount(zoneId: string, station: StationType): number {
    const key = this.getKey(zoneId, station)
    return this.emotes.get(key)?.failureCount ?? 0
  }

  /**
   * Clean up
   */
  dispose(): void {
    for (const emote of this.emotes.values()) {
      this.scene.remove(emote.sprite)
      emote.sprite.material.map?.dispose()
      ;(emote.sprite.material as THREE.SpriteMaterial).dispose()
    }
    this.emotes.clear()
  }
}
