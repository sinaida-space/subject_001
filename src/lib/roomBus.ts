/** The Statement room's scroll state, shared by its text (StatementRoom) and
 * its 3D scene (StatementScene).
 *
 * `beat` runs from 0 (the title, before the first paragraph) to the number of
 * paragraphs: beat k is paragraph k in focus (the lead is paragraph 1).
 * `finalBox` is where the last paragraph sits on screen, in CSS pixels, so the
 * scene can gather its points into the same lines before the text appears. */
export interface FinalBox {
  x: number;
  y: number;
  width: number;
  font: string;
  lineHeight: number;
  letterSpacing: string;
  text: string;
}

export const roomBus = {
  beat: 0,
  beats: 1,
  visible: false,
  finalBox: null as FinalBox | null,
  /** where the star title's top stands at scroll 0, in CSS px */
  titleY: 0,
  listeners: new Set<() => void>(),
  emit() {
    this.listeners.forEach((l) => l());
  },
};

// Je suis le spectre d'une rose que tu portais hier au bal.
