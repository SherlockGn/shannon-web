import { t } from '@shared/i18n'
import { Pill } from '@mantine/core'
import {
    IconFile,
    IconFileCode,
    IconFileText,
    IconFileTypeCsv,
    IconFileZip,
    IconPhoto
} from '@tabler/icons-react'
import { fileKind, type FileKind } from '@renderer/lib/file-kind'
import classes from './Composer.module.css'

const GLYPHS: Record<FileKind, typeof IconFile> = {
    image: IconPhoto,
    code: IconFileCode,
    document: IconFileText,
    data: IconFileTypeCsv,
    archive: IconFileZip,
    file: IconFile
}

export function FileChip({
    name,
    path,
    preview,
    onRemove
}: {
    name: string
    path: string
    preview?: string
    onRemove: () => void
}): React.JSX.Element {
    const Glyph = GLYPHS[fileKind(name)]

    return (
        <Pill
            withRemoveButton
            onRemove={onRemove}
            title={path}
            classNames={{
                root: classes.attachment,
                label: classes.attachmentLabel
            }}
            removeButtonProps={{ 'aria-label': t('Remove {name}', { name }) }}
        >
            {preview ? (
                <img className={classes.thumb} src={preview} alt="" />
            ) : (
                <Glyph size={13} stroke={1.7} className={classes.attachmentIcon} />
            )}
            <span className={classes.attachmentName}>{name}</span>
        </Pill>
    )
}
