import { describe, it, expect } from 'vitest';
import { footerCamera, type FooterMode } from '@/lib/footerMode';
import { cityCamera } from '@/lib/city';

const alts: FooterMode[] = ['dive', 'vortex', 'fold'];

describe('footerCamera', () => {
  it('current is the footer as it was', () => {
    for (const f of [0, 0.3, 0.6, 1]) expect(footerCamera('current', f)).toMatchObject(cityCamera(f));
  });

  it('every mode starts at the flight end pose, with nothing curled or folded', () => {
    for (const m of alts) {
      const c = footerCamera(m, 0);
      expect(c.dy).toBeCloseTo(0);
      expect(c.dz).toBeCloseTo(0);
      expect(c.pitch).toBeCloseTo(0);
      expect(c.swirl + c.fold + c.slide + c.ground).toBe(0);
    }
  });

  it('dive ends looking straight down, risen over the ground', () => {
    const c = footerCamera('dive', 1);
    expect(c.pitch).toBeCloseTo(-Math.PI / 2);
    expect(c.dy).toBeGreaterThan(0);
    expect(c.ground).toBe(1);
  });

  it('vortex curls in and opens out again by the end', () => {
    expect(footerCamera('vortex', 0.4).swirl).toBeGreaterThan(0.9);
    expect(footerCamera('vortex', 1).swirl).toBe(0);
    expect(footerCamera('vortex', 1).dz).toBeLessThan(0);
  });

  it('fold has the sky lying down by the end', () => {
    expect(footerCamera('fold', 1).fold).toBe(1);
  });
});
