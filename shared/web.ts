export const WEB_PORT = 5177

export const WEB_RPC_PATH = '/rpc'

export const WEB_EVENTS_PATH = '/events'

export const WEB_INFO_PATH = '/info'

/** `GET /image/<id>`: an image from a tool result. */
export const WEB_IMAGE_PATH = '/image'

/** The header a tab names itself with on every RPC. */
export const WEB_CLIENT_HEADER = 'x-shannon-client'

/** The same, as a query parameter: `EventSource` cannot send headers. */
export const WEB_CLIENT_PARAM = 'client'
