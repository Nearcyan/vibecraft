/**
 * SubagentManager - Manages subagent visualizations
 *
 * Tracks Task tool spawns and creates mini-Claude instances for each active subagent.
 * Enhanced for agent team mode with name labels.
 */

import * as THREE from 'three'
import type { WorkshopScene } from '../scene/WorkshopScene'
import { Claude, type ClaudeOptions } from './Claude'

export interface Subagent {
  id: string
  toolUseId: string
  claude: Claude
  spawnTime: number
  description?: string
  /** Team member name (for agent teams) */
  teamName?: string
  /** Name label sprite */
  nameLabel?: THREE.Sprite
}

// Different colors for subagents to distinguish them
const SUBAGENT_COLORS = [
  0x60a5fa, // Blue
  0x34d399, // Emerald
  0xf472b6, // Pink
  0xa78bfa, // Purple
  0xfbbf24, // Amber
  0x22d3ee, // Cyan
]

export class SubagentManager {
  private scene: WorkshopScene
  private subagents: Map<string, Subagent> = new Map()
  private colorIndex = 0

  constructor(scene: WorkshopScene) {
    this.scene = scene
  }

  /**
   * Spawn a new subagent when a Task tool starts
   * @param toolUseId - The tool use ID
   * @param description - Optional description
   * @param teamMemberName - Optional team member name (for agent teams)
   */
  spawn(toolUseId: string, description?: string, teamMemberName?: string): Subagent {
    // Don't spawn duplicates
    if (this.subagents.has(toolUseId)) {
      return this.subagents.get(toolUseId)!
    }

    // Get next color
    const color = SUBAGENT_COLORS[this.colorIndex % SUBAGENT_COLORS.length]
    this.colorIndex++

    // Create mini-Claude at portal station
    const options: ClaudeOptions = {
      scale: 0.6, // Smaller than main Claude
      color: color,
      statusColor: color,
      startStation: 'portal',
    }

    const claude = new Claude(this.scene, options)
    claude.setState('thinking')

    // Offset position slightly so they don't overlap
    const offset = this.subagents.size * 0.5
    const angle = (this.subagents.size * Math.PI * 0.4) // Fan out
    claude.mesh.position.x += Math.sin(angle) * offset
    claude.mesh.position.z += Math.cos(angle) * offset

    const subagent: Subagent = {
      id: claude.id,
      toolUseId,
      claude,
      spawnTime: Date.now(),
      description,
      teamName: teamMemberName,
    }

    // Create name label for team members
    if (teamMemberName) {
      const label = this.createNameLabel(teamMemberName, color)
      label.position.copy(claude.mesh.position)
      label.position.y += 1.5 // Above the character
      this.scene.scene.add(label)
      subagent.nameLabel = label
    }

    this.subagents.set(toolUseId, subagent)
    console.log(`Subagent spawned: ${toolUseId}`, description, teamMemberName ? `(${teamMemberName})` : '')

    return subagent
  }

  /**
   * Create a name label sprite
   */
  private createNameLabel(name: string, color: number): THREE.Sprite {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    canvas.width = 256
    canvas.height = 64

    // Background
    ctx.fillStyle = `rgba(15, 23, 42, 0.8)`
    ctx.roundRect(0, 0, canvas.width, canvas.height, 8)
    ctx.fill()

    // Border
    ctx.strokeStyle = `#${color.toString(16).padStart(6, '0')}`
    ctx.lineWidth = 2
    ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, 6)
    ctx.stroke()

    // Text
    ctx.fillStyle = '#e2e8f0'
    ctx.font = 'bold 24px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(name, canvas.width / 2, canvas.height / 2)

    const texture = new THREE.CanvasTexture(canvas)
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
    })

    const sprite = new THREE.Sprite(material)
    sprite.scale.set(1.2, 0.3, 1)

    return sprite
  }

  /**
   * Update name label positions (call in render loop for team members)
   */
  updateLabels(): void {
    for (const subagent of this.subagents.values()) {
      if (subagent.nameLabel) {
        subagent.nameLabel.position.copy(subagent.claude.mesh.position)
        subagent.nameLabel.position.y += 1.5
      }
    }
  }

  /**
   * Remove a subagent when its Task completes
   */
  remove(toolUseId: string): void {
    const subagent = this.subagents.get(toolUseId)
    if (subagent) {
      // Remove name label if present
      if (subagent.nameLabel) {
        this.scene.scene.remove(subagent.nameLabel)
        subagent.nameLabel.material.map?.dispose()
        subagent.nameLabel.material.dispose()
      }
      subagent.claude.dispose()
      this.subagents.delete(toolUseId)
      console.log(`Subagent removed: ${toolUseId}`)
    }
  }

  /**
   * Get a subagent by toolUseId
   */
  get(toolUseId: string): Subagent | undefined {
    return this.subagents.get(toolUseId)
  }

  /**
   * Get all active subagents
   */
  getAll(): Subagent[] {
    return Array.from(this.subagents.values())
  }

  /**
   * Get count of active subagents
   */
  get count(): number {
    return this.subagents.size
  }

  /**
   * Clean up all subagents
   */
  dispose(): void {
    for (const subagent of this.subagents.values()) {
      // Remove name label if present
      if (subagent.nameLabel) {
        this.scene.scene.remove(subagent.nameLabel)
        subagent.nameLabel.material.map?.dispose()
        subagent.nameLabel.material.dispose()
      }
      subagent.claude.dispose()
    }
    this.subagents.clear()
  }

  /**
   * Get a subagent by team member name
   */
  getByTeamName(name: string): Subagent | undefined {
    for (const subagent of this.subagents.values()) {
      if (subagent.teamName === name) {
        return subagent
      }
    }
    return undefined
  }
}
