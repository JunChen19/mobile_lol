import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Keep third-party notices with the self-contained HTML, including offline copies.
const licenses = [
  'three/LICENSE',
  'qrcode/license',
  'dijkstrajs/LICENSE.md',
  'peerjs/LICENSE',
  'peerjs-js-binarypack/LICENSE',
  'eventemitter3/LICENSE',
  'webrtc-adapter/LICENSE.md',
  'sdp/LICENSE',
  '@msgpack/msgpack/LICENSE',
].map((path) => path + '\n' + readFileSync(new URL('./node_modules/' + path, import.meta.url), 'utf8').trim())

export default defineConfig({
  root: 'client',
  publicDir: '../android/release',
  base: './',
  plugins: [
    viteSingleFile(),
    {
      name: 'third-party-notices',
      transformIndexHtml(html) {
        return html.replace('</head>', () => '<!--!\n' + licenses.join('\n\n') + '\n-->\n</head>')
      },
    },
  ],
  build: {
    target: 'es2020',
    assetsInlineLimit: 10000000,
    outDir: '../dist',
    emptyOutDir: true,
  },
})
