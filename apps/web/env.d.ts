/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vue" />

interface ImportMetaEnv {
  /** "1" in the build that runs without a server (`build:browser`, lib/api.ts). */
  readonly VITE_BROWSER_ONLY?: string
  /** "1" where the core in Rust runs beside the model and any difference is an error (lib/coreBeside.ts). */
  readonly VITE_CORE_BESIDE?: string
  /** "1" where a workspace opens on the core in Rust, once that has loaded: every build but the viewer's, unless told "0" (vite.config.ts, lib/core.ts, #119). */
  readonly VITE_CORE_LOG?: string
  /** "1" where a diagram is on the canvas that paints it, "0" where it is on Vue Flow: vite.config.ts says which builds are (components/canvas/whichCanvas.ts, #119). */
  readonly VITE_DISPLAY_CANVAS?: string
  /** "1" where what a canvas needs of the core in Rust is loaded once a diagram is drawn: with the canvas that paints, in the app (lib/coreCanvas.ts, #119). */
  readonly VITE_CORE_CANVAS?: string
}

// The list of the icon library, made by tech-icons.vite.ts.
declare module 'virtual:tech-icons' {
  const icons: { name: string; title: string; set: string; licence: string; ratio?: number }[]
  export default icons
}
