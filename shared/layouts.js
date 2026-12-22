// Chỉ số trong `pieces` là seat. Layout 2: seat 0 = trái, 1 = phải.
export const LAYOUTS = {
  2: { w: 2880, h: 2160, pieces: [
    { x: 0, y: 0, w: 1440, h: 2160 },
    { x: 1440, y: 0, w: 1440, h: 2160 },
  ] },
  3: { w: 2160, h: 2880, pieces: [
    { x: 0, y: 0, w: 2160, h: 960 },
    { x: 0, y: 960, w: 2160, h: 960 },
    { x: 0, y: 1920, w: 2160, h: 960 },
  ] },
  4: { w: 2400, h: 2400, pieces: [
    { x: 0, y: 0, w: 1200, h: 1200 },
    { x: 1200, y: 0, w: 1200, h: 1200 },
    { x: 0, y: 1200, w: 1200, h: 1200 },
    { x: 1200, y: 1200, w: 1200, h: 1200 },
  ] },
};

export const isLayout = (v) => v === 2 || v === 3 || v === 4;
