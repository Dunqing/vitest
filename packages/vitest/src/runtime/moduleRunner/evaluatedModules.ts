import type { VitestFetchResult } from '../../types/general'
import fs from 'node:fs'
import { DecodedMap } from '@vitest/utils/source-map'
import { dirname, resolve } from 'pathe'
import { EvaluatedModules } from 'vite/module-runner'
import { splitSourceMap } from '../../utils/moduleSourceMap'

const { readFileSync } = fs

type ModuleMeta = VitestFetchResult & { tmp?: string }

const readModules = new WeakSet<ModuleMeta>()

function getSourceMap(meta: ModuleMeta): ConstructorParameters<typeof DecodedMap>[0] | undefined {
  if (meta.sourceMap || !meta.tmp || !('code' in meta)) {
    return meta.sourceMap && JSON.parse(meta.sourceMap)
  }
  if (readModules.has(meta)) {
    return undefined
  }
  readModules.add(meta)
  try {
    const { code, sourceMap } = splitSourceMap(readFileSync(meta.tmp, 'utf-8'))
    // the file is rewritten when the module changes
    return code === meta.code && sourceMap ? JSON.parse(sourceMap) : undefined
  } catch {
    return undefined
  }
}

export class VitestEvaluatedModules extends EvaluatedModules {
  getModuleSourceMapById(id: string): any {
    const mod = this.getModuleById(id)
    if (mod?.map) {
      return mod.map
    }
    const sourceMap = mod?.meta && getSourceMap(mod.meta as ModuleMeta)
    if (mod && sourceMap) {
      mod.map = new DecodedMap(sourceMap, mod.file)
      return mod.map
    }

    // TODO: this is not needed in Vite 7.2+
    /** the return type is not exposed by Vite */
    const map = super.getModuleSourceMapById(id)
    if (map != null && !('_patched' in map)) {
      ;(map as any)._patched = true
      const dir = dirname(map.url)
      map.resolvedSources = (map.map.sources || []).map((s) => resolve(dir, s || ''))
    }
    return map
  }
}
