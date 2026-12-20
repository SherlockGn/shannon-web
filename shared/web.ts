export const WEB_PORT = 5177

export const WEB_RPC_PATH = '/rpc'

export const WEB_EVENTS_PATH = '/events'

export const WEB_INFO_PATH = '/info'

/** `GET /image/<id>`: an image from a tool result. */
export const WEB_IMAGE_PATH = '/image'

/** `GET /file?path=...`: a file on the machine, as a download. */
export const WEB_FILE_PATH = '/file'

/** `GET /agent/events`: the event stream an agent that dialed in listens to. */
export const WEB_AGENT_EVENTS_PATH = '/agent/events'

/** `POST /agent/result`: an executor's answer. */
export const WEB_AGENT_RESULT_PATH = '/agent/result'

/** `GET|POST|PUT /agent/<guid>/api/...`: work for the agent with that id. */
export const WEB_AGENT_PATH = '/agent'

/** `GET /agents`: the agents that have dialled in. */
export const WEB_AGENTS_PATH = '/agents'

/** `GET|POST|PUT /agent-proxy/<target>/api/...`: work for the browser on that machine. */
export const WEB_AGENT_PROXY_PATH = '/agent-proxy'

/** `GET|POST /proxy/<target>/api/...`: a request the server makes for the page. */
export const WEB_PROXY_PATH = '/proxy'

/** The header a tab names itself with on every RPC. */
export const WEB_CLIENT_HEADER = 'x-shannon-client'

/** The same, as a query parameter: `EventSource` cannot send headers. */
export const WEB_CLIENT_PARAM = 'client'
