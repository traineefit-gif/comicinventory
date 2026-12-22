import { ref } from 'vue'

// Something that runs without the user touching the page (the camera scanner) holds the screen awake while it is open.
export const awakeHolds = ref(0)
export function holdAwake() {
  awakeHolds.value++
  let released = false
  return () => { if (!released) { released = true; awakeHolds.value-- } }
}
