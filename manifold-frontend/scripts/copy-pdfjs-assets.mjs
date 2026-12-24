import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const sourceRoot = path.join(root, "node_modules", "pdfjs-dist")
const targetRoot = path.join(root, "public", "pdfjs")
const folders = ["cmaps", "standard_fonts", "wasm", "iccs"]

rmSync(targetRoot, { recursive: true, force: true })
mkdirSync(targetRoot, { recursive: true })

for (const folder of folders) {
  const source = path.join(sourceRoot, folder)
  if (!existsSync(source)) {
    throw new Error(`Missing pdfjs asset folder: ${source}`)
  }
  cpSync(source, path.join(targetRoot, folder), { recursive: true })
}
