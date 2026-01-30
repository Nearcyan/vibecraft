/**
 * Subagent Orbs
 *
 * Glowing orbs above workstations when subagents are spawned.
 * Positioned as topmost layer above all station assets.
 */

import * as THREE from 'three'
import type { StationType } from '../../shared/types'

interface SubagentOrb {
  mesh: THREE.Mesh
  light: THREE.PointLight
  zoneId: string
  station: StationType
  toolUseId: string
  spawnTime: number
}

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

// Subagent type to station mapping
const SUBAGENT_STATION_MAP: Record<string, StationType> = {
  // Agent types from Claude Code
  'Bash': 'terminal',
  'general-purpose': 'center',
  'Explore': 'scanner',
  'Plan': 'taskboard',
  'claude-code-guide': 'bookshelf',
  // Fallback for unknown types
}

// Colors for different subagent types
const SUBAGENT_COLORS: Record<string, number> = {
  'Bash': 0x22d3ee,        // Cyan
  'general-purpose': 0xfbbf24,  // Amber
  'Explore': 0x60a5fa,     // Blue
  'Plan': 0x4ade80,        // Green
  'claude-code-guide': 0xa78bfa, // Purple
}

const DEFAULT_COLOR = 0xf472b6  // Pink for unknown types

// Orb configuration
const ORB_RADIUS = 0.25
const ORB_Y_OFFSET = 5.5  // Above panels (which are at y+3.5)
const ORB_SEGMENTS = 16
const LIGHT_INTENSITY = 0.5
const LIGHT_DISTANCE = 3

export class SubagentOrbs {
  private scene: THREE.Scene
  private orbs: Map<string, SubagentOrb> = new Map()  // toolUseId -> orb

  constructor(scene: THREE.Scene) {
    this.scene = scene
  }

  /**
   * Get station for a subagent type
   */
  private getStationForSubagent(subagentType: string): StationType {
    return SUBAGENT_STATION_MAP[subagentType] ?? 'center'
  }

  /**
   * Get color for a subagent type
   */
  private getColorForSubagent(subagentType: string): number {
    return SUBAGENT_COLORS[subagentType] ?? DEFAULT_COLOR
  }

  /**
   * Spawn a glowing orb for a subagent
   */
  spawn(
    zoneId: string,
    zonePosition: THREE.Vector3,
    subagentType: string,
    toolUseId: string
  ): void {
    // Don't spawn duplicates
    if (this.orbs.has(toolUseId)) {
      return
    }

    const station = this.getStationForSubagent(subagentType)
    const color = this.getColorForSubagent(subagentType)
    const offset = STATION_OFFSETS[station]

    // Create glowing sphere
    const geometry = new THREE.SphereGeometry(ORB_RADIUS, ORB_SEGMENTS, ORB_SEGMENTS)
    const material = new THREE.MeshBasicMaterial({
      color: color,
      transparent: true,
      opacity: 0.9,
    })
    const mesh = new THREE.Mesh(geometry, material)

    // Position above station (topmost layer)
    mesh.position.set(
      zonePosition.x + offset[0] * 0.7,
      zonePosition.y + ORB_Y_OFFSET,
      zonePosition.z + offset[2] * 0.7
    )

    // Add point light for glow effect
    const light = new THREE.PointLight(color, LIGHT_INTENSITY, LIGHT_DISTANCE)
    light.position.copy(mesh.position)

    // Add to scene
    this.scene.add(mesh)
    this.scene.add(light)

    // Store reference
    this.orbs.set(toolUseId, {
      mesh,
      light,
      zoneId,
      station,
      toolUseId,
      spawnTime: Date.now(),
    })

    console.log(`[SubagentOrbs] Spawned orb for ${subagentType} at ${station} (${toolUseId})`)
  }

  /**
   * Remove an orb when subagent completes
   */
  remove(toolUseId: string): void {
    const orb = this.orbs.get(toolUseId)
    if (!orb) return

    this.scene.remove(orb.mesh)
    this.scene.remove(orb.light)
    orb.mesh.geometry.dispose()
    ;(orb.mesh.material as THREE.Material).dispose()

    this.orbs.delete(toolUseId)
    console.log(`[SubagentOrbs] Removed orb (${toolUseId})`)
  }

  /**
   * Remove all orbs for a zone
   */
  removeForZone(zoneId: string): void {
    for (const [toolUseId, orb] of this.orbs) {
      if (orb.zoneId === zoneId) {
        this.remove(toolUseId)
      }
    }
  }

  /**
   * Update orb positions when zone moves
   */
  updateZonePosition(zoneId: string, zonePosition: THREE.Vector3): void {
    for (const orb of this.orbs.values()) {
      if (orb.zoneId !== zoneId) continue

      const offset = STATION_OFFSETS[orb.station]
      const x = zonePosition.x + offset[0] * 0.7
      const y = zonePosition.y + ORB_Y_OFFSET
      const z = zonePosition.z + offset[2] * 0.7

      orb.mesh.position.set(x, y, z)
      orb.light.position.set(x, y, z)
    }
  }

  /**
   * Animate orbs (pulsing glow)
   */
  update(deltaTime: number): void {
    const time = Date.now() * 0.003  // Slow pulse

    for (const orb of this.orbs.values()) {
      // Gentle pulse animation
      const pulse = 0.8 + Math.sin(time + orb.spawnTime * 0.001) * 0.2
      orb.mesh.scale.setScalar(pulse)
      orb.light.intensity = LIGHT_INTENSITY * pulse

      // Gentle float up/down
      const baseY = ORB_Y_OFFSET
      const floatOffset = Math.sin(time * 0.5 + orb.spawnTime * 0.001) * 0.1
      orb.mesh.position.y = orb.mesh.position.y - (orb.mesh.position.y - baseY - floatOffset) * 0.1
    }
  }

  /**
   * Get count of active orbs
   */
  get count(): number {
    return this.orbs.size
  }

  /**
   * Get all orbs for a zone
   */
  getOrbsForZone(zoneId: string): SubagentOrb[] {
    return Array.from(this.orbs.values()).filter(orb => orb.zoneId === zoneId)
  }

  /**
   * Clean up all orbs
   */
  dispose(): void {
    for (const orb of this.orbs.values()) {
      this.scene.remove(orb.mesh)
      this.scene.remove(orb.light)
      orb.mesh.geometry.dispose()
      ;(orb.mesh.material as THREE.Material).dispose()
    }
    this.orbs.clear()
  }
}
