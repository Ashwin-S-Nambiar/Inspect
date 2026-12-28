import { createPress, INKS, type Press } from './print';
import { type Ctx, drawSand, drawTide, SCENE } from './tide';

export interface Frame {
  t: number;
  width: number;
  height: number;
  dpr: number;
  pitch: number;
  slip: number;
  plates: number;
  screened: boolean;
}

interface Target {
  width: number;
  height: number;
  getContext(kind: '2d'): Ctx | null;
}

interface Rig {
  width: number;
  height: number;
  dpr: number;
  pitch: number;
  press: Press;
  layers: Ctx[];
  sand: Ctx[];
  out: ImageData;
}

export function createPrinter(target: Target, layer: (width: number, height: number) => Ctx) {
  let rig: Rig | null = null;

  const stage = (ctx: Ctx, width: number, height: number) => {
    const scale = Math.max(width / SCENE.w, height / SCENE.h);
    ctx.setTransform(
      scale,
      0,
      0,
      scale,
      (width - SCENE.w * scale) / 2,
      (height - SCENE.h * scale) / 2,
    );
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
  };

  const layOut = (width: number, height: number) => {
    const sand = INKS.map(() => layer(width, height));
    for (const ctx of sand) stage(ctx, width, height);
    drawSand(sand);
    return { sand, layers: INKS.map(() => layer(width, height)) };
  };

  return (f: Frame) => {
    const { width, height, dpr, pitch } = f;
    let r = rig;
    if (!r || r.width !== width || r.height !== height || r.dpr !== dpr || r.pitch !== pitch) {
      const sameSize = r?.width === width && r?.height === height;
      if (!sameSize) {
        target.width = width;
        target.height = height;
      }
      r = {
        width,
        height,
        dpr,
        pitch,
        press: createPress(width, height, pitch * dpr, dpr),
        ...(sameSize && r ? { sand: r.sand, layers: r.layers } : layOut(width, height)),
        out: new ImageData(width, height),
      };
      rig = r;
    }

    r.layers.forEach((ctx, k) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(r.sand[k]!.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      stage(ctx, width, height);
    });
    drawTide(r.layers, f.t);
    const coverage = r.layers.map((ctx) => ctx.getImageData(0, 0, width, height).data);
    r.press.print(coverage, r.out.data, {
      plates: f.plates,
      slip: f.slip * dpr,
      screened: f.screened,
    });
    target.getContext('2d')!.putImageData(r.out, 0, 0);
  };
}
