import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'

export type JsonObject = Record<string, unknown>

/** A JSON object file; a missing file reads as `{}`. */
export function readJsonFile(path: string): JsonObject {
    if (!existsSync(path)) return {}
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (!isObject(value)) throw new Error(`${path} is not a JSON object`)
    return value
}

// Two-space indent and a final newline: the layout cc-plugin-manager writes these files in.
export function writeJsonFile(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `parent[key]` as an object, created when missing. */
export function child(parent: JsonObject, key: string): JsonObject {
    const existing = parent[key]
    if (isObject(existing)) return existing
    const created: JsonObject = {}
    parent[key] = created
    return created
}

/** Removes `parent[key][name]`, and `parent[key]` once it is empty. */
export function removeChild(parent: JsonObject, key: string, name: string): void {
    const object = parent[key]
    if (!isObject(object)) return
    delete object[name]
    if (Object.keys(object).length === 0) delete parent[key]
}
