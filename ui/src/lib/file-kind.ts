export type FileKind = 'image' | 'code' | 'document' | 'data' | 'archive' | 'file'

const BY_EXTENSION: Record<string, FileKind> = {
    png: 'image',
    jpg: 'image',
    jpeg: 'image',
    gif: 'image',
    webp: 'image',
    bmp: 'image',
    svg: 'image',
    avif: 'image',
    heic: 'image',
    ico: 'image',

    ts: 'code',
    tsx: 'code',
    js: 'code',
    jsx: 'code',
    mjs: 'code',
    cjs: 'code',
    py: 'code',
    rs: 'code',
    go: 'code',
    java: 'code',
    cs: 'code',
    c: 'code',
    h: 'code',
    cpp: 'code',
    hpp: 'code',
    rb: 'code',
    php: 'code',
    swift: 'code',
    kt: 'code',
    sh: 'code',
    ps1: 'code',
    sql: 'code',
    css: 'code',
    scss: 'code',
    html: 'code',
    vue: 'code',
    svelte: 'code',

    md: 'document',
    txt: 'document',
    pdf: 'document',
    doc: 'document',
    docx: 'document',
    rtf: 'document',
    log: 'document',

    json: 'data',
    jsonl: 'data',
    yaml: 'data',
    yml: 'data',
    toml: 'data',
    xml: 'data',
    csv: 'data',
    tsv: 'data',
    xlsx: 'data',
    xls: 'data',

    zip: 'archive',
    tar: 'archive',
    gz: 'archive',
    '7z': 'archive',
    rar: 'archive'
}

export function fileKind(name: string): FileKind {
    const dot = name.lastIndexOf('.')
    if (dot <= 0) return 'file'

    return BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? 'file'
}
