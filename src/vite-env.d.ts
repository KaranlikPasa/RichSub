/// <reference types="vite/client" />
import type { RichSubApi } from '../electron/preload';

declare global {
  interface Window {
    richsub: RichSubApi;
  }
}
