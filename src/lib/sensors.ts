export interface OrientationSample {
  alpha: number;
  beta: number;
  gamma: number;
}

export interface SmoothedTilt {
  x: number; // -1..1 roll/steer
  y: number; // -1..1 pitch
  q: [number, number, number, number];
}

export class TiltFilter {
  private neutralBeta = 45;
  private neutralGamma = 0;
  private filteredX = 0;
  private filteredY = 0;
  private readonly alpha: number;
  private readonly deadZone: number;

  constructor(alpha = 0.25, deadZone = 0.06) {
    this.alpha = alpha;
    this.deadZone = deadZone;
  }

  calibrate(beta: number, gamma: number): void {
    this.neutralBeta = beta;
    this.neutralGamma = gamma;
    this.filteredX = 0;
    this.filteredY = 0;
  }

  update(sample: OrientationSample): SmoothedTilt {
    const rawX = Math.max(-1, Math.min(1, (sample.gamma - this.neutralGamma) / 38));
    const rawY = Math.max(-1, Math.min(1, (sample.beta - this.neutralBeta) / 38));

    this.filteredX = this.filteredX + this.alpha * (rawX - this.filteredX);
    this.filteredY = this.filteredY + this.alpha * (rawY - this.filteredY);

    const x = Math.abs(this.filteredX) < this.deadZone ? 0 : this.filteredX;
    const y = Math.abs(this.filteredY) < this.deadZone ? 0 : this.filteredY;

    const q = eulerToQuaternion(sample.alpha, sample.beta, sample.gamma);
    return {
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      q
    };
  }
}

export function eulerToQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number
): [number, number, number, number] {
  const rad = Math.PI / 180;
  const x = betaDeg * rad * 0.5;
  const y = gammaDeg * rad * 0.5;
  const z = alphaDeg * rad * 0.5;
  const cx = Math.cos(x);
  const sx = Math.sin(x);
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cz = Math.cos(z);
  const sz = Math.sin(z);

  return [
    Math.round((sx * cy * cz - cx * sy * sz) * 10000) / 10000,
    Math.round((cx * sy * cz + sx * cy * sz) * 10000) / 10000,
    Math.round((cx * cy * sz - sx * sy * cz) * 10000) / 10000,
    Math.round((cx * cy * cz + sx * sy * sz) * 10000) / 10000
  ];
}

export function isOrientationSupported(): boolean {
  return typeof window !== "undefined" && "DeviceOrientationEvent" in window;
}

export function isMediaSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices !== "undefined" &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

export async function requestOrientationPermission(): Promise<
  "granted" | "denied" | "unsupported"
> {
  if (!isOrientationSupported()) return "unsupported";
  const evtCtor = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<"granted" | "denied">;
  };
  if (typeof evtCtor.requestPermission === "function") {
    try {
      const res = await evtCtor.requestPermission();
      return res === "granted" ? "granted" : "denied";
    } catch {
      return "denied";
    }
  }
  return "granted";
}

export function triggerHaptic(pattern: number | number[], reducedMotion: boolean): boolean {
  if (reducedMotion) return false;
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    return navigator.vibrate(pattern);
  }
  return false;
}
