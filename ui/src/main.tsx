import './locale'
import '@mantine/core/styles.css'
import '@mantine/spotlight/styles.css'
import '@mantine/notifications/styles.css'
import './global.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import App from './App'
import { StandalonePreview } from '@renderer/components/FilePreview'
import { theme } from './theme'
import { TOAST_LIMIT } from './hooks/useSessionNotices'
import { installWebApi } from '@renderer/lib/web-bridge'
import { installAgentExecutor } from '@renderer/lib/agent-executor'
import { MOBILE_MEDIA_QUERY, publishMobileFlag, publishViewportMetrics } from '@renderer/lib/mobile'

async function boot(): Promise<void> {
    if (!window.api) await installWebApi()

    installAgentExecutor()

    publishMobileFlag(window.matchMedia(MOBILE_MEDIA_QUERY).matches)

    publishViewportMetrics(window.matchMedia(MOBILE_MEDIA_QUERY).matches)

    const standalone = new URLSearchParams(window.location.search).has('preview')

    createRoot(document.getElementById('root')!).render(
        <StrictMode>
            <MantineProvider
                theme={theme}
                defaultColorScheme={
                    window.api.colorScheme === 'system' ? 'auto' : window.api.colorScheme
                }
            >
                <Notifications
                    position="bottom-left"
                    limit={TOAST_LIMIT}
                    containerWidth={320}
                    zIndex={400}
                    portalProps={{ target: '#root' }}
                />
                {standalone ? <StandalonePreview /> : <App />}
            </MantineProvider>
        </StrictMode>
    )
}

void boot()
