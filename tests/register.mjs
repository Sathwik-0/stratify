// Lets node's test runner load the app's TypeScript with its "@/..." and extensionless imports.
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isAlias = specifier.startsWith('@/')
    const isLocal = specifier.startsWith('.') && context.parentURL?.startsWith('file:') && !context.parentURL.includes('node_modules')
    if (isAlias || isLocal) {
      const base = isAlias
        ? path.join(ROOT, specifier.slice(2))
        : path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      const found = [`${base}.ts`, path.join(base, 'index.ts')].find(existsSync)
      if (found) return { url: pathToFileURL(found).href, format: 'module-typescript', shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
