// Hidden feature cards are opt-in. Seats are a passive configuration editor,
// with an empty default pool and no independent background enable switch.
export const HIDDEN_FEATURES = Object.freeze({
  'gamebot-minecraft': 'gamebot-minecraftEnabled',
  'gamebot-civilization': 'gamebot-civilizationEnabled',
  chatroom: 'chatroomEnabled',
  immersive: 'immersiveEnabled',
  seats: null,
})

export function withHiddenFeatureDefaults(value) {
  const out = { ...(value || {}) }
  for (const key of Object.values(HIDDEN_FEATURES)) {
    if (key && out[key] === undefined) out[key] = false
  }
  return out
}
