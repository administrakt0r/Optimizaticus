import type { OptimizaticusBridge } from '../electron/preload';

declare global {
  interface Window {
    optimizaticus: OptimizaticusBridge;
  }
}

export {};
