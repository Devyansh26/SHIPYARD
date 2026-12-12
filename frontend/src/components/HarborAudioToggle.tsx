import { useEffect, useRef, useState } from 'react'
import type { HarborPhase } from './LivingHarborCanvas'
import { HarborAudio } from '../lib/harborAudio'

/**
 * Sound on/off for the harbor, as a button in the phase dock.
 *
 * Off until clicked, always. The dock already owns the time of day, so the
 * switch for the sound of that time of day belongs beside it rather than
 * floating somewhere else on the page. The engine is created on first click
 * and torn down on the second, so a visitor who never wants audio never pays
 * for an AudioContext.
 */
export default function HarborAudioToggle({
  phase,
  isNightLike,
}: {
  phase: HarborPhase
  isNightLike: boolean
}) {
  const engine = useRef<HarborAudio | null>(null)
  const [on, setOn] = useState(false)

  // Follow the hero's clock while playing, so the mix moves with the sky.
  useEffect(() => {
    engine.current?.setPhase(phase)
  }, [phase])

  // A closed tab should not leave a context running.
  useEffect(() => () => { engine.current?.stop() }, [])

  function toggle() {
    if (on) {
      engine.current?.stop()
      engine.current = null
      setOn(false)
      return
    }
    const next = new HarborAudio()
    next.start(phase)
    engine.current = next
    setOn(true)
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? 'Mute harbor sound' : 'Play harbor sound'}
      title={on ? 'Mute harbor sound' : 'Harbor sound'}
      className={`grid size-8 place-items-center rounded-full transition ${
        on
          ? isNightLike
            ? 'bg-[#F59E0B]/18 text-[#FBBF24]'
            : 'bg-[#C2590A]/12 text-[#9A4206]'
          : isNightLike
            ? 'text-[#A89F94] hover:bg-[#F7F3EC]/12 hover:text-[#FAF5EC]'
            : 'text-[#78716C] hover:bg-[#1C1917]/8 hover:text-[#1C1917]'
      }`}
    >
      {on ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
          <path d="M4 9.5h3.2L12 5.5v13L7.2 14.5H4z" fill="currentColor" stroke="none" />
          <path d="M16 8.6a4.6 4.6 0 0 1 0 6.8M18.7 6a8.4 8.4 0 0 1 0 12" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
          <path d="M4 9.5h3.2L12 5.5v13L7.2 14.5H4z" fill="currentColor" stroke="none" />
          <path d="M16.5 9.5 21 14M21 9.5 16.5 14" />
        </svg>
      )}
    </button>
  )
}
