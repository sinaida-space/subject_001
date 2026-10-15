/** The Statement room's scroll state, shared by its text (StatementRoom) and
 * its 3D scene (StatementScene): progress 0 at the first paragraph, 1 at the
 * last; visible while the room is on screen. */
export const roomBus = { progress: 0, visible: false, listeners: new Set<() => void>() };

// Je suis le spectre d'une rose que tu portais hier au bal.
