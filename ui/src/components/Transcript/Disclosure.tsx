import { useLayoutEffect, useRef, useState } from 'react'
import { Accordion } from '@mantine/core'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import classes from './Transcript.module.css'

const PANEL_TRANSITION_MS = 200


const ITEM = 'item'

interface DisclosureProps {
    header: React.ReactNode | ((isOpen: boolean) => React.ReactNode)
    children: React.ReactNode
    isOpen: boolean
    classNames: {
        root: string
        control: string
        label: string
        content: string
    }
}

export function Disclosure({
    header,
    children,
    isOpen,
    classNames
}: DisclosureProps): React.JSX.Element {
    const [open, setOpen] = useState(isOpen)
    const [lastGiven, setLastGiven] = useState(isOpen)
    const { scrollToBottom } = useStickToBottomContext()

    const followTheResizingPanel = (): void => {
        void scrollToBottom({
            animation: {},
            preserveScrollPosition: true,
            duration: PANEL_TRANSITION_MS
        })
    }

    if (lastGiven !== isOpen) {
        setLastGiven(isOpen)
        setOpen(isOpen)
    }

    const wasOpen = useRef(isOpen)
    useLayoutEffect(() => {
        const isClosing = wasOpen.current && !isOpen
        wasOpen.current = isOpen
        if (isClosing) followTheResizingPanel()
    }, [isOpen])

    return (
        <Accordion
            multiple
            chevron={null}
            transitionDuration={PANEL_TRANSITION_MS}
            value={open ? [ITEM] : []}
            onChange={(values) => {
                const isOpening = values.length > 0 && !open
                setOpen(values.length > 0)
                if (isOpening) followTheResizingPanel()
            }}
            classNames={{
                root: classNames.root,
                item: classes.itemReset,
                control: classNames.control,
                label: classNames.label,
                content: classNames.content
            }}
        >
            <Accordion.Item value={ITEM}>
                <Accordion.Control>
                    {typeof header === 'function' ? header(open) : header}
                </Accordion.Control>
                <Accordion.Panel>{open ? children : null}</Accordion.Panel>
            </Accordion.Item>
        </Accordion>
    )
}
